import type {
  CaptainProfile,
  OrchestrationV2ThreadShell,
  RunId,
  ScopedThreadRef,
} from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import {
  ArrowUpIcon,
  ChevronDownIcon,
  XIcon,
  PencilIcon,
  ListEndIcon,
  NetworkIcon,
  PaperclipIcon,
  RadioIcon,
  CornerUpRightIcon,
  SquareIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { getComposerPromptLengthValidationMessage } from "../components/chat/composerSubmission";
import { readCaptainQuotes } from "./captainQuotes";
import { CaptainAvatar } from "./CaptainAvatar";
import { Button } from "../components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../components/ui/menu";
import { useComposerDraftStore, useComposerThreadDraft } from "../composerDraftStore";
import { useQuietThreadProjection, useThreadStatus } from "../state/entities";
import { useManagedPolicy } from "../state/managedPolicy";
import {
  captainCanSteerText,
  delegationPrompt,
  captainDraftHasPendingContext,
  captainDraftNeedsThread,
  captainSendBlockReason,
  captainTurnControls,
} from "./captainTurnControls";

export function CaptainComposer({
  threadRef,
  peers,
  name,
  busy,
  thread,
  onReady,
  onSend,
  onStop,
}: {
  threadRef: ScopedThreadRef;
  peers: readonly CaptainProfile[];
  name: string;
  busy: boolean;
  thread: OrchestrationV2ThreadShell;
  onReady: (input: HTMLTextAreaElement) => void;
  onSend: (text: string, steerRunId?: RunId) => Promise<boolean>;
  onStop: (runId: RunId) => Promise<boolean>;
}) {
  const gt = useGT();
  const m = useMessages();
  const [plainText, setPlainText] = useState(false);
  const [stoppedRunId, setStoppedRunId] = useState<RunId | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const inFlight = useRef(false);
  const draft = useComposerThreadDraft(threadRef);
  const setPrompt = useComposerDraftStore((store) => store.setPrompt);
  const projection = useQuietThreadProjection(threadRef)?.projection ?? null;
  const threadStatus = useThreadStatus(threadRef);
  const policy = useManagedPolicy(threadRef.environmentId);
  const { queue, steerRunId, stopRunId } = captainTurnControls(
    thread,
    threadStatus === "live" ? projection : null,
    policy,
  );
  const ask = gt`Message ${{ name }}`;
  const sendLabel = queue ? gt`Queue message` : gt`Send message`;
  const needsThread = captainDraftNeedsThread(draft, thread);
  const blocked = captainSendBlockReason(thread, policy, m);
  const stopping = stopRunId !== null && stoppedRunId === stopRunId;
  const text = draft.prompt;
  const quotes = plainText ? [] : readCaptainQuotes(text, peers, gt);
  const instructionStart = quotes.at(-1)?.end ?? 0;
  const instruction = text.slice(instructionStart);
  const prefix = delegationPrompt(gt);
  const emptyDelegation = instruction.trim() === prefix.trim();
  const delegating = emptyDelegation || instruction.startsWith(prefix);
  const hasGoal = !!instruction.trim() && !emptyDelegation;
  const invalid = text.length > 0 ? getComposerPromptLengthValidationMessage(text, m) : null;
  const canSend = !needsThread && !blocked && !invalid && !busy && hasGoal;
  const canSteer = canSend && !stopping && captainCanSteerText(text);
  function suggest(prompt: string) {
    setPrompt(threadRef, prompt);
    composer.current?.focus();
  }
  async function send(targetRunId?: RunId) {
    const store = useComposerDraftStore.getState();
    if (
      !canSend ||
      (targetRunId !== undefined && (!canSteer || targetRunId !== steerRunId)) ||
      inFlight.current ||
      store.getComposerDraft(threadRef) !== draft
    ) {
      return;
    }
    inFlight.current = true;
    const sent = await onSend(text, targetRunId);
    inFlight.current = false;
    if (
      sent &&
      store.getComposerDraft(threadRef) === draft &&
      !captainDraftHasPendingContext(threadRef)
    ) {
      store.clearComposerContent(threadRef);
      setPlainText(false);
    }
  }

  async function stop() {
    if (stopRunId === null || busy || stopping || inFlight.current) return;
    inFlight.current = true;
    setStoppedRunId(stopRunId);
    const stopped = await onStop(stopRunId);
    inFlight.current = false;
    if (!stopped) setStoppedRunId(null);
  }

  const stopButton = stopRunId !== null && (
    <Button
      variant="ghost-destructive"
      size="sm-multiline"
      className="max-w-full"
      disabled={busy || stopping}
      aria-label={stopping ? gt`Stopping…` : gt`Stop current turn`}
      aria-busy={stopping || undefined}
      onClick={() => void stop()}
    >
      <SquareIcon fill="currentColor" className="size-3" />
      <span className="wrap-anywhere">{stopping ? gt`Stopping…` : gt`Stop turn`}</span>
    </Button>
  );
  if (needsThread) {
    return (
      <div className="flex flex-wrap items-center justify-end gap-2 rounded-xl border bg-card p-2">
        <Link
          to="/$environmentId/$threadId"
          params={threadRef}
          className="flex min-w-0 grow basis-40 items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium wrap-anywhere hover:bg-muted focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring"
        >
          <PaperclipIcon className="size-4 shrink-0" />
          <T>Open the thread to send this draft with its context and settings.</T>
        </Link>
        {stopButton}
      </div>
    );
  }
  return (
    <div className="rounded-2xl border border-input bg-card shadow-xs transition-[border-color,box-shadow] focus-within:border-ring/70 focus-within:ring-inset focus-within:ring-2 focus-within:ring-ring/15">
      {quotes.map(({ sender, from, quote, start, end }) => (
        <div
          key={start}
          className="mx-2 mt-2 flex items-start gap-2 rounded-xl bg-muted/70 px-3 py-2.5"
        >
          <CaptainAvatar avatar={sender.avatar} size={28} />
          <details className="group min-w-0 flex-1">
            <summary className="cursor-pointer list-none rounded-sm focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium">
                <span className="truncate">{from}</span>
                <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground group-open:rotate-180" />
              </span>
              <span className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground wrap-anywhere group-open:hidden">
                {quote
                  .slice(from.length + 3, from.length + 540)
                  .replaceAll("\n> ", "\n")
                  .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")}
              </span>
            </summary>
            <p className="mt-2 max-h-52 overflow-auto text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere">
              {quote.slice(from.length + 3).replaceAll("\n> ", "\n")}
            </p>
          </details>
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Edit as text`}
            disabled={busy}
            onClick={() => {
              setPlainText(true);
              composer.current?.focus();
            }}
          >
            <PencilIcon />
          </Button>
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Remove quote`}
            aria-description={from}
            disabled={busy}
            onClick={() => {
              setPrompt(threadRef, text.slice(0, start) + text.slice(end));
              composer.current?.focus();
            }}
          >
            <XIcon />
          </Button>
        </div>
      ))}
      <textarea
        ref={(input) => {
          composer.current = input;
          if (input) onReady(input);
        }}
        rows={2}
        value={instruction}
        readOnly={busy}
        onChange={(event) =>
          setPrompt(threadRef, text.slice(0, instructionStart) + event.target.value)
        }
        aria-label={ask}
        placeholder={quotes.length > 0 ? gt`What should ${{ name }} do next?` : ask + "…"}
        className="block max-h-64 min-h-18 w-full resize-none [field-sizing:content] rounded-t-2xl bg-transparent px-4 pt-3 text-base leading-relaxed outline-none placeholder:text-muted-foreground sm:text-sm"
        onKeyDown={(event) => {
          if (
            event.key !== "Enter" ||
            event.shiftKey ||
            event.nativeEvent.isComposing ||
            event.repeat
          )
            return;
          if (
            event.currentTarget.ownerDocument.defaultView?.matchMedia("(pointer: coarse)")
              .matches &&
            !event.metaKey &&
            !event.ctrlKey
          )
            return;
          event.preventDefault();
          void send();
        }}
      />
      {(blocked ?? invalid) && (
        <p role="alert" className="px-4 pt-2 text-sm text-destructive">
          {blocked ?? invalid}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-x-2 gap-y-1 p-2">
        <div className="flex min-w-0 flex-auto flex-wrap items-center gap-1">
          {!text.trim() && (
            <Button
              variant="ghost-muted"
              size="compact"
              disabled={busy}
              onClick={() =>
                suggest(
                  gt`Give me a concise digest of progress, decisions you need from me and next steps. Check worker reports first.`,
                )
              }
            >
              <RadioIcon />
              <T>Get digest</T>
            </Button>
          )}
          {captainCanSteerText(instruction) && (
            <Button
              variant={delegating ? "secondary" : "ghost-muted"}
              size="compact"
              aria-pressed={delegating}
              disabled={busy}
              onClick={() => {
                const goal = emptyDelegation
                  ? ""
                  : delegating
                    ? instruction.slice(prefix.length)
                    : prefix + instruction;
                suggest(text.slice(0, instructionStart) + goal);
              }}
            >
              <NetworkIcon />
              <T>Delegate</T>
            </Button>
          )}
          {!!text.trim() && (
            <Link
              to="/$environmentId/$threadId"
              params={threadRef}
              className="flex min-h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring"
            >
              <PaperclipIcon className="size-3.5 shrink-0" />
              <span className="@max-md:sr-only">
                <T>Add context in thread</T>
              </span>
            </Link>
          )}
        </div>
        <div className="ml-auto flex w-fit max-w-full flex-wrap items-center justify-end gap-1 pointer-coarse:gap-2">
          {stopButton}
          <Button
            size={queue ? "sm-multiline" : "icon-sm-pill"}
            className="max-w-full"
            disabled={!canSend}
            aria-label={sendLabel}
            title={sendLabel}
            onClick={() => void send()}
          >
            {queue ? (
              <>
                <ListEndIcon />
                <span className="wrap-anywhere">
                  <T>Queue</T>
                </span>
              </>
            ) : (
              <ArrowUpIcon />
            )}
          </Button>
          {steerRunId !== null && !stopping && !blocked && (
            <Menu>
              <MenuTrigger
                render={<Button size="icon" variant="ghost-muted" />}
                aria-label={gt`More send options`}
                disabled={!canSteer}
              >
                <ChevronDownIcon />
              </MenuTrigger>
              <MenuPopup align="end" side="top">
                <MenuItem onClick={() => void send(steerRunId)}>
                  <CornerUpRightIcon />
                  <span className="whitespace-normal wrap-anywhere">
                    <T>Steer now</T>
                  </span>
                </MenuItem>
              </MenuPopup>
            </Menu>
          )}
        </div>
      </div>
    </div>
  );
}
