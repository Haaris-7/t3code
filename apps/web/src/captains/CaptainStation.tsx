import { CaptainSchedules } from "./CaptainSchedules";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  type CaptainProfile,
  type EnvironmentId,
  type OrchestrationV2ThreadShell as Shell,
} from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import { T, msg, useGT, useMessages } from "gt-react";
import {
  ArrowUpRightIcon,
  BrainIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  ClockIcon,
  FolderIcon,
  ForwardIcon,
  GitBranchIcon,
  MessagesSquareIcon,
  PencilIcon,
  SlidersHorizontalIcon,
  UsersIcon,
} from "lucide-react";
import { useState } from "react";
import { useOpenThreadFamily } from "../components/ThreadRouteView";
import { CaptainCrew } from "./CaptainCrew";
import ChatMarkdown from "../components/ChatMarkdown";
import { Button } from "../components/ui/button";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "../components/ui/menu";
import { toastManager } from "../components/ui/toast";
import { requestConfirmDialog } from "../confirmDialog";
import { cn } from "../lib/utils";
import {
  useDescendantSubagentShells,
  useProjects,
  useThreadRelationshipShells,
  useThreadProjection,
} from "../state/entities";
import { CaptainComposer } from "./CaptainComposer";
import { CaptainAvatar } from "./CaptainAvatar";
import { CaptainSky } from "./CaptainSky";
import { useCaptainActions, useCaptainSchedules } from "./useCaptainActions";

const needsInput = (thread: Shell) =>
  Boolean(thread.pendingRuntimeRequest || thread.hasActionableProposedPlan);
const working = (thread: Shell) =>
  Boolean(
    thread.activeRunId ||
    thread.activityRunStatus ||
    thread.status === "queued" ||
    thread.runningSubagentCount,
  );
const time = (date: Date) =>
  date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

function briefingPreview(text: string) {
  const first = text.split(/\n\s*\n/).find((paragraph) => paragraph.length > 70);
  if (first && first.length < 520) return first;
  const excerpt = text.slice(0, 510);
  const boundary = excerpt.lastIndexOf(". ");
  return boundary > 100 ? excerpt.slice(0, boundary + 1) : excerpt.replace(/\s+\S*$/, "") + "…";
}

function Status({ thread }: { thread: Shell }) {
  const gt = useGT();
  const [label, color] = needsInput(thread)
    ? [gt`Needs you`, "bg-warning"]
    : thread.status === "failed"
      ? [gt`Failed`, "bg-destructive"]
      : working(thread)
        ? [gt`Working`, "bg-success"]
        : thread.status === "completed"
          ? [gt`Done`, "bg-info"]
          : thread.status === "idle"
            ? [gt`Ready`, "bg-success"]
            : [gt`Stopped`, "bg-muted-foreground"];
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-black/35 px-2 py-1 text-xs font-medium ring-inset ring-1 ring-white/15">
      <span className={cn("size-1.5 rounded-full", color)} />
      {label}
    </span>
  );
}

type StationProps = {
  environmentId: EnvironmentId;
  profile: CaptainProfile;
  recipients: readonly CaptainProfile[];
  handOff: (recipient: CaptainProfile, text: string) => void;
  canEdit: boolean;
  canOperate: boolean;
  onEdit: () => void;
  onRemove: () => void;
};

