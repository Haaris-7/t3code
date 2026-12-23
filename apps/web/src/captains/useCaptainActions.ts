import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  atomCommandFailureMessage,
  createEnvironmentRpcCommand,
  isAtomCommandOutcomeUnknown,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import {
  CaptainProfile,
  clampManagedRuntimeMode,
  CommandId,
  DEFAULT_PROVIDER_INTERACTION_MODE,
  EnvironmentAuthorizationError,
  requiredScopesForServerSettingsPatch,
  WS_METHODS,
  type EnvironmentId,
  type ModelSelection,
  type NodeId,
  type OrchestrationV2ThreadShell,
  type ProjectId,
  type RunId,
  type RuntimeMode,
  type ScheduledTask,
  type ScheduledTaskId,
  type ScheduledTaskUpsertInput,
  type ServerConfig,
  type ThreadId,
} from "@t3tools/contracts";
import { truncate } from "@t3tools/shared/String";
import * as Equal from "effect/Equal";
import * as Schema from "effect/Schema";
import { msg, useMessages } from "gt-react";

import { useComposerDraftStore } from "../composerDraftStore";
import { connectionAtomRuntime } from "../connection/runtime";
import { newMessageId, newThreadId, randomUUID } from "../lib/utils";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { readEnvironmentThreadsWithFamily, readThreadShell } from "../state/entities";
import { orchestrationEnvironment } from "../state/orchestration";
import { useEnvironmentQueryData } from "../state/query";
import { serverEnvironment } from "../state/server";
import { readEnvironmentScope } from "../state/session";
import { environmentThreadDetails, threadEnvironment } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import {
  captainCanSteerText,
  captainDraftHasPendingContext,
  captainDraftNeedsThread,
  captainSendBlockReason,
  captainTurnControls,
} from "./captainTurnControls";

const getSettings = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "web:captains:get-settings",
  tag: WS_METHODS.serverGetSettings,
});
const decodeProfile = Schema.decodeUnknownSync(CaptainProfile);
const EMPTY_PROFILES: readonly CaptainProfile[] = [];
const EMPTY_TASKS: readonly ScheduledTask[] = [];
const selectProfiles = (config: ServerConfig | null) => config?.settings.captains ?? EMPTY_PROFILES;

function valueOrThrow<A, E>(result: AtomCommandResult<A, E>): A {
  if (result._tag === "Failure") throw squashAtomCommandFailure(result);
  return result.value;
}

async function findThread(environmentId: EnvironmentId, threadId: ThreadId) {
  return (
    readThreadShell({ environmentId, threadId }) ??
    (await readEnvironmentThreadsWithFamily(environmentId, threadId)).find(
      (thread) => thread.id === threadId,
    )
  );
}

export function useCaptainProfiles(environmentId: EnvironmentId | null): readonly CaptainProfile[] {
  return useAtomValue(serverEnvironment.configValueAtom(environmentId), selectProfiles);
}

export function useCaptainSchedules(environmentId: EnvironmentId | null): readonly ScheduledTask[] {
  const profiles = useCaptainProfiles(environmentId);
  const data = useEnvironmentQueryData(
    environmentId === null || profiles.length === 0
      ? null
      : serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
  );
  if (data === null) return EMPTY_TASKS;
  const threadIds = new Set(profiles.map((profile) => profile.threadId));
  return data.tasks.filter((task) => task.threadId !== null && threadIds.has(task.threadId));
}

export type CaptainCheckInSchedule = Extract<ScheduledTask["schedule"], { type: "fixed_time" }>;
export interface CaptainScheduleChanges {
  readonly title?: string;
  readonly prompt?: string;
  readonly schedule?: CaptainCheckInSchedule;
}

