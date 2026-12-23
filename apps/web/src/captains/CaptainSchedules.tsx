import { swarmBrief } from "./CaptainSwarm";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "../components/ui/menu";
import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  CAPTAIN_SWARM_SCHEDULE_PREFIX,
  type CaptainSwarmRecipe,
  reportedScheduledRunStatus,
  ScheduledTaskId,
  type CaptainProfile,
  type EnvironmentId,
  type ScheduledTask,
} from "@t3tools/contracts";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { msg, T, useGT, useLocale, useMessages, Var } from "gt-react";
import {
  ArrowUpRightIcon,
  CalendarClockIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
} from "lucide-react";
import { useId, useRef, useState } from "react";

import {
  scheduleLabel,
  weekdayShortLabel,
} from "../components/settings/scheduledTasksSettings.logic";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Checkbox } from "../components/ui/checkbox";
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
import { Label } from "../components/ui/label";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { Textarea } from "../components/ui/textarea";
import { useClientSettings } from "../hooks/useSettings";
import { randomUUID } from "../lib/utils";
import { useEnvironment } from "../state/environments";
import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";
import { textDirection } from "../textDirection";
import { formatDateTimeTimestamp } from "../timestampFormat";
import { CaptainEditorConfirmation } from "./CaptainEditorConfirmation";
import {
  useCaptainScheduleActions,
  type CaptainCheckInSchedule,
  type CaptainScheduleChanges,
} from "./useCaptainActions";

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];
const CHECK_IN_DAYS = [1, 2, 3, 4, 5];
const RUN_STATUS = {
  queued: { label: msg({ context: "scheduled task run status" })`Queued`, variant: "warning" },
  running: { label: msg({ context: "scheduled task run status" })`Running`, variant: "info" },
  succeeded: {
    label: msg({ context: "scheduled task run status" })`Succeeded`,
    variant: "success",
  },
  failed: { label: msg({ context: "scheduled task run status" })`Failed`, variant: "error" },
} as const;

interface ScheduleEditorTarget {
  readonly recipe?: CaptainSwarmRecipe;
  readonly id: ScheduledTaskId;
  readonly task?: ScheduledTask;
  readonly draft?: string | null;
  readonly schedule?: CaptainCheckInSchedule;
}

