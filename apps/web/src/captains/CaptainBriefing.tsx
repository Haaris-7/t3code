import type {
  CaptainProfile,
  OrchestrationV2ConversationMessage,
  OrchestrationV2ThreadShell,
  ScopedThreadRef,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { T, msg, useGT, useMessages } from "gt-react";
import {
  BrainIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CopyIcon,
  EllipsisIcon,
  ForwardIcon,
} from "lucide-react";
import { useState } from "react";
import ChatMarkdown from "../components/ChatMarkdown";
import { RelativeTime } from "../components/RelativeTime";
import { Button } from "../components/ui/button";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "../components/ui/menu";
import { toastManager } from "../components/ui/toast";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { CaptainAvatar } from "./CaptainAvatar";

function excerpt(text: string) {
  if (text.length <= 520) return text;
  const start = text.slice(0, 520);
  const breakAt = start.lastIndexOf("\n\n");
  if (breakAt >= 100) return start.slice(0, breakAt);
  const sentence = start.lastIndexOf(". ");
  return sentence >= 100 ? start.slice(0, sentence + 1) : start.replace(/\s+\S*$/, "") + "…";
}

export function CaptainBriefing({
  messages,
  fallback,
  threadRef,
  name,
  cwd,
  recipients,
  handOff,
  remember,
}: {
  messages: readonly OrchestrationV2ConversationMessage[];
  fallback: OrchestrationV2ThreadShell["latestVisibleMessage"];
  threadRef: ScopedThreadRef;
  name: string;
  cwd: string | undefined;
  recipients: readonly CaptainProfile[];
  handOff: (recipient: CaptainProfile, text: string) => void;
  remember: ((text: string) => void) | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const [pinned, setPinned] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    onError: () => toastManager.add({ type: "error", title: gt`Could not copy the report` }),
  });
  const updates = messages.filter(
    (message) =>
      !message.notification &&
      !message.workflowScript &&
      !message.idleCompaction &&
      message.text.trim() &&
      (message.role === "assistant" ||
        (message.role === "user" && (message.createdBy === "user" || message.scheduledTaskId))),
  );
  const lastIndex = updates.length - 1;
  const index = pinned === null ? -1 : updates.findIndex((item) => item.id === pinned);
  const current = index < 0 ? lastIndex : index;
  const update = updates[current] ?? fallback;
  if (!update) return null;
  const full = expanded === update.id;
  const reply = update.role === "assistant";
  const timestamp = DateTime.formatIso(update.updatedAt);
  const heading = reply ? name : gt`Last request`;
  function show(next: number) {
    setPinned(next >= lastIndex ? null : (updates[next]?.id ?? null));
    setExpanded(null);
  }
  return (
    <div className="mb-5">
      <div className="mb-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
        <strong className="max-w-40 truncate font-medium text-foreground">{heading}</strong>
        <time className="tabular-nums" dateTime={timestamp}>
          <RelativeTime timestamp={timestamp} />
        </time>
        <div className="ml-auto flex items-center gap-0.5">
          {lastIndex > 0 && (
            <>
              <Button
                variant="ghost-muted"
                size="icon-xs"
                aria-label={gt`Previous update`}
                disabled={current === 0}
                onClick={() => show(current - 1)}
              >
                <ChevronLeftIcon />
              </Button>
              {current < lastIndex && (
                <Button variant="ghost-muted" size="compact" onClick={() => show(lastIndex)}>
                  <T>Latest</T>
                </Button>
              )}
              <Button
                variant="ghost-muted"
                size="icon-xs"
                aria-label={gt`Next update`}
                disabled={current === lastIndex}
                onClick={() => show(current + 1)}
              >
                <ChevronRightIcon />
              </Button>
            </>
          )}
          {reply && recipients.length > 0 && (
            <Menu>
              <MenuTrigger
                render={
                  <Button size="compact" variant="ghost-muted" aria-label={gt`Hand off reply`} />
                }
              >
                <ForwardIcon />
                <span className="hidden @md:inline">
                  {m(msg({ context: "submenu, move or share the thread" })`Hand off`)}
                </span>
              </MenuTrigger>
              <MenuPopup align="end">
                {recipients.map((recipient) => (
                  <MenuItem
                    key={recipient.threadId}
                    onClick={() => handOff(recipient, update.text)}
                  >
                    <CaptainAvatar avatar={recipient.avatar} size={22} />
                    <span className="max-w-56 truncate">{recipient.name}</span>
                  </MenuItem>
                ))}
              </MenuPopup>
            </Menu>
          )}
          <Menu>
            <MenuTrigger
              render={
                <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Update actions`} />
              }
            >
              {isCopied ? <CheckIcon /> : <EllipsisIcon />}
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={() => void copyToClipboard(update.text)}>
                <CopyIcon />
                <T>Copy text</T>
              </MenuItem>
              {remember && (
                <MenuItem onClick={() => remember(update.text)}>
                  <BrainIcon />
                  <T>Add to memory</T>
                </MenuItem>
              )}
            </MenuPopup>
          </Menu>
        </div>
      </div>
      <div key={update.id} className="max-h-96 overflow-auto text-sm leading-relaxed wrap-anywhere">
        <ChatMarkdown
          text={full ? update.text : excerpt(update.text)}
          cwd={cwd}
          threadRef={threadRef}
          parseRawHtml={false}
        />
      </div>
      {update.text.length > 520 && (
        <div className="mt-1">
          <Button
            size="compact"
            variant="ghost-muted"
            aria-expanded={full}
            onClick={() => setExpanded(full ? null : update.id)}
          >
            {full ? <ChevronUpIcon /> : <ChevronDownIcon />}
            {full ? gt`Show less` : gt`Read full briefing`}
          </Button>
        </div>
      )}
    </div>
  );
}
