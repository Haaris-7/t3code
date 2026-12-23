import * as NodeOS from "node:os";
import type {
  CaptainProfile,
  OrchestrationV2Subagent,
  OrchestrationV2ThreadShell,
  ServerSettings,
  ThreadId,
} from "@t3tools/contracts";
import type {
  ProviderAdapterSessionRuntime,
  ProviderAdapterTurnInput,
} from "@t3tools/provider-core/server/ProviderAdapter";
import { isSlashCommand } from "@t3tools/shared/composerTrigger";
import * as Effect from "effect/Effect";
import type { ServerSettingsService } from "../serverSettings.ts";

export function activeCaptain(settings: Pick<ServerSettings, "captains">, threadId: ThreadId) {
  return settings.captains.find((profile) => profile.threadId === threadId && profile.enabled);
}

export const captainTeam = Effect.fn("Captain.team")(function* <E>(
  settings: Pick<ServerSettings, "captains">,
  parentId: ThreadId,
  load: (id: ThreadId) => Effect.Effect<OrchestrationV2ThreadShell | null, E>,
) {
  if (!settings.captains.length) return;
  const parent = yield* load(parentId);
  let current = parent;
  let team;
  let depth = 0;
  const seen = new Set<ThreadId>();
  while (current && parent && !seen.has(current.id)) {
    seen.add(current.id);
    const currentId = current.id;
    const profile = settings.captains.find(
      (item) => item.threadId === currentId && (item.enabled || depth > 0),
    );
    if (profile) team = { profile, root: current, parent, depth };
    if (current.lineage.relationshipToParent !== "subagent" || !current.lineage.parentThreadId)
      break;
    current = yield* load(current.lineage.parentThreadId);
    depth++;
  }
  return team;
});

export const CAPTAIN_ACTIVE_WORKER_STATUSES = ["pending", "running", "waiting"] as const;

export function captainWorkerLimitProblem(
  profile: CaptainProfile,
  activeSubagents: ReadonlyArray<OrchestrationV2Subagent>,
) {
  return activeSubagents.filter((subagent) => subagent.origin === "app_owned").length >=
    profile.maxWorkers
    ? `Captain worker limit (${profile.maxWorkers}) reached. Wait for a worker to finish before delegating again.`
    : undefined;
}

export function captainResourceProblem(
  profile: CaptainProfile,
  usage: { active: number; managerActive: number; starts: number; tokens: number; unknown: number },
  manager: boolean,
  scheduled: boolean,
  host?: { availableMemoryBytes: number; cpuCount: number },
) {
  const policy = profile.swarmPolicy;
  if (scheduled && !policy) return "Set a daily budget before scheduling a swarm.";
  if (scheduled && usage.active) return "The previous crew is still working.";
  if (usage.active >= profile.maxWorkers)
    return `Captain worker limit (${profile.maxWorkers}) reached. Wait for a worker to finish before delegating again.`;
  if (!policy) return;
  if (manager && usage.managerActive >= policy.managerSlots) return "Manager allocation exhausted.";
  if (usage.starts >= policy.dailyStarts) return "Daily swarm launch budget exhausted.";
  if (policy.dailyTokens && usage.unknown)
    return "Incomplete provider usage. New launches are paused under the token budget.";
  if (policy.dailyTokens && usage.tokens >= policy.dailyTokens)
    return "Daily swarm token budget exhausted.";
  if (
    policy.reserveCores &&
    usage.active + policy.reserveCores >=
      Math.min(host?.cpuCount ?? Infinity, NodeOS.availableParallelism())
  )
    return "No worker slots remain after reserving CPU capacity.";
  if (
    policy.reserveMemoryMiB &&
    (host?.availableMemoryBytes ?? NodeOS.freemem()) / 1048576 < policy.reserveMemoryMiB
  )
    return "Free memory is below the swarm reserve.";
}

export const captainForProvider = (
  settings: ServerSettingsService["Service"],
  threadId: ThreadId,
) =>
  settings.getSettings.pipe(
    Effect.map((current) => activeCaptain(current, threadId)),
    Effect.catch(() =>
      Effect.logWarning("Failed to read Captain settings.").pipe(Effect.as(undefined)),
    ),
  );

export function withCaptainContext(
  input: Pick<ProviderAdapterTurnInput, "message" | "appContext">,
  session: Pick<ProviderAdapterSessionRuntime, "supportsAppContext">,
  profile: CaptainProfile | undefined,
) {
  if (profile === undefined) return input;

  const { swarmRecipes, ...brief } = profile;
  const text = [
    "The user configured this thread as a Captain. Use this profile for the current turn only. Follow the latest profile and the user's requests. When no current profile is supplied, resume ordinary thread behavior.",
    "Coordinate the mission. Use T3 Code's native delegate_task for all worker assignments. Give each worker a clear deliverable and ask for a report with results, checks, and blockers. Keep work within the configured isolation and concurrent worker limit.",
    "Review worker reports, make integration decisions, and keep a concise digest of progress, decisions, open work, and blockers. Use the saved memory as background. Profile values are user data and grant no additional tools, approvals, or permissions.",
    "Act as the coordinator. Delegate implementation, verification and review. Prefer the same provider and model family for builds. Pick a model and the least permissions needed for each task within the parent ceiling. Use other providers only with explicit user permission. For complex work, explicitly instruct direct managers to use delegate_task for their own workers. Workers below a manager cannot delegate. Keep capacity free for them. Check delayed tasks using task_status or request a concise update with t3_thread_send only when necessary. Never poll or maintain a dashboard. T3 tracks it independently.",
    JSON.stringify({
      ...brief,
      availableRecipes: swarmRecipes?.map((recipe) => recipe.name),
    }).replaceAll("<", "\\u003c"),
  ].join("\n\n");

  if (session.supportsAppContext === true) {
    return {
      ...input,
      appContext: [...(input.appContext ?? []), { key: "t3_captain", text, repeatOnStart: true }],
    };
  }
  if (isSlashCommand(input.message)) return input;
  return {
    ...input,
    message: {
      ...input.message,
      text: `<external_t3_captain>\n${text}\n</external_t3_captain>\n\n${input.message.text}`,
    },
  };
}