export function CaptainSchedules({
  environmentId,
  profile,
  canOperate,
  readDraft,
}: {
  readonly environmentId: EnvironmentId;
  readonly profile: CaptainProfile;
  readonly canOperate: boolean;
  readonly readDraft: () => string | null;
}) {
  const gt = useGT();
  const messages = useMessages();
  const headingId = useId();
  const environment = useEnvironment(environmentId);
  const query = useEnvironmentQuery(
    serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
  );
  const canUpsert = useAtomValue(
    serverEnvironment.upsertScheduledTask.permissionAtom(environmentId),
  );
  const canToggle = useAtomValue(
    serverEnvironment.setScheduledTaskEnabled.permissionAtom(environmentId),
  );
  const actions = useCaptainScheduleActions();
  const [editor, setEditor] = useState<ScheduleEditorTarget | null>(null);
  const togglePending = useRef(false);
  const [pendingTask, setPendingTask] = useState<ScheduledTaskId | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const tasks = (query.data?.tasks ?? []).filter((task) => task.threadId === profile.threadId);
  const connected = environment?.connection.phase === "connected";
  const canWrite = connected && query.isSuccess && canOperate && canUpsert && profile.enabled;

  async function toggle(task: ScheduledTask) {
    if (togglePending.current || !connected || !query.isSuccess || !canOperate || !canToggle)
      return;
    if (!task.enabled && (!profile.enabled || task.blockedByPolicy !== undefined)) return;
    togglePending.current = true;
    setPendingTask(task.id);
    setMutationError(null);
    try {
      await actions.setEnabled(environmentId, profile.threadId, task.id, !task.enabled);
    } catch (error) {
      setMutationError(thrownErrorMessage(error, messages) ?? gt`Could not update the schedule.`);
    }
    setPendingTask(null);
    togglePending.current = false;
  }

  const showAddOnly = canWrite && tasks.length === 0;
  function addSchedule() {
    setEditor({
      id: ScheduledTaskId.make(`scheduled-task:${randomUUID()}`),
      draft: readDraft(),
    });
  }

  return (
    <section
      aria-labelledby={headingId}
      className={showAddOnly ? "py-2" : "min-w-0 space-y-3 py-4"}
    >
      {showAddOnly ? (
        <Button id={headingId} variant="ghost" size="sm-multiline" onClick={addSchedule}>
          <CalendarClockIcon />
          {gt`Add schedule`}
        </Button>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <div className="flex min-w-0 items-center gap-2">
            <CalendarClockIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <h3 id={headingId} className="font-semibold wrap-anywhere">
              <T>Schedules</T>
            </h3>
          </div>
          {canOperate && canUpsert && profile.enabled && (
            <Button
              variant="outline"
              size="xs"
              disabled={!canWrite || pendingTask !== null}
              aria-label={gt`Add schedule`}
              onClick={addSchedule}
            >
              <PlusIcon />
              <T context="verb, add a schedule">Add</T>
            </Button>
          )}
        </div>
      )}
      {canWrite && !!profile.swarmRecipes?.length && (
        <div className="mt-1">
          <Menu>
            <MenuTrigger
              render={
                <Button size="sm-multiline" variant="ghost" disabled={!profile.swarmPolicy} />
              }
            >
              <CalendarClockIcon />
              <T>Schedule swarm</T>
            </MenuTrigger>
            <MenuPopup>
              {profile.swarmRecipes.map((recipe) => (
                <MenuItem
                  key={recipe.name}
                  onClick={() =>
                    setEditor({
                      id: ScheduledTaskId.make(CAPTAIN_SWARM_SCHEDULE_PREFIX + randomUUID()),
                      recipe,
                    })
                  }
                >
                  {recipe.name}
                </MenuItem>
              ))}
            </MenuPopup>
          </Menu>
          {!profile.swarmPolicy && (
            <p className="px-2 text-xs text-muted-foreground">
              <T>Save swarm limits to enable recurring work.</T>
            </p>
          )}
        </div>
      )}
      {!profile.enabled &&
        tasks.some(
          (task) => task.enabled && !task.id.startsWith(CAPTAIN_SWARM_SCHEDULE_PREFIX),
        ) && (
          <p className="text-xs text-warning-foreground">
            <T>Active schedules still send messages while the Captain role is off.</T>
          </p>
        )}
      {!connected ? (
        <p role="status" className="text-sm text-muted-foreground">
          <T>Reconnect to manage schedules.</T>
        </p>
      ) : query.error !== null ? (
        <p role="status" className="text-sm text-destructive wrap-anywhere">
          <T>
            Could not load schedules. <Var>{query.error}</Var>
          </T>
        </p>
      ) : query.data === null ? (
        <p role="status" className="text-sm text-muted-foreground">
          <T>Loading schedules…</T>
        </p>
      ) : tasks.length === 0 && !showAddOnly ? (
        <p className="text-sm text-muted-foreground">
          <T>No schedules for this Captain.</T>
        </p>
      ) : null}
      {tasks.length > 0 && (
        <ul className="divide-y divide-border/70">
          {tasks.map((task) => (
            <CaptainScheduleRow
              key={task.id}
              environmentId={environmentId}
              task={task}
              timeZone={query.data?.timeZone}
              busy={pendingTask === task.id}
              onEdit={
                canWrite && pendingTask === null && task.schedule.type === "fixed_time"
                  ? (schedule) => setEditor({ id: task.id, task, schedule })
                  : undefined
              }
              onToggle={
                canOperate &&
                canToggle &&
                (task.enabled || (profile.enabled && !task.blockedByPolicy))
                  ? () => void toggle(task)
                  : undefined
              }
              toggleDisabled={!connected || !query.isSuccess || pendingTask !== null}
            />
          ))}
        </ul>
      )}
      {mutationError !== null && (
        <p role="alert" className="text-sm text-destructive wrap-anywhere">
          {mutationError}
        </p>
      )}
      {editor && (
        <CaptainScheduleEditor
          key={editor.id}
          target={editor}
          timeZone={query.data?.timeZone}
          unavailable={
            !profile.enabled
              ? gt`Enable the Captain role before saving a schedule.`
              : !connected
                ? gt`Reconnect to save this schedule.`
                : !canOperate || !canUpsert
                  ? gt`This connection cannot save schedules.`
                  : !query.isSuccess
                    ? gt`Wait for schedules to load before saving.`
                    : editor.task &&
                        !tasks.some(
                          (task) => task.id === editor.id && task.schedule.type === "fixed_time",
                        )
                      ? gt`This check-in changed. Reopen it from the schedule list.`
                      : undefined
          }
          onClose={() => setEditor(null)}
          onSave={(changes) =>
            actions.save(
              environmentId,
              profile.threadId,
              editor.id,
              changes,
              editor.task !== undefined,
            )
          }
        />
      )}
    </section>
  );
}

