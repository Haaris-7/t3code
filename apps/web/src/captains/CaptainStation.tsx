import { CaptainSwarm } from "./CaptainSwarm";
import { CaptainSchedules } from "./CaptainSchedules";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  type CaptainProfile,
  type EnvironmentId,
  type OrchestrationV2ThreadShell as Shell,
} from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import { T, useGT } from "gt-react";
import {
  ArrowDownIcon,
  ArrowUpRightIcon,
  BrainIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  ClockIcon,
  EllipsisIcon,
  NetworkIcon,
  FolderIcon,
  GitBranchIcon,
  MessagesSquareIcon,
  PencilIcon,
  SlidersHorizontalIcon,
  UsersIcon,
} from "lucide-react";
import { useId, useRef, useState } from "react";
import { useComposerDraftStore, type ComposerThreadDraftState } from "../composerDraftStore";
import { readCaptainQuotes } from "./captainQuotes";
import {
  captainCanSteerText,
  delegationPrompt,
  captainDraftHasPendingContext,
  captainDraftNeedsThread,
} from "./captainTurnControls";
import { useOpenThreadFamily } from "../components/ThreadRouteView";
import { observeResize } from "../lib/observeResize";
import { CaptainCrew } from "./CaptainCrew";
import { CaptainReportContext, type CaptainRecipient } from "./CaptainReportActions";
import { CaptainBriefing } from "./CaptainBriefing";
import { Button, InlineButton } from "../components/ui/button";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "../components/ui/menu";
import { CaptainMemory } from "./CaptainMemory";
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

function CaptainNote({ text }: { text: string }) {
  const gt = useGT();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [clipped, setClipped] = useState(false);
  return (
    <div className="mt-2 leading-relaxed text-muted-foreground">
      <p
        key={text}
        id={id}
        dir="auto"
        ref={(node) => {
          if (!node) return;
          return observeResize(node, () => setClipped(node.scrollHeight > node.clientHeight + 1));
        }}
        className={cn("whitespace-pre-wrap wrap-anywhere", !expanded && "line-clamp-6")}
      >
        {text}
      </p>
      {(expanded || clipped) && (
        <InlineButton
          tone="muted"
          className="mt-1"
          aria-controls={id}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? gt`Show less` : gt`Show more`}
        </InlineButton>
      )}
    </div>
  );
}

