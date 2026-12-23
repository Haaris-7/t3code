import { subagentCardPreview } from "@t3tools/client-runtime/state/subagent-display";
import { turnItemDetailRevision } from "@t3tools/client-runtime/work-log/item-detail";
import type {
  EnvironmentId,
  ThreadId,
  RunId,
  OrchestrationV2Subagent,
  OrchestrationV2ThreadProjection,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts";
import { truncate } from "@t3tools/shared/String";
import { Link } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { T, useGT, useMessages } from "gt-react";
import { ArrowUpRightIcon, BookOpenTextIcon, ChevronDownIcon, SquareIcon } from "lucide-react";
import { type Ref, use, useId, useState } from "react";
import ChatMarkdown from "../components/ChatMarkdown";
import { RelativeTime } from "../components/RelativeTime";
import { threadRelationshipStatusLabel } from "../components/chat/ThreadRelationshipIcon";
import { Button } from "../components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../components/ui/collapsible";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
import { requestConfirmDialog } from "../confirmDialog";
import { toastManager } from "../components/ui/toast";
import { useCaptainActions } from "./useCaptainActions";
import { CaptainReportActions, CaptainReportContext } from "./CaptainReportActions";
import { useClientSettings } from "../hooks/useSettings";
import { cn } from "../lib/utils";
import { linkedThreadRouteParams, linkedThreadSurface } from "../linkedThreadSurface";
import { useQuietThreadProjection } from "../state/entities";
import { useEnvironment } from "../state/environments";
import { useLinkedThreadView } from "../state/linkedThreadView";
import { useTurnItemDetail } from "../state/queries";
import { useEnvironmentThread } from "../state/threads";
import { textDirection } from "../textDirection";
import { formatDateTimeTimestamp } from "../timestampFormat";
import {
  buildCrewRows,
  crewFilters,
  crewReportText,
  type CrewFilter,
  type CrewRow,
} from "./captainCrewRows";

const PAGE_SIZE = 12;

function CrewThreadLink({ row, title }: { row: CrewRow; title: string }) {
  const gt = useGT();
  const target = row.workerRef ?? row.parentRef;
  if (!target) return null;
  const label = row.workerRef ? gt`Open thread` : gt`Open parent thread`;
  const link = (
    <Button
      variant="ghost-muted"
      size="sm-touch"
      aria-label={
        row.workerRef ? gt`Open thread for ${{ title }}` : gt`Open parent thread for ${{ title }}`
      }
      render={
        row.remote && row.parentRef ? (
          <Link
            to="/linked/$viaEnvironmentId/$linkedEnvironmentId/$linkedThreadId"
            params={linkedThreadRouteParams({
              ...target,
              viaEnvironmentId: row.parentRef.environmentId,
            })}
            preload={false}
          />
        ) : (
          <Link to="/$environmentId/$threadId" params={target} preload={false} />
        )
      }
    >
      <span className="@md/crew:hidden">
        <T>Open</T>
      </span>
      <span className="hidden @md/crew:inline">{label}</span>
      <ArrowUpRightIcon aria-hidden />
    </Button>
  );
  return (
    <Tooltip>
      <TooltipTrigger render={link} />
      <TooltipPopup>{label}</TooltipPopup>
    </Tooltip>
  );
}

function CrewReportBody({ row, text, label }: { row: CrewRow; text: string; label: string }) {
  const gt = useGT();
  return (
    <div className="min-w-0">
      <div className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-x-2">
        <h4 className="text-xs font-semibold">{label}</h4>
        <div className="flex items-center gap-0.5">
          <CaptainReportActions allowHandOff workerTitle={row.title || gt`Worker`} text={text} />
        </div>
      </div>
      <ChatMarkdown
        className="min-w-0 text-sm wrap-anywhere"
        text={text}
        cwd={row.shell?.worktreePath ?? undefined}
        threadRef={row.workerRef ?? row.parentRef ?? undefined}
        headingLevelOffset={4}
        parseRawHtml={false}
      />
    </div>
  );
}

function CrewReportMessage({
  row,
  projection,
  pending,
  unavailable,
}: {
  row: CrewRow;
  projection: OrchestrationV2ThreadProjection | null;
  pending: boolean;
  unavailable: boolean;
}) {
  const gt = useGT();
  const runId = row.remote?.runId ?? row.shell?.latestRunId;
  const reply = projection?.messages.findLast(
    (message) =>
      message.role === "assistant" &&
      (runId == null || message.runId === runId) &&
      message.text.trim(),
  );
  if (reply) return <CrewReportBody row={row} text={reply.text} label={gt`Latest reply`} />;
  return (
    <p className="text-sm text-muted-foreground" role="status">
      {pending
        ? gt`Loading report…`
        : unavailable
          ? gt`The report is unavailable. Try opening the thread.`
          : gt`No report yet.`}
    </p>
  );
}

function CrewDirectReport({ row }: { row: CrewRow }) {
  const thread = useEnvironmentThread(
    row.workerRef?.environmentId ?? null,
    row.workerRef?.threadId ?? null,
  );
  const projection = Option.getOrNull(thread.data);
  const unavailable = thread.status === "deleted" || Option.isSome(thread.error);
  return (
    <CrewReportMessage
      row={row}
      projection={projection}
      pending={!unavailable && projection === null}
      unavailable={unavailable}
    />
  );
}

function CrewRemoteReport({
  row,
  remote,
  via,
}: {
  row: CrewRow;
  remote: NonNullable<CrewRow["remote"]>;
  via: EnvironmentId;
}) {
  const connected = useEnvironment(remote.environmentId)?.connection.phase === "connected";
  const surface = linkedThreadSurface({ ...remote, viaEnvironmentId: via, title: row.title });
  const { view, error } = useLinkedThreadView(null, surface, !connected);
  if (connected) return <CrewDirectReport row={row} />;
  const projection = view?.thread.projection ?? null;
  return (
    <CrewReportMessage
      row={row}
      projection={projection}
      pending={error == null && projection === null}
      unavailable={error != null}
    />
  );
}

function CrewReport({ row }: { row: CrewRow }) {
  const gt = useGT();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const timestamp = row.timestamp ? DateTime.formatIso(row.timestamp) : null;
  const actions = use(CaptainReportContext);
  const reuse =
    row.agent?.origin === "app_owned" &&
    row.agent.createdBy === "user" &&
    !row.remote &&
    (row.group === "finished" || row.status === "failed")
      ? actions?.reuseAssignment
      : null;
  const needsResult = row.agent?.resultOmitted === true;
  const needsPrompt = reuse && row.agent?.promptOmitted;
  const parent = useQuietThreadProjection(needsResult || needsPrompt ? row.parentRef : null);
  const item = parent?.projection.turnItems.findLast(
    (item) => item.type === "subagent" && item.subagentId === row.agent?.id,
  );
  const result = useTurnItemDetail(
    item?.type === "subagent" && row.parentRef
      ? {
          ...row.parentRef,
          itemId: item.id,
          revision: turnItemDetailRevision(item),
        }
      : null,
  );
  const restoredItem = result.data?.item;
  const prompt = row.agent?.promptOmitted
    ? restoredItem?.type === "subagent" && !restoredItem.promptOmitted
      ? restoredItem.prompt
      : null
    : row.agent?.prompt;
  const completeResult =
    restoredItem?.type === "subagent" ? crewReportText(restoredItem.result) : null;
  const reported = completeResult ?? row.result;
  const showProgress = Boolean(row.progress && (row.group === "active" || !reported));
  const report = showProgress ? row.progress : reported;
  const loading = needsResult && result.isPending && completeResult === null;
  const partial = needsResult && !showProgress && completeResult === null && reported !== null;
  return (
    <div className="mx-1 mb-3 min-w-0 space-y-3 border-s-2 border-border ps-3 pe-2 @md/crew:ps-4">
      {(row.remote || row.model || row.shell?.branch || timestamp) && (
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs leading-relaxed text-muted-foreground">
          {row.remote && (
            <div className="flex min-w-0 flex-wrap gap-x-1.5">
              <dt className="font-medium text-foreground">
                <T>Environment</T>
              </dt>
              <dd className="min-w-0 wrap-anywhere">{row.remote.label}</dd>
            </div>
          )}
          {row.model && (
            <div className="flex min-w-0 flex-wrap gap-x-1.5">
              <dt className="font-medium text-foreground">
                <T>Model</T>
              </dt>
              <dd className="min-w-0 wrap-anywhere">{row.model}</dd>
            </div>
          )}
          {row.shell?.branch && (
            <div className="flex min-w-0 flex-wrap gap-x-1.5">
              <dt className="font-medium text-foreground">
                <T>Branch</T>
              </dt>
              <dd className="min-w-0 font-mono wrap-anywhere">{row.shell.branch}</dd>
            </div>
          )}
          {timestamp && (
            <div className="flex min-w-0 flex-wrap gap-x-1.5">
              <dt className="font-medium text-foreground">
                <T>Updated</T>
              </dt>
              <dd>
                <time dateTime={timestamp}>
                  {formatDateTimeTimestamp(timestamp, timestampFormat)}
                </time>
              </dd>
            </div>
          )}
        </dl>
      )}
      {reuse && prompt?.trim() && (
        <Button size="compact" variant="outline" onClick={() => reuse(prompt.trim())}>
          <T>Reuse assignment</T>
        </Button>
      )}
      {row.status === "failed" && (row.error ? !report?.startsWith(row.error) : !report) && (
        <p className="text-sm wrap-anywhere text-destructive-foreground">
          {row.error ?? gt`The worker run failed.`}
        </p>
      )}
      {loading ? (
        <p className="text-sm text-muted-foreground" role="status">
          <T>Loading full report…</T>
        </p>
      ) : partial ? (
        <>
          <p className="text-sm text-muted-foreground">
            <T>The full report is unavailable. This is the preview.</T>
          </p>
          <ChatMarkdown
            text={reported}
            cwd={undefined}
            parseRawHtml={false}
            headingLevelOffset={4}
          />
          {result.error && (
            <Button variant="ghost-muted" size="sm-touch" onClick={result.refresh}>
              <T>Retry</T>
            </Button>
          )}
        </>
      ) : report ? (
        <CrewReportBody
          row={row}
          text={report}
          label={showProgress ? gt`Progress update` : gt`Report`}
        />
      ) : row.remote && row.parentRef ? (
        <CrewRemoteReport row={row} remote={row.remote} via={row.parentRef.environmentId} />
      ) : row.workerRef ? (
        <CrewDirectReport row={row} />
      ) : (
        <p className="text-sm text-muted-foreground">
          <T>No report yet.</T>
        </p>
      )}
    </div>
  );
}

interface WorkerTurn {
  title: string;
  threadId: ThreadId;
  runId: RunId;
}

function workerTurn(row: CrewRow, nested: boolean): WorkerTurn | null {
  if (
    !row.shell?.activeRunId ||
    row.shell.latestRunStopRequested ||
    row.remote ||
    (!(
      nested &&
      row.shell.forkedFrom?.type === "node" &&
      row.shell.lineage.relationshipToParent === "subagent" &&
      !row.agent
    ) &&
      (row.agent?.origin !== "app_owned" ||
        row.agent.childThreadId !== row.shell.id ||
        row.shell.lineage.parentThreadId !== row.agent.threadId ||
        (row.agent.status !== "running" && row.agent.status !== "waiting")))
  )
    return null;
  return { title: row.shell.title, threadId: row.shell.id, runId: row.shell.activeRunId };
}

function workerStatusLabel(
  row: CrewRow,
  gt: ReturnType<typeof useGT>,
  m: ReturnType<typeof useMessages>,
) {
  return row.status === "needs_input"
    ? gt`Needs input`
    : row.status === "review_plan"
      ? gt`Review plan`
      : row.status === "stopping"
        ? gt`Stopping`
        : threadRelationshipStatusLabel(row.status, m);
}

function CrewDigest({ rows }: { rows: readonly CrewRow[] }) {
  const gt = useGT();
  const m = useMessages();
  const [digest, setDigest] = useState<string | null>(null);
  const title = gt`Crew digest`;
  function collect() {
    setDigest(
      rows
        .map((row) => {
          const heading = [
            row.title || gt`Worker`,
            workerStatusLabel(row, gt, m),
            row.remote?.label,
            row.shell?.branch,
          ]
            .filter(Boolean)
            .join(" · ");
          return heading + "\n" + (row.preview ? truncate(row.preview, 480) : gt`No report yet.`);
        })
        .join("\n\n"),
    );
  }
  return (
    <>
      <Button variant="ghost-muted" size="compact" onClick={collect} disabled={!rows.length}>
        <BookOpenTextIcon />
        {title}
      </Button>
      <Dialog
        open={digest !== null}
        onOpenChange={(open) => {
          if (!open) setDigest(null);
        }}
      >
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              <T>
                Report excerpts from the workers on this page, captured when you opened the digest.
              </T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <p className="text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere" dir="auto">
              {digest}
            </p>
          </DialogPanel>
          <DialogFooter>
            <div className="@container/crew flex w-full items-center justify-end gap-1">
              {digest && <CaptainReportActions allowHandOff workerTitle={title} text={digest} />}
            </div>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );
}

function CrewMember({
  manager,
  row,
  onStop,
  stopping,
  open,
  onOpenChange,
}: {
  row: CrewRow;
  manager: string | undefined;
  onStop: (() => void) | undefined;
  stopping: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const title = row.title || gt`Worker`;
  const titleId = useId();
  const statusId = useId();
  const timestamp = row.timestamp ? DateTime.formatIso(row.timestamp) : null;
  const status = workerStatusLabel(row, gt, m);
  const preview =
    subagentCardPreview({ status: "completed", result: row.preview?.slice(0, 1024) }) ??
    (row.status === "failed" ? gt`The worker run failed.` : gt`No report yet.`);
  return (
    <li className="min-w-0">
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <div className="flex min-w-0 items-center gap-1 py-1 @md/crew:gap-2">
          <CollapsibleTrigger
            aria-labelledby={titleId}
            aria-describedby={statusId}
            className="group flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-2 text-start transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring data-panel-open:bg-muted/45 @md/crew:gap-3"
          >
            <ChevronDownIcon
              aria-hidden
              className="size-3.5 shrink-0 -rotate-90 text-muted-foreground transition-transform group-data-panel-open:rotate-0 motion-reduce:transition-none rtl:rotate-90"
            />
            <span className="grid min-w-0 flex-1 items-baseline gap-y-0.5 @md/crew:grid-cols-[minmax(0,1fr)_auto] @md/crew:gap-x-3">
              <span
                id={titleId}
                className="line-clamp-2 text-sm font-semibold wrap-anywhere @md/crew:block @md/crew:truncate"
                dir={textDirection(title)}
              >
                {manager && (
                  <span className="me-1.5 text-xs font-normal text-muted-foreground">
                    {manager} →
                  </span>
                )}
                {title}
              </span>
              <span
                id={statusId}
                className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground @md/crew:col-start-2 @md/crew:row-span-2 @md/crew:justify-end"
              >
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 font-medium",
                    row.status === "failed"
                      ? "text-destructive-foreground"
                      : row.group === "attention"
                        ? "text-warning-foreground"
                        : "text-foreground",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      row.status === "failed"
                        ? "bg-destructive"
                        : row.group === "attention"
                          ? "bg-warning"
                          : row.group === "active"
                            ? "bg-info"
                            : row.status === "completed"
                              ? "bg-success"
                              : "bg-muted-foreground/45",
                    )}
                  />
                  {status}
                </span>
                {timestamp && (
                  <time className="tabular-nums" dateTime={timestamp}>
                    <RelativeTime timestamp={timestamp} />
                  </time>
                )}
              </span>
              <span
                className="min-w-0 truncate text-xs leading-relaxed text-muted-foreground @md/crew:col-start-1 @md/crew:row-start-2"
                dir={textDirection(preview)}
              >
                {row.remote?.label ? `${row.remote.label} · ${preview}` : preview}
              </span>
            </span>
          </CollapsibleTrigger>
          {onStop && (
            <Button
              size="icon-sm"
              variant="ghost-destructive"
              aria-label={gt`Stop turn`}
              aria-describedby={titleId}
              disabled={stopping}
              onClick={onStop}
            >
              <SquareIcon />
            </Button>
          )}
          <CrewThreadLink row={row} title={title} />
        </div>
        <CollapsiblePanel animate={false}>{open && <CrewReport row={row} />}</CollapsiblePanel>
      </Collapsible>
    </li>
  );
}

