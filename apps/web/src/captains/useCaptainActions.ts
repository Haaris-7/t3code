import { useAtomValue } from "@effect/atom-react";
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
  DEFAULT_PROVIDER_INTERACTION_MODE,
  EnvironmentAuthorizationError,
  requiredScopesForServerSettingsPatch,
  WS_METHODS,
  type EnvironmentId,
  type ModelSelection,
  type ProjectId,
  type RuntimeMode,
  type ScheduledTask,
  type ServerConfig,
  type ThreadId,
} from "@t3tools/contracts";
import * as Equal from "effect/Equal";
import * as Schema from "effect/Schema";
import { msg, useMessages } from "gt-react";

import { connectionAtomRuntime } from "../connection/runtime";
import { newMessageId, newThreadId } from "../lib/utils";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { readEnvironmentThreadsWithFamily, readThreadShell } from "../state/entities";
import { useEnvironmentQueryData } from "../state/query";
import { serverEnvironment } from "../state/server";
import { readEnvironmentScope } from "../state/session";
import { threadEnvironment } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";
import { useOrchestrationCommand } from "../state/use-orchestration-command";

const getSettings = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "web:captains:get-settings",
  tag: WS_METHODS.serverGetSettings,
});
const decodeProfile = Schema.decodeUnknownSync(CaptainProfile);
const EMPTY_PROFILES: readonly CaptainProfile[] = [];
const EMPTY_TASKS: readonly ScheduledTask[] = [];
const PROFILE_WRITE_SCOPES = requiredScopesForServerSettingsPatch({ captains: EMPTY_PROFILES });
const selectProfiles = (config: ServerConfig | null) => config?.settings.captains ?? EMPTY_PROFILES;

const pendingProfileUpdates = new Map<EnvironmentId, Promise<void>>();

async function serializeProfileUpdate(environmentId: EnvironmentId, update: () => Promise<void>) {
  const previous = pendingProfileUpdates.get(environmentId) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(update);
  pendingProfileUpdates.set(environmentId, current);
  try {
    await current;
  } finally {
    if (pendingProfileUpdates.get(environmentId) === current) {
      pendingProfileUpdates.delete(environmentId);
    }
  }
}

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

export function useCaptainActions() {
  const m = useMessages();
  const readSettings = useAtomCommand(getSettings, { reportFailure: false });
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const createThread = useOrchestrationCommand(threadEnvironment.create, { reportFailure: false });
  const deleteThread = useOrchestrationCommand(threadEnvironment.delete, { reportFailure: false });
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const upsertTask = useAtomCommand(serverEnvironment.upsertScheduledTask, {
    reportFailure: false,
  });

  function requireProfileWriteAccess(environmentId: EnvironmentId) {
    const denied = PROFILE_WRITE_SCOPES.find(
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

  async function persistProfile(
    environmentId: EnvironmentId,
    threadId: ThreadId,
    profile: CaptainProfile | null,
    onUncertainSave?: () => void,
  ) {
    await serializeProfileUpdate(environmentId, async () => {
      requireProfileWriteAccess(environmentId);
      const { captains } = valueOrThrow(await readSettings({ environmentId, input: {} }));
      const existing = captains.find((captain) => captain.threadId === threadId);
      if (Equal.equals(existing ?? null, profile)) return;

      const next =
        profile === null
          ? captains.filter((captain) => captain.threadId !== threadId)
          : existing === undefined
            ? [...captains, profile]
            : captains.map((captain) => (captain.threadId === threadId ? profile : captain));
      const result = await updateSettings({ environmentId, input: { patch: { captains: next } } });
      if (result._tag === "Failure" && isAtomCommandOutcomeUnknown(result)) {
        const confirmation = await readSettings({ environmentId, input: {} });
        if (confirmation._tag === "Success") {
          const saved = confirmation.value.captains.find(
            (captain) => captain.threadId === threadId,
          );
          if (Equal.equals(saved ?? null, profile)) return;
        }
        onUncertainSave?.();
      }
      const saved = valueOrThrow(result).captains.find((captain) => captain.threadId === threadId);
      if (!Equal.equals(saved ?? null, profile)) {
        if (saved !== undefined) onUncertainSave?.();
        throw new Error(m(msg("The environment did not save the requested Captain profile.")));
      }
    });
  }

  return {
    async create(
      environmentId: EnvironmentId,
      projectId: ProjectId,
      modelSelection: ModelSelection,
      profile: Omit<CaptainProfile, "threadId">,
      runtimeMode: RuntimeMode,
    ): Promise<ThreadId> {
      requireProfileWriteAccess(environmentId);
      const threadId = newThreadId();
      const captain = decodeProfile({ ...profile, threadId });
      const title = captain.name.trim();
      if (title.length === 0) throw new Error(m(msg("Enter a name for the Captain.")));

      const created = await createThread({
        environmentId,
        input: {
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
        await persistProfile(environmentId, threadId, captain, () => {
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

    async save(environmentId: EnvironmentId, profile: CaptainProfile): Promise<void> {
      const captain = decodeProfile(profile);
      requireProfileWriteAccess(environmentId);
      await requireThread(environmentId, captain.threadId);
      await persistProfile(environmentId, captain.threadId, captain);
    },

    async remove(environmentId: EnvironmentId, threadId: ThreadId): Promise<void> {
      await persistProfile(environmentId, threadId, null);
    },

    async send(environmentId: EnvironmentId, threadId: ThreadId, text: string): Promise<void> {
      const message = text.trim();
      if (message.length === 0) throw new Error(m(msg("Enter a message to send.")));
      const thread = await requireThread(environmentId, threadId);
      valueOrThrow(
        await startTurn({
          environmentId,
          input: {
            threadId,
            message: { messageId: newMessageId(), role: "user", text: message, attachments: [] },
            runtimeMode: thread.runtimeMode,
            interactionMode: thread.interactionMode,
            dispatchMode: "queue",
          },
        }),
      );
    },

    async schedule(
      environmentId: EnvironmentId,
      threadId: ThreadId,
      prompt: string,
      hour: number,
      weekdaysOnly: boolean,
    ): Promise<void> {
      if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
        throw new Error(m(msg("Choose an hour from 0 to 23.")));
      }
      const text = prompt.trim();
      if (text.length === 0) throw new Error(m(msg("Enter a prompt to schedule.")));
      const thread = await requireThread(environmentId, threadId);
      const config = appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId));
      valueOrThrow(
        await upsertTask({
          environmentId,
          input: {
            title: thread.title,
            prompt: text,
            enabled: true,
            schedule: {
              type: "fixed_time",
              timeOfDay: `${String(hour).padStart(2, "0")}:00`,
              ...(weekdaysOnly ? { weekdays: [1, 2, 3, 4, 5] } : {}),
            },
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
              clampManagedRuntimeMode(config?.managedPolicy, thread.runtimeMode) ??
              thread.runtimeMode,
            interactionMode: thread.interactionMode,
            creationSource: "web",
          },
        }),
      );
    },
  };
}