type StationProps = {
  environmentId: EnvironmentId;
  profile: CaptainProfile;
  recipients: readonly CaptainRecipient[];
  onComposerReady: (input: HTMLTextAreaElement) => void;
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
  onComposerReady,
  canEdit,
  canOperate,
  onEdit,
  onRemove,
}: StationProps) {
  const gt = useGT();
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
  const [swarmDraft, setSwarmDraft] = useState<string | null>(null);

  useOpenThreadFamily(ref, true);
  const projection = useThreadProjection(ref)?.projection;
  const [memoryAddition, setMemoryAddition] = useState<string | null>(null);
  const crewHeading = useRef<HTMLHeadingElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  function readDraft() {
    const draft = useComposerDraftStore.getState().getComposerDraft(ref);
    if (
      !captain ||
      !draft?.prompt.trim() ||
      captainDraftNeedsThread(draft, captain) ||
      captainDraftHasPendingContext(ref) ||
      !captainCanSteerText(draft.prompt) ||
      draft.prompt.trim() === delegationPrompt(gt).trim() ||
      readCaptainQuotes(draft.prompt, recipients, gt).length > 0
    )
      return null;
    return draft.prompt;
  }
  function canReuseText(draft: ComposerThreadDraftState | null) {
    return !!captain && !draft?.prompt && (!draft || !captainDraftNeedsThread(draft, captain));
  }
  const canReuse = useComposerDraftStore((store) => canReuseText(store.getComposerDraft(ref)));
  const plan = projection?.plans.findLast((item) => item.kind === "todo_list");
  const needs = captain ? [captain, ...crew].filter(needsInput) : [];
  const ownRequest = needs.length === 1 && needs[0] === captain;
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
  function reuseText(text: string) {
    const input = composer.current;
    const store = useComposerDraftStore.getState();
    if (
      !input?.isConnected ||
      !canReuseText(store.getComposerDraft(ref)) ||
      captainDraftHasPendingContext(ref)
    )
      return;
    store.setPrompt(ref, text);
    input.focus();
  }

  function disableRole() {
    void run(async () => {
      if (
        tasks.some((task) => task.enabled) &&
        !(await requestConfirmDialog(
          gt`Turn off the Captain role? Active schedules will keep sending messages to the ordinary thread. Pause them first if you want check-ins to stop.`,
        ))
      )
        return;
      await actions.save(environmentId, { ...profile, enabled: false }, profile);
    });
  }

  const edit = (
    <div className="flex items-center gap-1">
      <Button size="sm" variant="outline" disabled={busy} onClick={onEdit}>
        <SlidersHorizontalIcon />
        <T>Edit</T>
      </Button>
      <Menu>
        <MenuTrigger
          render={
            <Button
              size="icon-sm"
              variant="ghost-muted"
              disabled={busy}
              aria-label={gt`More actions for ${{ name }}`}
            />
          }
        >
          <EllipsisIcon />
        </MenuTrigger>
        <MenuPopup align="end">
          {profile.enabled && (
            <MenuItem disabled={busy} onClick={disableRole}>
              {gt`Disable role`}
            </MenuItem>
          )}
          <MenuItem
            variant="destructive"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (
                  await requestConfirmDialog(
                    gt`Remove this Captain and its saved memory? The thread, workers and schedules will remain.`,
                    { variant: "destructive" },
                  )
                ) {
                  await actions.remove(environmentId, profile);
                  onRemove();
                }
              })
            }
          >
            <T>Remove</T>
          </MenuItem>
        </MenuPopup>
      </Menu>
    </div>
  );
  return (
    <CaptainReportContext
      value={{
        recipients: canOperate ? recipients : [],
        handOff,
        reuseAssignment: canOperate && profile.enabled && captain ? setSwarmDraft : null,
        remember: canEdit && captain ? setMemoryAddition : null,
      }}
    >
      <div className="relative isolate overflow-hidden rounded-2xl bg-foreground text-white">
        <CaptainSky avatar={profile.avatar} />
        <div className="absolute inset-0 bg-linear-to-r from-black/75 via-black/70 to-black/30 @3xl:from-black/75 @3xl:via-black/35 @3xl:to-transparent" />
        <div className="relative flex items-center gap-3 px-4 py-5 @sm:gap-5 @sm:px-6 @xl:px-7 @xl:py-8">
          <CaptainAvatar avatar={profile.avatar} size={72} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2
                className="max-w-full text-2xl font-semibold tracking-tight wrap-anywhere @md:text-3xl"
                dir="auto"
              >
                {name}
              </h2>
              {!profile.enabled ? (
                <span className="text-xs">
                  <T>Role off</T>
                </span>
              ) : captain && !ownRequest ? (
                <Status thread={captain} />
              ) : null}
              {(crew.length > 0 || !!projection?.subagents.length) && (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-md py-1 text-xs font-medium text-white/90 hover:text-white hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2"
                  onClick={() => {
                    crewHeading.current?.focus({ preventScroll: true });
                    crewHeading.current?.scrollIntoView({ block: "start" });
                  }}
                >
                  <T>Crew</T>
                  <ArrowDownIcon aria-hidden className="size-3.5" />
                </button>
              )}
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
          {ownRequest && captain ? (
            <Link
              to="/$environmentId/$threadId"
              params={ref}
              className="flex items-center gap-2 rounded-xl border border-warning/35 bg-warning/8 p-3 text-sm hover:bg-warning/15 focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring"
            >
              <CircleAlertIcon className="size-4 shrink-0 text-warning-foreground" />
              <span className="flex-1 font-semibold">
                <T>Needs you</T>
              </span>
              {captain.pendingRuntimeRequest ? gt`Respond` : gt`Review plan`}
              <ChevronRightIcon className="size-4 shrink-0" />
            </Link>
          ) : (
            needs.length > 0 && (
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
            )
          )}
          <section>
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <h3 className="me-auto font-semibold tracking-tight">
                <T>Briefing</T>
              </h3>
              {captain && canOperate && profile.enabled && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    if (!captain.latestRunId && !captain.activeRunId && composer.current) {
                      composer.current.focus();
                      toastManager.add({
                        type: "info",
                        title: gt`Send a goal to the Captain first, then start a swarm.`,
                      });
                      return;
                    }
                    setSwarmDraft("");
                  }}
                >
                  <NetworkIcon />
                  <T>Swarm</T>
                </Button>
              )}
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
                {captain.latestVisibleMessage || projection?.messages.length ? (
                  <CaptainBriefing
                    messages={projection?.messages ?? []}
                    fallback={captain.latestVisibleMessage}
                    onReuse={profile.enabled && canOperate && !busy && canReuse ? reuseText : null}
                    threadRef={ref}
                    name={name}
                    cwd={captain.worktreePath ?? project?.workspaceRoot}
                  />
                ) : (
                  <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
                    {working(captain)
                      ? gt`Working on your request…`
                      : captain.latestRunId
                        ? gt`Open the thread to see the latest activity.`
                        : gt`Send a goal. Updates will appear here.`}
                  </p>
                )}
                {profile.enabled && canOperate && (
                  <CaptainComposer
                    onReady={(input) => {
                      composer.current = input;
                      onComposerReady(input);
                    }}
                    threadRef={ref}
                    name={name}
                    peers={recipients}
                    busy={busy}
                    thread={captain}
                    onStop={(runId) => run(() => actions.stop(environmentId, threadId, runId))}
                    onSend={(text, steerRunId) =>
                      run(() => actions.send(environmentId, threadId, text, steerRunId))
                    }
                  />
                )}
                {!profile.enabled && (
                  <div className="space-y-3">
                    <p className="text-sm text-muted-foreground">
                      <T>
                        Captain instructions are off. Scheduled messages still reach the ordinary
                        thread.
                      </T>
                    </p>
                    {canEdit && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await actions.save(
                              environmentId,
                              { ...profile, enabled: true },
                              profile,
                            );
                          })
                        }
                      >
                        {gt`Enable role`}
                      </Button>
                    )}
                  </div>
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
            headingRef={crewHeading}
            canOperate={canOperate}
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
            <CaptainNote text={profile.mission} />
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
          {canEdit && !profile.memory ? (
            <div className="py-2">
              <Button variant="ghost" size="sm-multiline" onClick={() => setMemoryAddition("")}>
                <BrainIcon />
                <T>Add to memory</T>
              </Button>
            </div>
          ) : (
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
                    onClick={() => setMemoryAddition("")}
                  >
                    <PencilIcon />
                  </Button>
                )}
              </div>
              <CaptainNote
                text={profile.memory || gt`Add rules or context to carry into every turn.`}
              />
            </section>
          )}
          <CaptainSchedules
            environmentId={environmentId}
            profile={profile}
            canOperate={canOperate && !!captain}
            readDraft={readDraft}
          />
        </aside>
      </div>
      {swarmDraft !== null && captain && (
        <CaptainSwarm
          initialTask={swarmDraft}
          draft={readDraft()}
          environmentId={environmentId}
          profile={profile}
          thread={captain}
          projection={projection ?? null}
          canOperate={canOperate}
          onClose={() => setSwarmDraft(null)}
        />
      )}
      {memoryAddition !== null && (
        <CaptainMemory
          profile={profile}
          addition={memoryAddition}
          busy={busy}
          canEdit={canEdit}
          onClose={() => setMemoryAddition(null)}
          onSave={async (memory) => {
            if (!canEdit) return;
            if (await run(() => actions.save(environmentId, { ...profile, memory }, profile))) {
              setMemoryAddition(null);
              toastManager.add({ type: "success", title: gt`Memory updated` });
            }
          }}
        />
      )}
    </CaptainReportContext>
  );
}
