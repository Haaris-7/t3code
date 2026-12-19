import type { ScopedThreadRef } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ArrowUpIcon, ListEndIcon, NetworkIcon, PaperclipIcon, RadioIcon } from "lucide-react";
import { useRef } from "react";
import { Button } from "../components/ui/button";
import {
  composerDraftHasNonPromptContent,
  readComposerDraftPrompt,
  useComposerDraftStore,
  useComposerThreadDraft,
} from "../composerDraftStore";

export function CaptainComposer({
  threadRef,
  name,
  busy,
  queue,
  onSend,
}: {
  threadRef: ScopedThreadRef;
  name: string;
  busy: boolean;
  queue: boolean;
  onSend: (text: string) => Promise<boolean>;
}) {
  const gt = useGT();
  const composer = useRef<HTMLTextAreaElement>(null);
  const draft = useComposerThreadDraft(threadRef);
  const setPrompt = useComposerDraftStore((store) => store.setPrompt);
  const ask = gt`Message ${{ name }}`;
  const sendLabel = queue ? gt`Queue message` : gt`Send message`;
  if (composerDraftHasNonPromptContent(draft)) {
    return (
      <Link
        to="/$environmentId/$threadId"
        params={threadRef}
        className="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm font-medium hover:bg-muted focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring"
      >
        <PaperclipIcon className="size-4 shrink-0" />
        <T>Continue in the thread to include your attached context.</T>
      </Link>
    );
  }
  const text = draft.prompt;
  function suggest(prompt: string) {
    setPrompt(threadRef, prompt);
    composer.current?.focus();
  }
  async function send() {
    if (!text.trim() || busy || readComposerDraftPrompt(threadRef) !== text) return;
    if (!(await onSend(text))) return;
    if (readComposerDraftPrompt(threadRef) === text) setPrompt(threadRef, "");
  }
  return (
    <div className="rounded-2xl border border-input bg-card shadow-xs transition-[border-color,box-shadow] focus-within:border-ring/70 focus-within:ring-inset focus-within:ring-2 focus-within:ring-ring/15">
      <textarea
        ref={composer}
        rows={2}
        value={text}
        readOnly={busy}
        onChange={(event) => setPrompt(threadRef, event.target.value)}
        aria-label={ask}
        placeholder={ask + "…"}
        className="block max-h-64 min-h-18 w-full resize-none [field-sizing:content] rounded-t-2xl bg-transparent px-4 pt-3 text-base leading-relaxed outline-none placeholder:text-muted-foreground sm:text-sm"
        onKeyDown={(event) => {
          if (
            event.key !== "Enter" ||
            event.shiftKey ||
            event.nativeEvent.isComposing ||
            event.repeat
          )
            return;
          if (window.matchMedia("(pointer: coarse)").matches && !event.metaKey && !event.ctrlKey)
            return;
          event.preventDefault();
          void send();
        }}
      />
      <div className="flex items-end gap-1 p-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          {!text.trim() ? (
            <>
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
              <Button
                variant="ghost-muted"
                size="compact"
                disabled={busy}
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
          ) : (
            <Link
              to="/$environmentId/$threadId"
              params={threadRef}
              className="flex min-h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring"
            >
              <PaperclipIcon className="size-3.5 shrink-0" />
              <T>Add context in thread</T>
            </Link>
          )}
        </div>
        <Button
          size={queue ? "sm-pill" : "icon-sm-pill"}
          disabled={busy || !text.trim()}
          aria-label={sendLabel}
          title={sendLabel}
          onClick={() => void send()}
        >
          {queue ? (
            <>
              <ListEndIcon />
              <T>Queue</T>
            </>
          ) : (
            <ArrowUpIcon />
          )}
        </Button>
      </div>
    </div>
  );
}
