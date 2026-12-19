import { useAtomValue } from "@effect/atom-react";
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
  ArrowUpIcon,
  ArrowUpRightIcon,
  BrainIcon,
  CalendarClockIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  ClockIcon,
  FolderIcon,
  ForwardIcon,
  GitBranchIcon,
  MessagesSquareIcon,
  NetworkIcon,
  PencilIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RadioIcon,
  SlidersHorizontalIcon,
  UsersIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { useOpenThreadFamily } from "../components/ThreadRouteView";
import { threadRelationshipStatusLabel } from "../components/chat/ThreadRelationshipIcon";
import ChatMarkdown from "../components/ChatMarkdown";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogPanel,
  DialogPopup,
  DialogFooter,
  DialogDescription,
} from "../components/ui/dialog";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "../components/ui/menu";
import { Textarea } from "../components/ui/textarea";
import { toastManager } from "../components/ui/toast";
import { requestConfirmDialog } from "../confirmDialog";
import { cn } from "../lib/utils";
import {
  useDescendantSubagentShells,
  useProjects,
  useThreadRelationshipShells,
  useThreadProjection,
} from "../state/entities";
import { serverEnvironment } from "../state/server";
import { CaptainAvatar } from "./CaptainAvatar";
import lookout from "./lookout.svg";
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
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium">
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
  draft: string;
  setDraft: (value: string) => void;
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
  draft,
  setDraft,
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
  const canSchedule = useAtomValue(
    serverEnvironment.upsertScheduledTask.permissionAtom(environmentId),
  );
  const canToggle = useAtomValue(
    serverEnvironment.setScheduledTaskEnabled.permissionAtom(environmentId),
  );
  const actions = useCaptainActions();
  const [busy, setBusy] = useState(false);

  const [scheduling, setScheduling] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  useOpenThreadFamily(ref, !captain);
  const projection = useThreadProjection(ref)?.projection;
  const latest =
    projection?.messages.findLast(
      (message) =>
        message.text.trim() &&
        (message.role === "assistant" ||
          (message.role === "user" && (message.createdBy === "user" || message.scheduledTaskId))),
    ) ?? captain?.latestVisibleMessage;
  const remoteCrew =
    projection?.subagents.flatMap((agent) =>
      agent.remoteChild ? [{ agent, child: agent.remoteChild }] : [],
    ) ?? [];
  const crewSize = crew.length + remoteCrew.length;
  const reports = new Map(
    projection?.subagents.map((worker) => [worker.childThreadId, worker.result || worker.progress]),
  );
  const plan = projection?.plans.findLast((item) => item.kind === "todo_list");
  const [expanded, setExpanded] = useState<string | null>(null);
  const needs = captain ? [captain, ...crew].filter(needsInput) : [];
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toastManager.add({
        type: "error",
        title: gt`Captain action failed`,
        description:
          error instanceof Error ? error.message : gt`Check your connection and try again.`,
      });
    }
    setBusy(false);
  }
  function send() {
    if (!canOperate || !draft.trim() || !profile.enabled || !captain) return;
    void run(async () => {
      await actions.send(environmentId, threadId, draft);
      setDraft("");
    });
  }
  function suggest(message: string) {
    setDraft(message);
    composer.current?.focus();
  }
  const ask = gt`Message ${{ name }}`;
  const edit = (
    <Button size="sm" variant="outline" disabled={busy} onClick={onEdit}>
      <SlidersHorizontalIcon />
      <T>Edit</T>
    </Button>
  );
  return (
    <>
      <div className="relative isolate overflow-hidden rounded-2xl bg-foreground text-white">
        <img
          alt=""
          src={lookout}
          className="absolute inset-0 size-full object-cover object-center @xl:object-right"
        />
        <div className="absolute inset-0 bg-linear-to-r from-black/75 via-black/70 to-black/40 @3xl:from-black/75 @3xl:via-black/45 @3xl:to-transparent" />
        <div className="relative flex items-center gap-4 px-5 py-6 @xl:gap-5 @xl:px-7 @xl:py-8">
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
            <div className="mt-1 flex min-w-0 items-center gap-1.5 text-sm text-white">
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
                  <div className="rounded-2xl border bg-card shadow-xs transition-shadow focus-within:ring-inset focus-within:ring-2 focus-within:ring-ring/40">
                    <textarea
                      ref={composer}
                      rows={3}
                      value={draft}
                      disabled={busy}
                      onChange={(e) => setDraft(e.target.value)}
                      aria-label={ask}
                      placeholder={ask + "…"}
                      className="block w-full resize-y rounded-t-2xl bg-transparent px-4 pt-3 text-base outline-none placeholder:text-muted-foreground sm:text-sm"
                      onKeyDown={(event) => {
                        if (
                          event.key === "Enter" &&
                          !event.shiftKey &&
                          !event.nativeEvent.isComposing &&
                          !window.matchMedia("(pointer: coarse)").matches
                        ) {
                          event.preventDefault();
                          send();
                        }
                      }}
                    />
                    <div className="flex items-center gap-1 p-2">
                      {!draft && (
                        <>
                          <Button
                            variant="ghost-muted"
                            size="compact"
                            onClick={() =>
                              suggest(
                                gt`Give me a concise digest of progress, decisions you need from me and next steps. Check worker reports first.`,
                              )
                            }
                          >
                            <RadioIcon />
                            <T>Get digest</T>
                          </Button>
                          <Button
                            variant="ghost-muted"
                            size="compact"
                            onClick={() =>
                              suggest(
                                gt`Break this goal into independent assignments. Delegate them to your crew, then verify the combined result and report back. Goal: `,
                              )
                            }
                          >
                            <NetworkIcon />
                            <T>Delegate</T>
                          </Button>
                        </>
                      )}
                      <div className="ml-auto" />
                      <Button
                        size="icon-sm-pill"
                        disabled={busy || !draft.trim()}
                        aria-label={gt`Send message`}
                        onClick={send}
                      >
                        <ArrowUpIcon />
                      </Button>
                    </div>
                  </div>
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
          <section>
            <h3 className="flex items-center gap-2 border-b pb-3 font-semibold tracking-tight">
              <T>Crew</T>
              <span className="text-sm font-normal text-muted-foreground">{crewSize}</span>
            </h3>
            {crewSize === 0 ? (
              <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                <UsersIcon className="size-4 shrink-0" />
                <T>Delegated threads will appear here.</T>
              </p>
            ) : (
              <div className="divide-y">
                {(showAll ? crew : crew.slice(0, 6)).map((worker) => (
                  <Link
                    key={worker.id}
                    to="/$environmentId/$threadId"
                    params={{ environmentId, threadId: worker.id }}
                    className="group flex items-center gap-3 py-3 hover:bg-muted/50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{worker.title}</span>
                      <span className="mt-1 block truncate text-xs text-muted-foreground">
                        {reports.get(worker.id) ||
                          worker.latestVisibleMessage?.text ||
                          worker.branch ||
                          worker.modelSelection.model}
                      </span>
                    </span>
                    <Status thread={worker} />
                    <ChevronRightIcon className="size-4 text-muted-foreground group-hover:text-foreground" />
                  </Link>
                ))}
                {(showAll ? remoteCrew : remoteCrew.slice(0, Math.max(0, 6 - crew.length))).map(
                  ({ agent, child }) => (
                    <Link
                      key={agent.id}
                      to="/linked/$viaEnvironmentId/$linkedEnvironmentId/$linkedThreadId"
                      params={{
                        viaEnvironmentId: environmentId,
                        linkedEnvironmentId: child.environmentId,
                        linkedThreadId: child.threadId,
                      }}
                      className="flex items-center gap-3 py-3 hover:bg-muted/50"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">
                          {child.title || agent.title || child.label}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {child.label} · {agent.result || agent.progress || agent.model}
                        </span>
                      </span>
                      <span className="text-xs">
                        {threadRelationshipStatusLabel(agent.status, m)}
                      </span>
                      <ChevronRightIcon className="size-4 text-muted-foreground" />
                    </Link>
                  ),
                )}
                {crewSize > 6 && (
                  <Button variant="ghost" size="sm" onClick={() => setShowAll(!showAll)}>
                    {showAll ? gt`Show fewer` : gt`Show all`}
                  </Button>
                )}
              </div>
            )}
          </section>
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
          <section className="py-4">
            <div className="flex items-center gap-2">
              <CalendarClockIcon className="size-4 text-muted-foreground" />
              <h3 className="flex-1 font-semibold">
                <T>Schedules</T>
              </h3>
              {canSchedule && captain && profile.enabled && (
                <Button
                  variant="ghost-muted"
                  size="icon-xs"
                  aria-label={gt`Add schedule`}
                  onClick={() => setScheduling(true)}
                >
                  <PlusIcon />
                </Button>
              )}
            </div>
            {tasks.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                <T>No recurring check-ins.</T>
              </p>
            ) : (
              tasks.map((task) => (
                <div key={task.id} className="mt-3 flex items-start gap-1">
                  <Link
                    to="/settings/scheduled-tasks"
                    search={{ environmentId, taskId: task.id }}
                    className="min-w-0 flex-1 rounded-md text-sm hover:underline"
                  >
                    <span className="line-clamp-2 wrap-anywhere">{task.prompt}</span>
                    <span className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <ClockIcon className="size-3" />
                      {task.enabled
                        ? task.nextRunAt
                          ? time(new Date(task.nextRunAt))
                          : gt`Scheduled`
                        : gt`Paused`}
                    </span>
                  </Link>
                  {canToggle && (
                    <Button
                      aria-label={task.enabled ? gt`Pause schedule` : gt`Resume schedule`}
                      variant="ghost-muted"
                      disabled={busy}
                      size="icon-xs"
                      onClick={() => void run(() => actions.toggleSchedule(environmentId, task))}
                    >
                      {task.enabled ? <PauseIcon /> : <PlayIcon />}
                    </Button>
                  )}
                </div>
              ))
            )}
          </section>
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
      {scheduling && (
        <ScheduleDialog
          busy={busy}
          onClose={() => setScheduling(false)}
          onCreate={(prompt, hour, weekdays) =>
            void run(async () => {
              await actions.schedule(environmentId, threadId, prompt, hour, weekdays);
              setScheduling(false);
              toastManager.add({ title: gt`Check-in scheduled`, type: "success" });
            })
          }
        />
      )}
    </>
  );
}

