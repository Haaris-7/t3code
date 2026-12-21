import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import {
  resolveActiveThreadRun,
  runStopRequested,
  threadCanSteer,
} from "@t3tools/client-runtime/state/thread-workflows";
import {
  isRuntimeModeAbove,
  type ManagedPolicySummary,
  type OrchestrationV2ThreadShell,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { isSlashCommand } from "@t3tools/shared/composerTrigger";
import { modelSelectionsEqual } from "@t3tools/shared/model";
import { msg, type useGT } from "gt-react";
import { threadHandoffSendBlockReason } from "../components/chat/ThreadHandoffBanner";
import { pendingDraftWork } from "../components/chat/pendingDraftWork";
import { hasPendingKeys } from "../components/chat/pendingKeys";
import { countPreparingComposerImages } from "../components/chat/preparingComposerImages";
import { runtimeModeDenial } from "../components/chat/runtimeModeConfig";
import {
  composerDraftHasNonPromptContent,
  resolveComposerDraftKey,
  useComposerDraftStore,
  type ComposerThreadDraftState,
} from "../composerDraftStore";
import type { MessageResolver } from "../i18n/messages";
import { draftModelSelectionApplies } from "../lib/chatThreadActions";

export function captainSendBlockReason(
  thread: OrchestrationV2ThreadShell,
  policy: ManagedPolicySummary | undefined,
  resolve: MessageResolver,
) {
  if (thread.archivedAt !== null) return resolve(msg("This thread is archived."));
  return (
    threadHandoffSendBlockReason({ handoff: thread.handoff ?? null }, resolve) ??
    runtimeModeDenial(policy, thread.runtimeMode, resolve)
  );
}

export function captainDraftNeedsThread(
  draft: ComposerThreadDraftState,
  thread: OrchestrationV2ThreadShell,
): boolean {
  const draftModel =
    draft.activeProvider === null
      ? undefined
      : draft.modelSelectionByProvider[draft.activeProvider];
  return (
    composerDraftHasNonPromptContent(draft) ||
    (draft.runtimeMode !== null && draft.runtimeMode !== thread.runtimeMode) ||
    (draft.interactionMode !== null && draft.interactionMode !== thread.interactionMode) ||
    (draftModelSelectionApplies(draft, thread.latestRunId !== null || thread.itemCount > 0) &&
      draftModel !== undefined &&
      !modelSelectionsEqual(draftModel, thread.modelSelection))
  );
}

export function captainDraftHasPendingContext(ref: ScopedThreadRef): boolean {
  const key = resolveComposerDraftKey(useComposerDraftStore.getState(), ref);
  return (
    key !== null &&
    (hasPendingKeys(key) || pendingDraftWork.has(key) || countPreparingComposerImages(key) > 0)
  );
}

export function delegationPrompt(gt: ReturnType<typeof useGT>) {
  return gt`Break this goal into independent assignments. Delegate them to your crew, then verify the combined result and report back. Goal: `;
}

export function captainCanSteerText(text: string): boolean {
  return !isSlashCommand({ text, attachments: [] });
}

export function captainTurnControls(
  thread: OrchestrationV2ThreadShell,
  projection: ThreadStructure | null,
  policy: ManagedPolicySummary | undefined,
) {
  const queue =
    thread.activeRunId !== null ||
    thread.status === "queued" ||
    (projection?.runs.some((run) => run.status === "queued") ?? false);
  const unavailable = { queue, stopRunId: null, steerRunId: null };
  if (!projection || thread.archivedAt !== null || thread.deletedAt !== null) return unavailable;

  const run = resolveActiveThreadRun(projection);
  if (
    !run ||
    run.id !== thread.activeRunId ||
    run.status === "waiting" ||
    (thread.latestRunId === run.id && thread.latestRunStopRequested === true) ||
    runStopRequested(projection, run.id)
  ) {
    return unavailable;
  }

  if (run.rootNodeId === null || run.providerThreadId === null) return unavailable;
  if (run.status !== "running") return { ...unavailable, stopRunId: run.id };

  const hasRunningTurn =
    run.activeAttemptId !== null &&
    projection.providerTurns.some(
      (turn) => turn.runAttemptId === run.activeAttemptId && turn.status === "running",
    );
  if (!hasRunningTurn) return unavailable;

  const providerThread = projection.providerThreads.find(
    (item) => item.id === run.providerThreadId,
  );
  const session = projection.providerSessions.find(
    (item) => item.id === providerThread?.providerSessionId,
  );
  const stopOnly = {
    ...unavailable,
    stopRunId: session?.capabilities.turns.supportsInterrupt === false ? null : run.id,
  };
  const attempt = projection.attempts.find((item) => item.id === run.activeAttemptId);
  const message = projection.messages.find((item) => item.id === run.userMessageId);
  if (
    !attempt ||
    !session ||
    session.status === "stopped" ||
    session.status === "error" ||
    !message ||
    thread.pendingRuntimeRequest !== null ||
    !modelSelectionsEqual(run.modelSelection, thread.modelSelection) ||
    isRuntimeModeAbove(
      attempt.startedModes?.runtimeMode ?? "full-access",
      policy?.limits?.maxRuntimeMode,
    ) ||
    projection.runs.some((item) => item.status === "queued" && item.queueHeld === true)
  ) {
    return stopOnly;
  }

  const compactCommandIsActive =
    message.attachments.length === 0 &&
    ["/compact", "/logout"].includes(message.text.trim().toLowerCase());
  const compactionRunning = projection.turnItems.some(
    (item) => item.type === "compaction" && item.runId === run.id && item.status === "running",
  );
  return threadCanSteer(projection, {
    activeRunId: run.id,
    compactCommandIsActive,
    compactionRunning,
  })
    ? { ...stopOnly, steerRunId: run.id }
    : stopOnly;
}