export function useCaptainScheduleActions() {
  const m = useMessages();
  const toggleTask = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    reportFailure: false,
  });
  const upsertTask = useAtomCommand(serverEnvironment.upsertScheduledTask, {
    reportFailure: false,
  });

  function readTask(environmentId: EnvironmentId, id: ScheduledTaskId) {
    const tasks = appAtomRegistry.get(
      serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
    );
    if (tasks._tag !== "Success") {
      throw new Error(m(msg("Wait for schedules to load before changing them.")));
    }
    return tasks.value.tasks.find((task) => task.id === id);
  }

  function requireEnabledCaptain(environmentId: EnvironmentId, threadId: ThreadId) {
    const config = appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId));
    if (
      !config?.settings.captains?.some(
        (profile) => profile.threadId === threadId && profile.enabled,
      )
    ) {
      throw new Error(m(msg("Enable the Captain role before saving or resuming a schedule.")));
    }
    return config;
  }

  return {
    async setEnabled(
      environmentId: EnvironmentId,
      threadId: ThreadId,
      id: ScheduledTaskId,
      enabled: boolean,
    ) {
      if (enabled) requireEnabledCaptain(environmentId, threadId);
      const existing = readTask(environmentId, id);
      if (existing?.threadId !== threadId) {
        throw new Error(m(msg("This task no longer belongs to the Captain thread.")));
      }
      if (enabled === existing.enabled) return;
      valueOrThrow(await toggleTask({ environmentId, input: { id, enabled } }));
    },
    async save(
      environmentId: EnvironmentId,
      threadId: ThreadId,
      id: ScheduledTaskId,
      changes: CaptainScheduleChanges,
      editing: boolean,
    ) {
      const config = requireEnabledCaptain(environmentId, threadId);
      const existing = readTask(environmentId, id);
      if (
        (editing || existing !== undefined) &&
        (existing?.threadId !== threadId || existing.schedule.type !== "fixed_time")
      ) {
        throw new Error(m(msg("This check-in changed. Reopen it from the schedule list.")));
      }
      const title = changes.title?.trim() ?? existing?.title;
      const prompt = changes.prompt?.trim() ?? existing?.prompt;
      const schedule = changes.schedule ?? existing?.schedule;
      if (!title || !prompt || schedule?.type !== "fixed_time") {
        throw new Error(m(msg("Enter a name, message, and time for the check-in.")));
      }
      let input: ScheduledTaskUpsertInput;
      if (existing !== undefined) {
        input = {
          id,
          requireExisting: true,
          title,
          prompt,
          enabled: existing.enabled,
          schedule,
          projectId: existing.projectId,
          workspaceStrategy: existing.workspaceStrategy,
          modelSelection: existing.modelSelection,
          runtimeMode: existing.runtimeMode,
          interactionMode: existing.interactionMode,
          creationSource: existing.creationSource,
        };
      } else {
        const thread = await findThread(environmentId, threadId);
        if (!thread || thread.deletedAt !== null) {
          throw new Error(m(msg("The Captain thread could not be found.")));
        }
        input = {
          id,
          title,
          prompt,
          enabled: true,
          schedule,
          projectId: thread.projectId,
          threadId,
          threadMode: "continue",
          sendMode: "queue",
          workspaceStrategy:
            thread.worktreePath === null
              ? { type: "root" }
              : { type: "existing_worktree", worktreePath: thread.worktreePath },
          modelSelection: thread.modelSelection,
          runtimeMode:
            clampManagedRuntimeMode(config.managedPolicy, thread.runtimeMode) ?? thread.runtimeMode,
          interactionMode: thread.interactionMode,
          creationSource: "web",
        };
      }
      valueOrThrow(await upsertTask({ environmentId, input }));
    },
  };
}