function ScheduleDialog({
  busy,
  onClose,
  onCreate,
}: {
  busy: boolean;
  onClose: () => void;
  onCreate: (prompt: string, hour: number, weekdays: boolean) => void;
}) {
  const gt = useGT();
  const [prompt, setPrompt] = useState(
    gt`Check the crew's progress and summarize what changed, what needs my attention and what comes next.`,
  );
  const [hour, setHour] = useState(9);
  const [days, setDays] = useState("weekdays");
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <T>Schedule a check-in</T>
          </DialogTitle>
          <DialogDescription>
            <T>Send a recurring message to this thread using the server’s time zone.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Textarea
            aria-label={gt`Scheduled message`}
            value={prompt}
            rows={4}
            onChange={(e) => setPrompt(e.target.value)}
          />
          <div className="flex gap-3">
            <Select
              value={days}
              onValueChange={(value) => {
                if (value) setDays(value);
              }}
            >
              <SelectTrigger aria-label={gt`Repeat`}>
                <SelectValue>{days === "weekdays" ? gt`Weekdays` : gt`Every day`}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="weekdays">
                  <T>Weekdays</T>
                </SelectItem>
                <SelectItem value="daily">
                  <T>Every day</T>
                </SelectItem>
              </SelectPopup>
            </Select>
            <Select
              value={hour}
              onValueChange={(value) => {
                if (value !== null) setHour(value);
              }}
            >
              <SelectTrigger aria-label={gt`Hour`}>
                <SelectValue>{String(hour).padStart(2, "0")}:00</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {Array.from({ length: 24 }, (_, i) => (
                  <SelectItem key={i} value={i}>
                    {String(i).padStart(2, "0")}:00
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            <T>Cancel</T>
          </Button>
          <Button
            disabled={busy || !prompt.trim()}
            onClick={() => onCreate(prompt, hour, days === "weekdays")}
          >
            <CircleCheckIcon />
            <T>Schedule</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
