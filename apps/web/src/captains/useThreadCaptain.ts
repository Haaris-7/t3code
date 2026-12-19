import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isListedThreadLineage } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts";

import { useQuietThreadShell } from "../state/entities";
import { environmentSummaries } from "../state/presentation";
import { useCaptainProfiles } from "./useCaptainActions";

export function useThreadCaptain(ref: ScopedThreadRef | null) {
  const thread = useQuietThreadShell(ref);
  const delegatedFrom = thread?.delegatedFrom ?? null;
  const delegationEnvironmentId = delegatedFrom?.environmentId ?? null;
  const localProfiles = useCaptainProfiles(ref?.environmentId ?? null);
  const delegationEnvironmentConnected = useAtomValue(
    environmentSummaries.connectedEnvironmentIdsAtom,
    (ids) => delegationEnvironmentId !== null && ids.includes(delegationEnvironmentId),
  );
  const delegationProfiles = useCaptainProfiles(
    delegationEnvironmentConnected ? delegationEnvironmentId : null,
  );

  if (ref === null || thread?.deletedAt != null) return null;
  const { environmentId, threadId } = ref;
  const ownProfile = localProfiles.find((profile) => profile.threadId === threadId);
  if (ownProfile) return { environmentId, profile: ownProfile, isOwnThread: true };

  if (delegatedFrom !== null) {
    if (!delegationEnvironmentConnected) return null;
    const profile = delegationProfiles.find(
      (profile) => profile.threadId === delegatedFrom.threadId,
    );
    return profile
      ? { environmentId: delegatedFrom.environmentId, profile, isOwnThread: false }
      : null;
  }

  if (thread === null) return null;
  const { parentThreadId, relationshipToParent, rootThreadId } = thread.lineage;
  if (relationshipToParent !== "subagent" || parentThreadId === null) return null;
  const profile =
    localProfiles.find((profile) => profile.threadId === parentThreadId) ??
    localProfiles.find((profile) => profile.threadId === rootThreadId);
  return profile ? { environmentId, profile, isOwnThread: false } : null;
}

export function canPromoteThread(thread: EnvironmentThreadShell) {
  return (
    thread.archivedAt === null &&
    thread.deletedAt === null &&
    thread.lineage.parentThreadId === null &&
    isListedThreadLineage(thread.lineage) &&
    thread.delegatedFrom == null &&
    thread.workflowRun == null
  );
}