export function useCaptainActions() {
  const m = useMessages();
  const readSettings = useAtomCommand(getSettings, { reportFailure: false });
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const deleteThread = useOrchestrationCommand(threadEnvironment.delete, { reportFailure: false });
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const dispatchCommand = useOrchestrationCommand(orchestrationEnvironment.v2.dispatchCommand, {
    reportFailure: false,
  });
  function requireProfileWriteAccess(environmentId: EnvironmentId, threadId: ThreadId) {
    const denied = requiredScopesForServerSettingsPatch({ removeCaptain: threadId }).find(
      (scope) => !readEnvironmentScope(environmentId, scope),
    );
    if (denied !== undefined) {
      throw new EnvironmentAuthorizationError({
        requiredScope: denied,
        message: m(msg("This connection cannot change Captain profiles.")),
      });
    }
  }

  async function requireThread(environmentId: EnvironmentId, threadId: ThreadId) {
    const thread = await findThread(environmentId, threadId);
    if (!thread || thread.deletedAt !== null) {
      throw new Error(m(msg("The Captain thread could not be found.")));
    }
    return thread;
  }

  function readLiveProjection(ref: ReturnType<typeof scopeThreadRef>) {
    return appAtomRegistry.get(environmentThreadDetails.statusAtom(ref)) === "live"
      ? (appAtomRegistry.get(environmentThreadDetails.quietThreadAtom(ref))?.projection ?? null)
      : null;
  }

  async function sendMessage(
    environmentId: EnvironmentId,
    threadId: ThreadId,
    text: string,
    steerRunId?: RunId,
  ) {
    const message = text.trim();
    if (message.length === 0) throw new Error(m(msg("Enter a message to send.")));
    const ref = scopeThreadRef(environmentId, threadId);
    const currentThread = await requireThread(environmentId, threadId);
    const thread = "source" in currentThread ? currentThread.source : currentThread;
    const policy = appAtomRegistry.get(
      serverEnvironment.configValueAtom(environmentId),
    )?.managedPolicy;
    const blocked = captainSendBlockReason(thread, policy, m);
    if (blocked) throw new Error(blocked);
    if (captainDraftHasPendingContext(ref)) {
      throw new Error(m(msg("Open the thread to finish adding context before sending.")));
    }
    const draft = useComposerDraftStore.getState().getComposerDraft(ref);
    if (draft && captainDraftNeedsThread(draft, thread)) {
      throw new Error(m(msg("Open the thread to send this draft with its context and settings.")));
    }
    if (steerRunId !== undefined) {
      if (
        !captainCanSteerText(message) ||
        captainTurnControls(thread, readLiveProjection(ref), policy).steerRunId !== steerRunId
      ) {
        throw new Error(m(msg("This turn can no longer be steered. You can queue the message.")));
      }
    }

    const messageId = newMessageId();
    const result =
      steerRunId === undefined
        ? await startTurn({
            environmentId,
            input: {
              threadId,
              message: { messageId, role: "user", text: message, attachments: [] },
              runtimeMode: thread.runtimeMode,
              interactionMode: thread.interactionMode,
              dispatchMode: "queue",
            },
          })
        : await dispatchCommand({
            environmentId,
            input: {
              type: "message.dispatch",
              commandId: CommandId.make(randomUUID()),
              createdBy: "user",
              creationSource: "web",
              threadId,
              messageId,
              text: message,
              attachments: [],
              dispatchMode: { type: "steer_active", targetRunId: steerRunId },
            },
          });
    if (result._tag === "Failure") {
      throw new Error(
        isAtomCommandOutcomeUnknown(result)
          ? m(msg("Could not confirm the message was sent. Check the thread before sending again."))
          : atomCommandFailureMessage(result, m),
      );
    }
  }

  async function persistProfile(
    environmentId: EnvironmentId,
    threadId: ThreadId,
    profile: CaptainProfile | null,
    expectedCaptain: CaptainProfile | null,
    onUncertainSave?: () => void,
  ) {
    requireProfileWriteAccess(environmentId, threadId);
    const patch = profile
      ? { setCaptain: profile, expectedCaptain }
      : { removeCaptain: threadId, expectedCaptain };
    const result = await updateSettings({ environmentId, input: { patch } });
    if (result._tag === "Failure" && isAtomCommandOutcomeUnknown(result)) {
      const confirmation = await readSettings({ environmentId, input: {} });
      if (confirmation._tag === "Success") {
        const saved = confirmation.value.captains.find((captain) => captain.threadId === threadId);
        if (Equal.equals(saved ?? null, profile)) return;
      }
      onUncertainSave?.();
    }
    const saved = valueOrThrow(result).captains.find((captain) => captain.threadId === threadId);
    if (!Equal.equals(saved ?? null, profile)) {
      if (saved !== undefined) onUncertainSave?.();
      throw new Error(m(msg("The environment did not save the requested Captain profile.")));
    }
  }

  async function interrupt(environmentId: EnvironmentId, threadId: ThreadId, runId: RunId) {
    const result = await dispatchCommand({
      environmentId,
      input: { type: "run.interrupt", commandId: CommandId.make(randomUUID()), threadId, runId },
    });
    if (result._tag === "Failure") {
      throw new Error(
        isAtomCommandOutcomeUnknown(result)
          ? m(msg("Could not confirm the turn stopped. Check the thread for its current status."))
          : atomCommandFailureMessage(result, m),
      );
    }
  }

  return {
    async create(
      environmentId: EnvironmentId,
      projectId: ProjectId,
      modelSelection: ModelSelection,
      profile: Omit<CaptainProfile, "threadId">,
      runtimeMode: RuntimeMode,
    ): Promise<ThreadId> {
      const threadId = newThreadId();
      requireProfileWriteAccess(environmentId, threadId);
      const captain = decodeProfile({ ...profile, threadId });
      const title = captain.name.trim();
      if (title.length === 0) throw new Error(m(msg("Enter a name for the Captain.")));

      const created = await dispatchCommand({
        environmentId,
        input: {
          type: "thread.create",
          commandId: CommandId.make(randomUUID()),
          createdBy: "user",
          creationSource: "web",
          threadId,
          projectId,
          title,
          modelSelection,
          runtimeMode,
          interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
          branch: null,
          worktreePath: null,
        },
      });
      if (created._tag === "Failure" && isAtomCommandOutcomeUnknown(created)) {
        await requireThread(environmentId, threadId).catch(() => {
          throw new Error(
            m(
              msg`Could not confirm the Captain thread was created. Check for thread ${{ threadId }} before trying again.`,
            ),
            { cause: squashAtomCommandFailure(created) },
          );
        });
      } else {
        valueOrThrow(created);
      }

      let saveMayHaveLanded = false;
      try {
        await persistProfile(environmentId, threadId, captain, null, () => {
          saveMayHaveLanded = true;
        });
      } catch (error) {
        if (saveMayHaveLanded) {
          throw new Error(
            m(
              msg`Could not confirm the Captain profile was saved. Check thread ${{ threadId }} before trying again.`,
            ),
            { cause: error },
          );
        }
        const rollback = await deleteThread({
          environmentId,
          input: { threadId, onlyIfUnused: true },
        });
        if (rollback._tag === "Failure") {
          const reason = atomCommandFailureMessage(rollback, m);
          throw new Error(
            m(
              msg`Captain setup failed and thread ${{ threadId }} could not be removed. ${{ reason }}`,
            ),
            { cause: error },
          );
        }
        throw error;
      }
      return threadId;
    },

    async save(
      environmentId: EnvironmentId,
      profile: CaptainProfile,
      expectedCaptain: CaptainProfile | null,
    ): Promise<void> {
      const captain = decodeProfile(profile);
      requireProfileWriteAccess(environmentId, captain.threadId);
      await requireThread(environmentId, captain.threadId);
      await persistProfile(environmentId, captain.threadId, captain, expectedCaptain);
    },

    async remove(environmentId: EnvironmentId, profile: CaptainProfile): Promise<void> {
      await persistProfile(environmentId, profile.threadId, null, profile);
    },

    send: sendMessage,

    async assign(
      environmentId: EnvironmentId,
      profile: CaptainProfile,
      thread: OrchestrationV2ThreadShell,
      parentRunId: RunId,
      parentNodeId: NodeId,
      commandId: CommandId,
      task: string,
    ) {
      const result = await dispatchCommand({
        environmentId,
        input: {
          type: "delegated_task.request",
          captainAssignment: true,
          createdBy: "user",
          creationSource: "web",
          commandId,
          parentThreadId: thread.id,
          parentRunId,
          parentNodeId,
          title: truncate(task.split("\n", 1)[0] ?? task, 80),
          task,
          modelSelection: thread.modelSelection,
          runtimeMode: thread.runtimeMode,
          interactionMode: thread.interactionMode,
          completionWake: "always",
          ...(profile.isolation === "worktree"
            ? {
                workspaceStrategy: {
                  type: "worktree",
                  baseRef: thread.branch ?? "HEAD",
                  startFromOrigin: false,
                },
              }
            : {}),
        },
      });
      if (result._tag === "Failure") {
        throw new Error(
          isAtomCommandOutcomeUnknown(result)
            ? m(
                msg(
                  "Could not confirm the message was sent. Check the thread before sending again.",
                ),
              )
            : atomCommandFailureMessage(result, m),
        );
      }
    },
    async stop(environmentId: EnvironmentId, threadId: ThreadId, runId: RunId): Promise<void> {
      const ref = scopeThreadRef(environmentId, threadId);
      const thread = readThreadShell(ref)?.source;
      if (
        !thread ||
        captainTurnControls(thread, readLiveProjection(ref), undefined).stopRunId !== runId
      ) {
        throw new Error(m(msg("This turn is no longer available to stop.")));
      }
      return interrupt(environmentId, threadId, runId);
    },
    async stopWorker(environmentId: EnvironmentId, threadId: ThreadId, runId: RunId) {
      const current = readThreadShell(scopeThreadRef(environmentId, threadId))?.source;
      if (current?.activeRunId !== runId || current.lineage.relationshipToParent !== "subagent") {
        throw new Error(m(msg("This turn is no longer available to stop.")));
      }
      return interrupt(environmentId, threadId, runId);
    },
  };
}