function CaptainScheduleTime({
  value,
  timestampFormat,
}: {
  readonly value: string;
  readonly timestampFormat: TimestampFormat;
}) {
  return <time dateTime={value}>{formatDateTimeTimestamp(value, timestampFormat)}</time>;
}

function CaptainScheduleRow({
  environmentId,
  task,
  timeZone,
  busy,
  onEdit,
  onToggle,
  toggleDisabled,
}: {
  readonly environmentId: EnvironmentId;
  readonly task: ScheduledTask;
  readonly timeZone: string | undefined;
  readonly busy: boolean;
  readonly onEdit: ((schedule: CaptainCheckInSchedule) => void) | undefined;
  readonly onToggle: (() => void) | undefined;
  readonly toggleDisabled: boolean;
}) {
  const gt = useGT();
  const messages = useMessages();
  const locale = useLocale();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const status = reportedScheduledRunStatus(task);
  const run = status === "never" ? undefined : RUN_STATUS[status];
  const { title, schedule } = task;
  const cadence = scheduleLabel(
    schedule,
    timestampFormat,
    timeZone,
    task.nextRunAt,
    messages,
    locale,
  );
  return (
    <li aria-busy={busy} className="space-y-2 py-4 first:pt-0 last:pb-0">
      <div className="space-y-0.5">
        <Link
          to="/settings/scheduled-tasks"
          search={{ environmentId, taskId: task.id }}
          aria-label={gt`Task settings for ${{ title }}`}
          className="group inline-flex max-w-full items-baseline gap-1.5 rounded-sm text-sm leading-snug font-medium hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span className="line-clamp-2 wrap-anywhere" dir={textDirection(title)}>
            {title}
          </span>
          <ArrowUpRightIcon className="size-3.5 shrink-0 self-center text-muted-foreground group-hover:text-foreground" />
        </Link>
        <p
          className="line-clamp-2 text-xs leading-relaxed text-muted-foreground wrap-anywhere"
          dir={textDirection(task.prompt)}
        >
          {task.prompt}
        </p>
      </div>
      <div className="space-y-0.5 text-xs leading-relaxed text-muted-foreground wrap-anywhere">
        <p>
          {schedule.type === "fixed_time" && timeZone === undefined
            ? gt`${{ cadence }} (server time)`
            : cadence}
        </p>
        <p>
          {task.blockedByPolicy ??
            (!task.enabled ? (
              gt`Paused`
            ) : task.nextRunAt !== null ? (
              <T>
                Next run in your time zone{" "}
                <CaptainScheduleTime value={task.nextRunAt} timestampFormat={timestampFormat} />
              </T>
            ) : schedule.type === "webhook" ? (
              gt`Listening for webhooks`
            ) : (
              gt`No next run`
            ))}
        </p>
        {(task.lastRunAt !== null || run) && (
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span>
              {task.lastRunAt === null ? (
                <T>Last run</T>
              ) : (
                <T>
                  Last run{" "}
                  <CaptainScheduleTime value={task.lastRunAt} timestampFormat={timestampFormat} />
                </T>
              )}
            </span>
            {run && <Badge variant={run.variant}>{messages(run.label)}</Badge>}
          </div>
        )}
        {task.lastRunError && (
          <details className="text-destructive">
            <summary className="w-fit cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-ring">
              <T>Run error</T>
            </summary>
            <p className="mt-1 whitespace-pre-wrap">{task.lastRunError}</p>
          </details>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {onToggle && (
          <Button
            variant="outline"
            size="xs-multiline"
            aria-label={
              busy ? gt`Updating…` : task.enabled ? gt`Pause ${{ title }}` : gt`Resume ${{ title }}`
            }
            disabled={toggleDisabled}
            onClick={onToggle}
          >
            {task.enabled ? <PauseIcon /> : <PlayIcon />}
            {busy ? <T>Updating…</T> : task.enabled ? <T>Pause</T> : <T>Resume</T>}
          </Button>
        )}
        {onEdit && schedule.type === "fixed_time" && (
          <SharedTooltipTrigger
            label={<T>Edit check-in</T>}
            render={
              <Button
                variant="ghost-muted"
                size="icon-sm"
                aria-label={gt`Edit ${{ title }}`}
                onClick={() => onEdit(schedule)}
              />
            }
          >
            <PencilIcon />
          </SharedTooltipTrigger>
        )}
      </div>
    </li>
  );
}

function CaptainScheduleEditor({
  target,
  timeZone,
  unavailable,
  onSave,
  onClose,
}: {
  readonly target: ScheduleEditorTarget;
  readonly timeZone: string | undefined;
  readonly unavailable: string | undefined;
  readonly onSave: (changes: CaptainScheduleChanges) => Promise<void>;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const locale = useLocale();
  const formId = useId();
  const titleId = useId();
  const promptId = useId();
  const promptField = useRef<HTMLTextAreaElement>(null);
  const timeId = useId();
  const zoneId = useId();
  const swarm = target.id.startsWith(CAPTAIN_SWARM_SCHEDULE_PREFIX);
  const initialTitle = target.task?.title ?? target.recipe?.name ?? gt`Crew check-in`;
  const [title, setTitle] = useState(initialTitle);
  const initialPrompt =
    target.task?.prompt ??
    (target.recipe ? swarmBrief(target.recipe) : undefined) ??
    gt`Check the crew's progress and summarize what changed, what needs my attention and what comes next.`;
  const [prompt, setPrompt] = useState(initialPrompt);
  const draft = target.draft;
  const initialTime = target.schedule?.timeOfDay.padStart(5, "0") ?? "09:00";
  const initialDays = target.schedule
    ? target.schedule.weekdays?.length
      ? target.schedule.weekdays
      : WEEKDAYS
    : CHECK_IN_DAYS;
  const [time, setTime] = useState(initialTime);
  const [days, setDays] = useState(() => new Set(initialDays));
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const timeChanged =
    time !== initialTime || WEEKDAYS.some((day) => days.has(day) !== initialDays.includes(day));
  const dirty = title !== initialTitle || prompt !== initialPrompt || timeChanged;
  const canSave =
    (!target.task || dirty) &&
    unavailable === undefined &&
    !!title.trim() &&
    !!prompt.trim() &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(time) &&
    days.size > 0;

  async function save() {
    if (!canSave || submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setError(null);
    try {
      await onSave({
        ...(title !== target.task?.title ? { title } : {}),
        ...(prompt !== target.task?.prompt ? { prompt } : {}),
        ...(!target.schedule || timeChanged
          ? {
              schedule: {
                type: "fixed_time",
                timeOfDay: time,
                ...(days.size < 7 ? { weekdays: WEEKDAYS.filter((day) => days.has(day)) } : {}),
              },
            }
          : {}),
      });
      onClose();
      return;
    } catch (failure) {
      setError(thrownErrorMessage(failure, messages) ?? gt`Could not save the check-in.`);
    }
    submitting.current = false;
    setSaving(false);
  }

  const [confirmDiscard, setConfirmDiscard] = useState(false);
  function requestClose() {
    if (submitting.current || confirmDiscard) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }

  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open, details) => {
        if (!open) {
          details.cancel();
          requestClose();
        }
      }}
    >
      <DialogPopup showCloseButton={!saving}>
        <DialogHeader>
          <DialogTitle>
            {swarm ? gt`Schedule swarm` : target.task ? gt`Edit check-in` : gt`Schedule a check-in`}
          </DialogTitle>
          <DialogDescription>
            {swarm ? (
              <T>
                Each run sends this copy to the Captain. Busy teams skip the run. Changes to the
                saved setup won’t affect this schedule.
              </T>
            ) : (
              <T>Send a recurring message to this Captain’s thread.</T>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <form
            id={formId}
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <fieldset disabled={saving} className="min-w-0 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor={titleId}>
                  <T>Name</T>
                </Label>
                <Input
                  id={titleId}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor={promptId}>
                    <T>Scheduled message</T>
                  </Label>
                  {draft && draft !== prompt && (prompt === initialPrompt || !prompt.trim()) && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        setPrompt(draft);
                        promptField.current?.focus();
                      }}
                    >
                      <T>Use draft</T>
                    </Button>
                  )}
                </div>
                <Textarea
                  ref={promptField}
                  id={promptId}
                  rows={3}
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={timeId}>
                  <T>Time</T>
                </Label>
                <Input
                  id={timeId}
                  aria-describedby={zoneId}
                  nativeInput
                  type="time"
                  value={time}
                  onChange={(event) => setTime(event.target.value)}
                  required
                />
                <p id={zoneId} className="text-xs text-muted-foreground wrap-anywhere">
                  {timeZone ? (
                    <T>
                      Server time zone <Var>{timeZone}</Var>
                    </T>
                  ) : (
                    <T>Uses the server’s time zone.</T>
                  )}
                </p>
              </div>
              <fieldset className="min-w-0">
                <legend className="text-sm font-medium">
                  <T>Repeat on</T>
                </legend>
                <div className="mt-1 grid grid-cols-3 gap-x-2 sm:grid-cols-4">
                  {WEEKDAYS.map((day) => (
                    <Label
                      key={day}
                      className="min-h-11 min-w-0 cursor-pointer wrap-anywhere sm:min-h-9"
                    >
                      <Checkbox
                        checked={days.has(day)}
                        disabled={saving}
                        onCheckedChange={(checked) => {
                          setDays((current) => {
                            const next = new Set(current);
                            if (checked) next.add(day);
                            else next.delete(day);
                            return next;
                          });
                        }}
                      />
                      {weekdayShortLabel(day, locale)}
                    </Label>
                  ))}
                </div>
                {days.size === 0 && (
                  <p role="status" className="text-xs text-destructive">
                    <T>Select at least one day.</T>
                  </p>
                )}
              </fieldset>
              {unavailable && (
                <p role="status" className="text-sm text-muted-foreground">
                  {unavailable}
                </p>
              )}
              {error && (
                <p role="alert" className="text-sm text-destructive wrap-anywhere">
                  {error}
                </p>
              )}
            </fieldset>
          </form>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={requestClose}>
            <T>Cancel</T>
          </Button>
          <Button form={formId} type="submit" disabled={!canSave || saving}>
            {saving ? (
              <T>Saving…</T>
            ) : target.task ? (
              <T>Save changes</T>
            ) : (
              <T context="verb, create a schedule">Schedule</T>
            )}
          </Button>
        </DialogFooter>
        <CaptainEditorConfirmation
          open={confirmDiscard}
          onDismiss={() => setConfirmDiscard(false)}
          onConfirm={onClose}
        />
      </DialogPopup>
    </Dialog>
  );
}