export function CaptainCrew({
  headingRef,
  environmentId,
  canOperate,
  crew,
  subagents,
}: {
  headingRef: Ref<HTMLHeadingElement>;
  environmentId: EnvironmentId;
  canOperate: boolean;
  crew: readonly OrchestrationV2ThreadShell[];
  subagents: readonly OrchestrationV2Subagent[];
}) {
  const gt = useGT();
  const headingId = useId();
  const [stopping, setStopping] = useState(false);
  const actions = useCaptainActions();
  const [filter, setFilter] = useState<CrewFilter>("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const rows = buildCrewRows(environmentId, crew, subagents);
  if (rows.length === 0) return null;
  const byId = new Map(crew.map((shell) => [shell.id, shell]));
  function managerOf(row: CrewRow) {
    const parentId = row.shell?.lineage.parentThreadId;
    return parentId ? byId.get(parentId) : undefined;
  }
  const turnFor = (row: CrewRow) => workerTurn(row, !!managerOf(row));
  const query = search.trim().toLocaleLowerCase();
  const found = query
    ? rows.filter((row) =>
        [
          row.title,
          row.remote?.label,
          row.shell?.branch,
          row.model,
          managerOf(row)?.title,
          row.agent?.prompt?.slice(0, 1024),
        ].some((field) => field?.toLocaleLowerCase().includes(query)),
      )
    : rows;
  const matches = filter === "all" ? found : found.filter((row) => row.group === filter);
  const lastPage = Math.max(0, Math.ceil(matches.length / PAGE_SIZE) - 1);
  const visiblePage = Math.min(page, lastPage);
  const start = visiblePage * PAGE_SIZE;
  const shown = matches.slice(start, start + PAGE_SIZE);
  const targets = canOperate ? matches.map(turnFor).filter((turn) => turn !== null) : [];
  async function stop(turns: WorkerTurn[]) {
    if (!canOperate || stopping || !turns.length) return;
    const message = gt`Stop these worker turns? Queued messages can still run.`;
    const names = turns.map((turn) => turn.title).join("\n");
    if (!(await requestConfirmDialog(message + "\n\n" + names, { variant: "destructive" }))) return;
    setStopping(true);
    const results = await Promise.allSettled(
      turns.map(({ threadId, runId }) => actions.stopWorker(environmentId, threadId, runId)),
    );
    const failures = results.flatMap((result, index) =>
      result.status === "rejected" ? [turns[index]?.title] : [],
    );
    if (failures.length)
      toastManager.add({
        type: "error",
        title: gt`Could not confirm the turn stopped. Check the thread for its current status.`,
        description: failures.join(", "),
      });
    setStopping(false);
  }
  const filters = {
    all: gt`All workers`,
    active: gt`Active`,
    attention: gt`Needs attention`,
    finished: gt`Finished`,
  };
  const buckets = crewFilters.map((key) => ({
    key,
    count: key === "all" ? found.length : found.filter((row) => row.group === key).length,
    color:
      key === "active" ? "bg-info" : key === "attention" ? "bg-warning" : "bg-muted-foreground/60",
  }));
  const latest = found.reduce<CrewRow["timestamp"]>(
    (current, row) =>
      row.timestamp && (!current || DateTime.isGreaterThan(row.timestamp, current))
        ? row.timestamp
        : current,
    undefined,
  );
  return (
    <section className="@container/crew min-w-0" aria-labelledby={headingId}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b pb-2">
        <h3
          ref={headingRef}
          tabIndex={-1}
          id={headingId}
          className="flex scroll-mt-6 items-baseline gap-2 rounded-md font-semibold tracking-tight focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <T>Crew</T>
          <span className="text-sm font-normal tabular-nums text-muted-foreground">
            {matches.length === rows.length
              ? rows.length.toLocaleString()
              : `${matches.length.toLocaleString()} / ${rows.length.toLocaleString()}`}
          </span>
        </h3>
        {rows.length > 1 && <CrewDigest rows={shown} />}
        {targets.length > 1 && (
          <Button
            size="compact"
            variant="ghost-destructive"
            disabled={stopping}
            onClick={() => void stop(targets)}
          >
            <SquareIcon />
            <T>Stop workers</T> ({targets.length})
          </Button>
        )}
        {(rows.length > 1 || search || filter !== "all") && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="w-36 min-w-0 max-w-full">
              <Input
                type="search"
                size="sm"
                value={search}
                aria-label={gt`Find a worker`}
                placeholder={gt`Find a worker`}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(0);
                }}
              />
            </div>
          </div>
        )}
      </div>
      {(rows.length > 1 || filter !== "all") && (
        <div className="space-y-2 border-b py-3">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span className="text-sm font-medium">
              <T>Team activity</T>
            </span>
            {latest && (
              <span className="text-xs text-muted-foreground">
                <T>Updated</T> <RelativeTime timestamp={DateTime.formatIso(latest)} />
              </span>
            )}
          </div>
          <div aria-hidden className="flex h-1.5 overflow-hidden rounded-full bg-muted">
            {buckets.map(
              ({ key, color, count }) =>
                key !== "all" &&
                count > 0 && (
                  <span
                    key={key}
                    className={color}
                    style={{ width: (100 * count) / found.length + "%" }}
                  />
                ),
            )}
          </div>
          <div
            role="group"
            aria-label={gt`Filter workers by status`}
            className="flex flex-wrap items-center gap-1"
          >
            {buckets.map(({ key, color, count }) => (
              <Button
                key={key}
                variant={key === filter ? "outline" : "ghost-muted"}
                size="compact"
                aria-pressed={filter === key}
                onClick={() => {
                  setFilter(key);
                  setPage(0);
                }}
              >
                {key !== "all" && (
                  <span className={cn("size-1.5 rounded-full", color)} aria-hidden />
                )}
                {filters[key]} <span className="tabular-nums">{count.toLocaleString()}</span>
              </Button>
            ))}
          </div>
        </div>
      )}
      {shown.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-x-2 py-3">
          <p className="text-sm text-muted-foreground" role="status">
            <T>No workers match your filters.</T>
          </p>
          <Button
            variant="ghost-muted"
            size="sm-touch"
            onClick={() => {
              setSearch("");
              setFilter("all");
              setPage(0);
            }}
          >
            <T>Clear filters</T>
          </Button>
        </div>
      ) : (
        <ul className="divide-y divide-border/70">
          {shown.map((row) => {
            const turn = canOperate ? turnFor(row) : null;
            return (
              <CrewMember
                manager={managerOf(row)?.title}
                onStop={turn ? () => void stop([turn]) : undefined}
                stopping={stopping}
                key={row.key}
                row={row}
                open={expandedKey === row.key}
                onOpenChange={(open) => setExpandedKey(open ? row.key : null)}
              />
            );
          })}
        </ul>
      )}
      {lastPage > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t pt-2">
          <span className="text-xs tabular-nums text-muted-foreground" role="status">
            {gt`${{ first: start + 1 }}–${{ last: start + shown.length }} of ${{ count: matches.length }}`}
          </span>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost-muted"
              size="sm-touch"
              disabled={visiblePage === 0}
              onClick={() => setPage(visiblePage - 1)}
            >
              <T>Previous</T>
            </Button>
            <Button
              variant="ghost-muted"
              size="sm-touch"
              disabled={visiblePage === lastPage}
              onClick={() => setPage(visiblePage + 1)}
            >
              <T>Next</T>
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