export function CaptainStation({
  environmentId,
  profile,
  recipients,
  handOff,
  canEdit,
  canOperate,
  onEdit,
  onRemove,
}: StationProps) {
  const gt = useGT();
  const m = useMessages();
  const { threadId, name } = profile;
  const ref = scopeThreadRef(environmentId, threadId);
  const family = useThreadRelationshipShells(ref);
  const descendants = useDescendantSubagentShells(ref);
  const captain = family.find((item) => item.id === threadId);
  const crew = Array.from(
    new Map(
      [
        ...family.filter(
          (item) =>
            item.lineage.parentThreadId === threadId &&
            item.lineage.relationshipToParent === "subagent",
        ),
        ...descendants,
      ].map((item) => [item.id, item]),
    ).values(),
  )
    .filter((item) => !item.deletedAt)
    .sort(
      (a, b) =>
        Number(needsInput(b)) - Number(needsInput(a)) ||
        Number(working(b)) - Number(working(a)) ||
        DateTime.toEpochMillis(b.updatedAt) - DateTime.toEpochMillis(a.updatedAt),
    );
  const project = useProjects().find(
    (item) => item.environmentId === environmentId && item.id === captain?.projectId,
  );
  const tasks = useCaptainSchedules(environmentId).filter((item) => item.threadId === threadId);
  const actions = useCaptainActions();
  const [busy, setBusy] = useState(false);

  useOpenThreadFamily(ref, true);
  const projection = useThreadProjection(ref)?.projection;
  const latest =
    projection?.messages.findLast(
      (message) =>
        message.text.trim() &&
        (message.role === "assistant" ||
          (message.role === "user" && (message.createdBy === "user" || message.scheduledTaskId))),
    ) ?? captain?.latestVisibleMessage;
  const plan = projection?.plans.findLast((item) => item.kind === "todo_list");
  const [expanded, setExpanded] = useState<string | null>(null);
  const needs = captain ? [captain, ...crew].filter(needsInput) : [];
  async function run(action: () => Promise<void>) {
    if (busy) return false;
    setBusy(true);
    try {
      await action();
      setBusy(false);
      return true;
    } catch (error) {
      toastManager.add({
        type: "error",
        title: gt`Captain action failed`,
        description:
          error instanceof Error ? error.message : gt`Check your connection and try again.`,
      });
      setBusy(false);
      return false;
    }
  }
  const edit = (
    <Button size="sm" variant="outline" disabled={busy} onClick={onEdit}>
      <SlidersHorizontalIcon />
      <T>Edit</T>
    </Button>
  );
  return (
    <>
      <div className="relative isolate overflow-hidden rounded-2xl bg-foreground text-white">
        <CaptainSky avatar={profile.avatar} />
        <div className="absolute inset-0 bg-linear-to-r from-black/75 via-black/70 to-black/30 @3xl:from-black/75 @3xl:via-black/35 @3xl:to-transparent" />
        <div className="relative flex items-center gap-3 px-4 py-5 @sm:gap-5 @sm:px-6 @xl:px-7 @xl:py-8">
          <CaptainAvatar avatar={profile.avatar} size={72} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="max-w-full truncate text-2xl font-semibold tracking-tight @md:text-3xl">
                {name}
              </h2>
              {!profile.enabled ? (
                <span className="text-xs">
                  <T>Role off</T>
                </span>
              ) : captain ? (
                <Status thread={captain} />
              ) : null}
            </div>
            <div className="mt-1.5 flex min-w-0 items-center gap-1.5 text-xs text-white/90 @sm:text-sm">
              <FolderIcon className="size-3.5 shrink-0" />
              <span className="truncate">{project?.title ?? gt`Thread unavailable`}</span>
              {captain && (
                <>
                  <span>·</span>
                  <span className="truncate">{captain.modelSelection.model}</span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="mt-6 grid min-w-0 gap-8 @3xl:grid-cols-[minmax(0,1fr)_265px] @3xl:gap-10">
        <div className="min-w-0 space-y-7">
          {needs.length > 0 && (
            <div className="space-y-1 rounded-xl border border-warning/35 bg-warning/8 p-3">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <CircleAlertIcon className="size-4 text-warning-foreground" />
                <T>Needs you</T>
              </h3>
              {needs.map((thread) => (
                <Link
                  key={thread.id}
                  to="/$environmentId/$threadId"
                  params={{ environmentId, threadId: thread.id }}
                  className="flex items-center gap-3 rounded-md p-1 text-sm hover:bg-warning/15"
                >
                  <span className="min-w-0 flex-1 truncate">{thread.title}</span>
                  {thread.pendingRuntimeRequest ? gt`Respond` : gt`Review plan`}
                  <ChevronRightIcon className="size-4" />
                </Link>
              ))}
            </div>
          )}
          <section>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="font-semibold tracking-tight">
                <T>Briefing</T>
              </h3>
              <Link
                className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring"
                to="/$environmentId/$threadId"
                params={ref}
              >
                <MessagesSquareIcon className="size-3.5" />
                <T>Open thread</T>
                <ArrowUpRightIcon className="size-3.5" />
              </Link>
            </div>
            {!captain ? (
              <p className="text-sm text-muted-foreground">
                <T>
                  This thread is unavailable. Restore it from the archive or remove its profile.
                </T>
              </p>
            ) : (
              <>
                {captain.status === "failed" && (
                  <p
                    role="alert"
                    className="mb-3 text-sm wrap-anywhere text-destructive-foreground"
                  >
                    {captain.lastError || gt`This run failed. Open the thread for details.`}
                  </p>
                )}
                {latest ? (
                  <div className="mb-5">
                    <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
                      <strong className="truncate text-foreground">
                        {latest.role === "user" ? gt`Last request` : name}
                      </strong>
                      {time(DateTime.toDate(latest.updatedAt))}
                      {canOperate && latest.role === "assistant" && recipients.length > 0 && (
                        <div className="ml-auto">
                          <Menu>
                            <MenuTrigger render={<Button size="compact" variant="ghost-muted" />}>
                              <ForwardIcon />
                              {m(msg({ context: "submenu, move or share the thread" })`Hand off`)}
                            </MenuTrigger>
                            <MenuPopup align="end">
                              {recipients.map((recipient) => (
                                <MenuItem
                                  key={recipient.threadId}
                                  onClick={() => handOff(recipient, latest.text)}
                                >
                                  <CaptainAvatar avatar={recipient.avatar} size={22} />
                                  {recipient.name}
                                </MenuItem>
                              ))}
                            </MenuPopup>
                          </Menu>
                        </div>
                      )}
                    </div>
                    <div className="max-h-80 overflow-auto text-sm leading-relaxed wrap-anywhere">
                      <ChatMarkdown
                        text={
                          expanded === latest.id || latest.text.length <= 520
                            ? latest.text
                            : briefingPreview(latest.text)
                        }
                        cwd={captain.worktreePath ?? project?.workspaceRoot}
                        threadRef={ref}
                        parseRawHtml={false}
                      />
                    </div>
                    {latest.text.length > 520 && (
                      <Button
                        size="compact"
                        variant="ghost-muted"
                        onClick={() => setExpanded(expanded === latest.id ? null : latest.id)}
                      >
                        {expanded === latest.id ? gt`Show less` : gt`Read full briefing`}
                      </Button>
                    )}
                  </div>
                ) : (
                  <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
                    {working(captain)
                      ? gt`Working on your request…`
                      : captain.latestRunId
                        ? gt`Open the thread to see the latest activity.`
                        : gt`Send a goal to start. Your Captain will report back here as the work moves forward.`}
                  </p>
                )}
                {profile.enabled && canOperate && (
                  <CaptainComposer
                    threadRef={ref}
                    name={name}
                    busy={busy}
                    queue={Boolean(captain.activeRunId || captain.status === "queued")}
                    onSend={(text) => run(() => actions.send(environmentId, threadId, text))}
                  />
                )}
                {!profile.enabled && (
                  <p className="text-sm text-muted-foreground">
                    <T>
                      Captain instructions are off. Scheduled messages still reach the ordinary
                      thread.
                    </T>
                  </p>
                )}
              </>
            )}
          </section>
          {plan && plan.steps.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer font-semibold">
                <T>Latest plan</T>{" "}
                <span className="ml-2 text-muted-foreground">
                  {plan.steps.filter((step) => step.status === "completed").length}/
                  {plan.steps.length}
                </span>
              </summary>
              <ol className="mt-3 space-y-2">
                {plan.steps.map((step) => (
                  <li key={step.id} className="flex items-start gap-2">
                    {step.status === "completed" ? (
                      <CircleCheckIcon className="mt-0.5 size-4 shrink-0 text-success" />
                    ) : (
                      <ClockIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    )}
                    {step.text}
                  </li>
                ))}
              </ol>
            </details>
          )}
          <CaptainCrew
            environmentId={environmentId}
            crew={crew}
            subagents={projection?.subagents ?? []}
          />
        </div>
        <aside className="min-w-0 divide-y text-sm @3xl:border-l @3xl:pl-6">
          <section className="pb-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="font-semibold">
                <T>Standing brief</T>
              </h3>
              {canEdit && edit}
            </div>
            <p className="line-clamp-6 leading-relaxed whitespace-pre-wrap text-muted-foreground wrap-anywhere">
              {profile.mission}
            </p>
            <div className="mt-4 space-y-2 text-sm">
              <div className="flex items-center gap-2">
                <GitBranchIcon className="size-4 text-muted-foreground" />
                {profile.isolation === "worktree" ? gt`Separate worktrees` : gt`Shared checkout`}
              </div>
              <div className="flex items-center gap-2">
                <UsersIcon className="size-4 text-muted-foreground" />
                {gt`Worker limit: ${{ count: profile.maxWorkers }}`}
              </div>
            </div>
          </section>
          <section className="py-4">
            <div className="flex items-center gap-2">
              <BrainIcon className="size-4 text-muted-foreground" />
              <h3 className="flex-1 font-semibold">
                <T>Memory</T>
              </h3>
              {canEdit && (
                <Button
                  variant="ghost-muted"
                  size="icon-xs"
                  aria-label={gt`Edit memory`}
                  onClick={onEdit}
                >
                  <PencilIcon />
                </Button>
              )}
            </div>
            <p className="mt-2 max-h-48 overflow-auto text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground wrap-anywhere">
              {profile.memory || gt`Add rules or context to carry into every turn.`}
            </p>
          </section>
          <CaptainSchedules
            environmentId={environmentId}
            profile={profile}
            canOperate={canOperate && !!captain}
          />
          {canEdit && (
            <div className="flex flex-wrap items-center gap-1 pt-3">
              <Button
                variant="ghost-muted"
                size="compact"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    if (
                      profile.enabled &&
                      tasks.some((task) => task.enabled) &&
                      !(await requestConfirmDialog(
                        gt`Turn off the Captain role? Active schedules will keep sending messages to the ordinary thread. Pause them first if you want check-ins to stop.`,
                      ))
                    )
                      return;
                    await actions.save(environmentId, { ...profile, enabled: !profile.enabled });
                  })
                }
              >
                {profile.enabled ? gt`Disable role` : gt`Enable role`}
              </Button>
              <Button
                variant="ghost-destructive"
                size="compact"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    if (
                      await requestConfirmDialog(
                        gt`Remove this Captain and its saved memory? The thread, workers and schedules will remain.`,
                        { variant: "destructive" },
                      )
                    ) {
                      await actions.remove(environmentId, threadId);
                      onRemove();
                    }
                  })
                }
              >
                <T>Remove</T>
              </Button>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
