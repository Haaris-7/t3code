import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { formatSubagentDisplayTitle } from "@t3tools/client-runtime/state/subagent-display";
import {
  isPreferredRemoteSubagent,
  resolveShellReconciledSubagentTiming,
} from "@t3tools/client-runtime/state/thread-subagents";
import {
  orchestrationV2SubagentDisplayStatus,
  type EnvironmentId,
  type OrchestrationV2Subagent,
  type OrchestrationV2ThreadShell as Shell,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

export const crewFilters = ["all", "active", "attention", "finished"] as const;
export type CrewFilter = (typeof crewFilters)[number];

type CrewStatus =
  | Shell["status"]
  | OrchestrationV2Subagent["status"]
  | "needs_input"
  | "review_plan"
  | "stopping";

export type CrewRow = ReturnType<typeof crewRow>;

export function crewReportText(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text &&
    !/^Child task (?:ended with status \w+|completed without an assistant result)\.?$/i.test(text)
    ? text
    : null;
}

function crewStatus(shell: Shell | null, agent: OrchestrationV2Subagent | null): CrewStatus {
  if (shell?.pendingRuntimeRequest) return "needs_input";
  if (shell?.hasActionableProposedPlan) return "review_plan";
  if (shell?.latestRunStopRequested && shell.activeRunId) return "stopping";
  if (shell?.activityRunStatus) return shell.activityRunStatus;
  if (
    shell?.status === "failed" &&
    (!agent || DateTime.toEpochMillis(shell.updatedAt) >= DateTime.toEpochMillis(agent.updatedAt))
  )
    return "failed";
  if (
    shell?.status === "queued" ||
    shell?.status === "preparing" ||
    shell?.status === "starting" ||
    shell?.status === "running" ||
    shell?.status === "waiting"
  )
    return shell.status;
  if (shell?.blockedOnThreadWait || (shell?.runningSubagentCount ?? 0) > 0) return "waiting";
  if (agent) return orchestrationV2SubagentDisplayStatus(agent);
  return shell?.status ?? "idle";
}

function statusGroup(status: CrewStatus): Exclude<CrewFilter, "all"> | null {
  switch (status) {
    case "needs_input":
    case "review_plan":
    case "failed":
      return "attention";
    case "queued":
    case "pending":
    case "preparing":
    case "starting":
    case "running":
    case "waiting":
    case "stopping":
      return "active";
    case "completed":
    case "cancelled":
    case "interrupted":
    case "rolled_back":
      return "finished";
    case "idle":
      return null;
  }
}

function crewRow(
  key: string,
  environmentId: EnvironmentId,
  shell: Shell | null,
  sourceAgent: OrchestrationV2Subagent | null,
) {
  const remote = sourceAgent?.remoteChild;
  const localThreadId = shell?.id ?? sourceAgent?.childThreadId;
  const workerRef = remote
    ? scopeThreadRef(remote.environmentId, remote.threadId)
    : localThreadId
      ? scopeThreadRef(environmentId, localThreadId)
      : null;
  const parentRef = sourceAgent ? scopeThreadRef(environmentId, sourceAgent.threadId) : null;
  const agent =
    shell &&
    sourceAgent &&
    !sourceAgent.workflow &&
    resolveShellReconciledSubagentTiming(
      DateTime.toEpochMillis(sourceAgent.completedAt ?? sourceAgent.updatedAt),
      shell,
    ) &&
    (sourceAgent.completedAt !== null || shell.activityRunStatus === null)
      ? null
      : sourceAgent;
  const status = crewStatus(shell, agent);
  const group = statusGroup(status);
  const result = crewReportText(agent?.result);
  const progress = crewReportText(agent?.progress);
  const latest = shell?.latestVisibleMessage;
  const error = status === "failed" ? shell?.lastError?.trim() || null : null;
  const updatedAt = shell?.updatedAt;
  const timestamp =
    agent &&
    (!updatedAt || DateTime.toEpochMillis(agent.updatedAt) > DateTime.toEpochMillis(updatedAt))
      ? agent.updatedAt
      : updatedAt;
  const title = remote?.title?.trim() || shell?.title.trim() || sourceAgent?.title?.trim();
  return {
    key,
    shell,
    agent,
    remote,
    workerRef,
    parentRef,
    status,
    group,
    result,
    progress,
    error,
    timestamp,
    title: title ? formatSubagentDisplayTitle(title).trim() : null,
    model: agent?.executedModel ?? shell?.modelSelection.model ?? sourceAgent?.model ?? null,
    preview:
      error ??
      (group === "active" ? (progress ?? result) : (result ?? progress)) ??
      (latest?.role === "assistant" ? latest.text : null),
  };
}

export function buildCrewRows(
  environmentId: EnvironmentId,
  crew: readonly Shell[],
  subagents: readonly OrchestrationV2Subagent[],
): CrewRow[] {
  const agents = new Map<string, OrchestrationV2Subagent>();
  for (const agent of subagents) {
    const remote = agent.remoteChild;
    const key = remote
      ? scopedThreadKey(scopeThreadRef(remote.environmentId, remote.threadId))
      : agent.childThreadId
        ? scopedThreadKey(scopeThreadRef(environmentId, agent.childThreadId))
        : `agent:${agent.id}`;
    const current = agents.get(key);
    if (!current || isPreferredRemoteSubagent(agent, current)) agents.set(key, agent);
  }
  const rows = [];
  for (const shell of crew) {
    const key = scopedThreadKey(scopeThreadRef(environmentId, shell.id));
    const agent = agents.get(key) ?? null;
    agents.delete(key);
    if (!shell.deletedAt) rows.push(crewRow(key, environmentId, shell, agent));
  }
  for (const [key, agent] of agents) rows.push(crewRow(key, environmentId, null, agent));
  const priority = (row: CrewRow) =>
    row.group === "attention" ? 0 : row.group === "active" ? 1 : 2;
  return rows.sort((left, right) => priority(left) - priority(right));
}
