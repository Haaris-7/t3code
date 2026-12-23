import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useThreadStatus } from "../state/entities";
import { useManagedPolicy } from "../state/managedPolicy";
import { captainSendBlockReason } from "./captainTurnControls";
import {
  CommandId,
  type CaptainProfile,
  type CaptainSwarmRecipe,
  type CaptainSwarmPolicy,
  type EnvironmentId,
  type OrchestrationV2ThreadShell,
  type OrchestrationV2ThreadProjection,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { CircleCheckIcon, NetworkIcon, SlidersHorizontalIcon, BookmarkIcon } from "lucide-react";
import { useId, useRef, useState } from "react";

import { getComposerPromptLengthValidationMessage } from "../components/chat/composerSubmission";
import { resolveRuntimeModeOption } from "../components/chat/runtimeModeConfig";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";
import { Switch } from "../components/ui/switch";
import { Input } from "../components/ui/input";
import { requestConfirmDialog } from "../confirmDialog";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../components/ui/menu";
import { toastManager } from "../components/ui/toast";
import { Label } from "../components/ui/label";
import { Textarea } from "../components/ui/textarea";
import { randomUUID } from "../lib/utils";
import { CaptainEditorConfirmation } from "./CaptainEditorConfirmation";
import { useCaptainActions } from "./useCaptainActions";

export function swarmBrief(recipe: Pick<CaptainSwarmRecipe, "assignments" | "context">) {
  return [
    "Coordinate this swarm using delegate_task. Assign the work directly or explicitly authorize managers to delegate parts of it. Stay within the team budget. Track blockers and verify reports.",
    ...recipe.assignments.map((task, index) => index + 1 + ". " + task),
    recipe.context,
  ]
    .filter(Boolean)
    .join("\n");
}

interface SwarmProps {
  canEdit: boolean;
  nestedActive: number;
  initialTask: string;
  draft: string | null;
  environmentId: EnvironmentId;
  profile: CaptainProfile;
  thread: OrchestrationV2ThreadShell;
  projection: OrchestrationV2ThreadProjection | null;
  canOperate: boolean;
  onClose: () => void;
}

interface Assignment {
  id: CommandId;
  task: string;
  error?: string;
}

export function CaptainSwarm({
  canEdit,
  nestedActive,
  initialTask,
  draft,
  environmentId,
  thread,
  profile,
  projection,
  canOperate,
  onClose,
}: SwarmProps) {
  const gt = useGT();
  const m = useMessages();
  const id = useId();
  const actions = useCaptainActions();
  const status = useThreadStatus(scopeThreadRef(environmentId, thread.id));
  const policy = useManagedPolicy(environmentId);
  const [firstLine = "", ...details] = initialTask.split(/\r?\n/);
  const initialContext = details.join("\n").trim();
  const [context, setContext] = useState(initialContext);
  const [input, setInput] = useState(firstLine);
  const [managed, setManaged] = useState(!initialTask);
  const [name, setName] = useState("");
  const [saved, setSaved] = useState<{ input: string; context: string } | null>(null);
  const recipes = profile.swarmRecipes ?? [];
  const dirty = saved
    ? input !== saved.input || context !== saved.context
    : input.trim() !== firstLine || context.trim() !== initialContext;
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [submitted, setSubmitted] = useState<Assignment[] | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const run = projection?.runs.find(
    (item) => item.id === (thread.activeRunId ?? thread.latestRunId),
  );
  const running =
    projection?.subagents.filter(
      (agent) =>
        agent.origin === "app_owned" &&
        (agent.status === "pending" || agent.status === "running" || agent.status === "waiting"),
    ).length ?? 0;
  const available = Math.max(0, profile.maxWorkers - running - nestedActive);
  const tasks = input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const failed = submitted?.filter((item) => item.error !== undefined);
  const count = failed?.length ?? tasks.length;
  const blocked = captainSendBlockReason(thread, policy, m);
  const brief = context.trim();
  const withContext = (task: string) => (brief ? task + "\n\n" + brief : task);
  const invalid = tasks
    .slice(0, profile.maxWorkers)
    .map((task) => getComposerPromptLengthValidationMessage(withContext(task), m))
    .find(Boolean);
  const recipe = { name: name.trim(), assignments: tasks, context: brief };
  const coordinated = swarmBrief(recipe);
  const issue =
    blocked ??
    (!canOperate || !profile.enabled || status !== "live"
      ? gt`Reconnect to this environment to manage your Captains.`
      : managed
        ? (getComposerPromptLengthValidationMessage(coordinated, m) ??
          (available === 0 ? gt`Too many assignments for the available slots.` : null))
        : !run?.rootNodeId ||
            (run.status !== "completed" && run.status !== "running" && run.status !== "waiting") ||
            thread.latestRunStopRequested
          ? gt`Send a goal to the Captain first, then start a swarm.`
          : count > available
            ? gt`Too many assignments for the available slots.`
            : invalid);
  function requestClose() {
    if (sending.current || confirmDiscard) return;
    if (dirty && !submitted) setConfirmDiscard(true);
    else onClose();
  }
  async function writeRecipe(remove: boolean) {
    if (sending.current || !canEdit || !recipe.name) return;
    const rest = recipes.filter((r) => r.name !== recipe.name);
    if (
      remove &&
      !(await requestConfirmDialog(
        gt`Remove this saved swarm? Existing schedules keep their copy.`,
        { variant: "destructive" },
      ))
    )
      return;
    if (
      !remove &&
      rest.length !== recipes.length &&
      !(await requestConfirmDialog(gt`Replace this saved swarm?`))
    )
      return;
    sending.current = true;
    setBusy(true);
    try {
      await actions.save(
        environmentId,
        { ...profile, swarmRecipes: remove ? rest : [...rest, recipe] },
        profile,
      );
      if (remove) {
        setName("");
        setSaved(null);
      } else setSaved({ input, context });
      toastManager.add({ type: "success", title: remove ? gt`Removed` : gt`Saved` });
    } catch (error) {
      toastManager.add({
        type: "error",
        title: gt`Captain action failed`,
        description: error instanceof Error ? error.message : undefined,
      });
    }
    sending.current = false;
    setBusy(false);
  }
  async function launch() {
    if (managed && !sending.current && !issue && count) {
      sending.current = true;
      setBusy(true);
      try {
        await actions.send(environmentId, thread.id, coordinated);
        onClose();
      } catch (error) {
        toastManager.add({
          type: "error",
          title: gt`Captain action failed`,
          description: error instanceof Error ? error.message : undefined,
        });
        sending.current = false;
        setBusy(false);
      }
      return;
    }
    const root = run?.rootNodeId;
    if (sending.current || !run || !root || issue || !count) return;
    sending.current = true;
    setBusy(true);
    const batch =
      failed ??
      tasks.map((task) => ({ id: CommandId.make(randomUUID()), task: withContext(task) }));
    const results = await Promise.all(
      batch.map(async ({ id, task }): Promise<Assignment> => {
        try {
          await actions.assign(environmentId, profile, thread, run.id, root, id, task);
          return { id, task };
        } catch (error) {
          return {
            id,
            task,
            error:
              error instanceof Error && error.message ? error.message : gt`Captain action failed`,
          };
        }
      }),
    );
    sending.current = false;
    setBusy(false);
    if (results.every((item) => item.error === undefined)) onClose();
    else
      setSubmitted([...(submitted?.filter((item) => item.error === undefined) ?? []), ...results]);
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
      <DialogPopup showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>
            <T>Start a swarm</T>
          </DialogTitle>
          <DialogDescription>
            {managed ? (
              <T>
                The Captain assigns tasks, chooses models and can appoint managers. Each turn may
                incur costs.
              </T>
            ) : (
              <T>
                Each line starts a separate worker. Reports return to the Captain and can start
                another turn.
              </T>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-xl border bg-muted/35 p-3 text-sm">
              <NetworkIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className="font-medium wrap-anywhere">
                  {profile.name} · {thread.modelSelection.model}
                </p>
                <p className="text-xs text-muted-foreground">
                  {resolveRuntimeModeOption(thread.runtimeMode, m).label} ·{" "}
                  {profile.isolation === "worktree" ? gt`Separate worktrees` : gt`Shared checkout`}
                </p>
              </div>
            </div>
            {submitted ? (
              <ul className="divide-y" role="status">
                {submitted.map((item) => (
                  <li key={item.id} className="py-2 text-sm wrap-anywhere">
                    {!item.error && (
                      <CircleCheckIcon aria-hidden className="me-2 inline size-4 text-success" />
                    )}
                    {item.task.split("\n", 1)[0]}
                    {item.error && <p className="text-destructive-foreground">{item.error}</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={id + "-managed"}>
                    <T>Let the Captain lead</T>
                  </Label>
                  <Switch
                    id={id + "-managed"}
                    checked={managed}
                    disabled={busy}
                    onCheckedChange={setManaged}
                  />
                </div>
                <div className="grid gap-2">
                  <div className="flex min-h-7 flex-wrap items-center justify-between gap-1">
                    <Label htmlFor={id}>
                      <T>Assignments</T>
                    </Label>
                    <div className="flex flex-wrap items-center">
                      {recipes.length > 0 && (
                        <Menu>
                          <MenuTrigger
                            render={<Button size="compact" variant="ghost-muted" disabled={busy} />}
                          >
                            <BookmarkIcon />
                            <T>Saved swarms</T>
                          </MenuTrigger>
                          <MenuPopup align="end">
                            {recipes.map((r) => (
                              <MenuItem
                                key={r.name}
                                onClick={async () => {
                                  if (
                                    dirty &&
                                    !(await requestConfirmDialog(gt`Replace your draft?`))
                                  )
                                    return;
                                  const lines = r.assignments.join("\n");
                                  setInput(lines);
                                  setContext(r.context);
                                  setName(r.name);
                                  setSaved({ input: lines, context: r.context });
                                }}
                              >
                                {r.name}
                              </MenuItem>
                            ))}
                          </MenuPopup>
                        </Menu>
                      )}
                      {available >= 2 && (
                        <Button
                          size="compact"
                          variant="ghost-muted"
                          disabled={busy || !!input.trim()}
                          onClick={() => {
                            setInput(
                              [
                                gt`Review the changes for bugs and cite file locations.`,
                                gt`Check test coverage and run the relevant tests.`,
                                gt`Check usability and keyboard accessibility.`,
                              ]
                                .slice(0, available)
                                .join("\n"),
                            );
                          }}
                        >
                          <T>Split a review</T>
                        </Button>
                      )}
                    </div>
                  </div>
                  <Textarea
                    id={id}
                    rows={4}
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    placeholder={gt`One assignment per line`}
                    disabled={busy}
                    aria-describedby={id + "-capacity"}
                  />
                </div>
                <div className="grid gap-2">
                  <div className="flex min-h-7 flex-wrap items-center justify-between gap-1">
                    <Label htmlFor={id + "-context"}>
                      <T>Shared context (optional)</T>
                    </Label>
                    {draft && (
                      <Button
                        size="compact"
                        variant="ghost-muted"
                        disabled={busy || !!context.trim()}
                        onClick={() => setContext(draft)}
                      >
                        <T>Use draft</T>
                      </Button>
                    )}
                  </div>
                  <Textarea
                    id={id + "-context"}
                    rows={2}
                    value={context}
                    onChange={(event) => setContext(event.target.value)}
                    disabled={busy}
                    placeholder={gt`Included with every assignment`}
                  />
                </div>
                {canEdit && (
                  <details className="text-sm">
                    <summary className="cursor-pointer rounded-md py-1 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2">
                      <T>Save or update swarm</T>
                    </summary>
                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      <div className="min-w-32 flex-1">
                        <Input
                          aria-label={gt`Swarm name`}
                          placeholder={gt`Swarm name`}
                          value={name}
                          disabled={busy}
                          maxLength={60}
                          onChange={(event) => setName(event.target.value)}
                        />
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={
                          busy ||
                          !recipe.name ||
                          !count ||
                          count > 12 ||
                          (recipes.length >= 8 && !recipes.some((r) => r.name === recipe.name)) ||
                          brief.length > 8000 ||
                          tasks.some((task) => task.length > 4000)
                        }
                        onClick={() => void writeRecipe(false)}
                      >
                        <T>Save</T>
                      </Button>
                      {recipes.some((r) => r.name === recipe.name) && (
                        <Button
                          size="sm"
                          variant="ghost-destructive"
                          disabled={busy}
                          onClick={() => void writeRecipe(true)}
                        >
                          <T>Remove</T>
                        </Button>
                      )}
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      <T>
                        Up to 8 setups per Captain. Visible in environment settings. Keep secrets
                        out.
                      </T>
                    </p>
                  </details>
                )}
              </>
            )}
            <p id={id + "-capacity"} role="status" className="text-sm text-muted-foreground">
              {gt`Worker slots available: ${{ available }} of ${{ limit: profile.maxWorkers }}`}
            </p>
            {issue && (
              <p role="alert" className="text-sm text-destructive-foreground">
                {issue}
              </p>
            )}
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={requestClose}>
            {submitted ? gt`Close` : gt`Cancel`}
          </Button>
          <Button
            disabled={busy || !!issue || count === 0}
            aria-busy={busy}
            onClick={() => void launch()}
          >
            {submitted ? gt`Retry failed` : managed ? gt`Send to Captain` : gt`Launch swarm`}
            {!managed && count > 0 && <span className="tabular-nums">({count})</span>}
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

export function CaptainLimits({
  profile,
  environmentId,
}: Pick<SwarmProps, "profile" | "environmentId">) {
  const gt = useGT();
  const id = useId();
  const actions = useCaptainActions();
  const [editing, setEditing] = useState<CaptainProfile | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = editing?.swarmPolicy;
  const fields = [
    ["managerSlots", gt`Workers per manager`, 2, 12],
    ["dailyStarts", gt`Starts per day`, 20, 1000],
    ["dailyTokens", gt`Tokens per day`, 0, 1000000000],
    ["reserveMemoryMiB", gt`Keep free (MiB)`, 0, 1048576],
    ["reserveCores", gt`Reserved CPU cores`, 0, 1024],
  ] as const;
  async function save(data: FormData | null) {
    if (!editing || busy) return;
    const other = { ...editing };
    delete other.swarmPolicy;
    const next: CaptainSwarmPolicy | null = data
      ? {
          crossProvider: data.has("crossProvider"),
          managerSlots: Number(data.get("managerSlots")),
          dailyStarts: Number(data.get("dailyStarts")),
          dailyTokens: Number(data.get("dailyTokens")),
          reserveMemoryMiB: Number(data.get("reserveMemoryMiB")),
          reserveCores: Number(data.get("reserveCores")),
        }
      : null;
    setBusy(true);
    setError("");
    try {
      await actions.save(environmentId, next ? { ...other, swarmPolicy: next } : other, editing);
      setEditing(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : gt`Captain action failed`);
    }
    setBusy(false);
  }
  return (
    <div className="py-2">
      <Button
        size="sm-multiline"
        variant="ghost"
        onClick={() => {
          setEditing(profile);
          setError("");
        }}
      >
        <SlidersHorizontalIcon />
        <T>Swarm limits</T>
      </Button>
      {profile.swarmPolicy && (
        <p className="mt-1 px-2 text-xs leading-relaxed text-muted-foreground">
          {gt`Up to ${{ starts: profile.swarmPolicy.dailyStarts }} starts per day`} ·{" "}
          {profile.swarmPolicy.crossProvider ? gt`Other providers allowed` : gt`Same provider`}
        </p>
      )}
      <Dialog
        open={!!editing}
        disablePointerDismissal
        onOpenChange={(open) => {
          if (!open && !busy) setEditing(null);
        }}
      >
        <DialogPopup showCloseButton={!busy}>
          <DialogHeader>
            <DialogTitle>
              <T>Swarm limits</T>
            </DialogTitle>
            <DialogDescription>
              <T>
                Limits apply across the team. Managers and their workers share the Captain’s slots.
              </T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <form
              id={id}
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                void save(new FormData(event.currentTarget));
              }}
            >
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor={id + "-providers"}>
                  <T>Allow other providers</T>
                </Label>
                <Switch
                  id={id + "-providers"}
                  name="crossProvider"
                  defaultChecked={current?.crossProvider ?? false}
                  disabled={busy}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                {fields.map(([key, label, fallback, max]) => (
                  <div key={key} className="grid content-end gap-1.5">
                    <Label htmlFor={id + key}>{label}</Label>
                    <Input
                      id={id + key}
                      name={key}
                      type="number"
                      min={key === "dailyStarts" ? 1 : 0}
                      max={max}
                      required
                      defaultValue={String(current?.[key] ?? fallback)}
                      disabled={busy}
                    />
                  </div>
                ))}
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                <T>
                  Each scheduled kickoff and worker counts as a start. Budgets reset at midnight
                  UTC. A token limit blocks new starts if usage is incomplete. Running work can
                  exceed it.
                </T>
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                <T>
                  CPU reserves reduce available slots. Memory is checked before launch. Zero
                  disables a reserve or token limit. Set workers per manager to zero to prevent
                  nesting.
                </T>
              </p>
              {error && (
                <p role="alert" className="text-sm text-destructive-foreground">
                  {error}
                </p>
              )}
            </form>
          </DialogPanel>
          <DialogFooter>
            {current && (
              <Button
                variant="ghost-destructive"
                disabled={busy}
                onClick={async () => {
                  if (
                    await requestConfirmDialog(
                      gt`Reset limits? Scheduled swarms will stop launching.`,
                    )
                  )
                    void save(null);
                }}
              >
                <T>Reset</T>
              </Button>
            )}
            <Button variant="outline" disabled={busy} onClick={() => setEditing(null)}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" form={id} disabled={busy}>
              <T>Save limits</T>
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </div>
  );
}
