import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useThreadStatus } from "../state/entities";
import { useManagedPolicy } from "../state/managedPolicy";
import { captainSendBlockReason } from "./captainTurnControls";
import {
  CommandId,
  type CaptainProfile,
  type EnvironmentId,
  type OrchestrationV2ThreadShell,
  type OrchestrationV2ThreadProjection,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { CircleCheckIcon, NetworkIcon } from "lucide-react";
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
import { Label } from "../components/ui/label";
import { Textarea } from "../components/ui/textarea";
import { randomUUID } from "../lib/utils";
import { CaptainEditorConfirmation } from "./CaptainEditorConfirmation";
import { useCaptainActions } from "./useCaptainActions";

interface SwarmProps {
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
  const available = Math.max(0, profile.maxWorkers - running);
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
  const issue =
    blocked ??
    (!canOperate || !profile.enabled || status !== "live"
      ? gt`Reconnect to this environment to manage your Captains.`
      : !run?.rootNodeId ||
          (run.status !== "completed" && run.status !== "running" && run.status !== "waiting") ||
          thread.latestRunStopRequested
        ? gt`Send a goal to the Captain first, then start a swarm.`
        : count > available
          ? gt`Too many assignments for the available slots.`
          : invalid);
  function requestClose() {
    if (sending.current || confirmDiscard) return;
    if ((input.trim() !== firstLine || brief !== initialContext) && !submitted)
      setConfirmDiscard(true);
    else onClose();
  }
  async function launch() {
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
            <T>
              Each line starts a separate worker. Reports return to the Captain and can start
              another turn.
            </T>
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
                <div className="grid gap-2">
                  <div className="flex min-h-7 flex-wrap items-center justify-between gap-1">
                    <Label htmlFor={id}>
                      <T>Assignments</T>
                    </Label>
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
            {submitted ? gt`Retry failed` : gt`Launch swarm`}
            {count > 0 && <span className="tabular-nums">({count})</span>}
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
