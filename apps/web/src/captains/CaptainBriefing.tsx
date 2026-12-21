import type {
  OrchestrationV2ConversationMessage,
  OrchestrationV2ThreadShell,
  ScopedThreadRef,
} from "@t3tools/contracts";
import { truncate } from "@t3tools/shared/String";
import * as DateTime from "effect/DateTime";
import { T, useGT } from "gt-react";
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  SearchIcon,
} from "lucide-react";
import { useState } from "react";
import ChatMarkdown from "../components/ChatMarkdown";
import { RelativeTime } from "../components/RelativeTime";
import { Button } from "../components/ui/button";
import {
  Combobox,
  ComboboxTrigger,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxList,
  ComboboxItem,
  ComboboxEmpty,
} from "../components/ui/combobox";
import { CaptainReportActions } from "./CaptainReportActions";

function excerpt(text: string) {
  if (text.length <= 520) return text;
  const start = text.slice(0, 520);
  const breakAt = start.lastIndexOf("\n\n");
  if (breakAt >= 100) return start.slice(0, breakAt);
  const sentence = start.lastIndexOf(". ");
  if (sentence >= 100) return start.slice(0, sentence + 1);
  const space = start.search(/\s+\S*$/);
  return space >= 100 ? start.slice(0, space) + "…" : truncate(text, 520);
}

export function CaptainBriefing({
  messages,
  fallback,
  onReuse,
  threadRef,
  name,
  cwd,
}: {
  messages: readonly OrchestrationV2ConversationMessage[];
  onReuse: ((text: string) => void) | null;
  fallback: OrchestrationV2ThreadShell["latestVisibleMessage"];
  threadRef: ScopedThreadRef;
  name: string;
  cwd: string | undefined;
}) {
  const gt = useGT();
  const [pinned, setPinned] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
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
  const preview = excerpt(update.text);
  const full = expanded === update.id;
  const reply = update.role === "assistant";
  const timestamp = DateTime.formatIso(update.updatedAt);
  const heading = reply ? name : current === lastIndex ? gt`Last request` : gt`Request`;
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
              {updates.length > 2 && (
                <BriefingSearch
                  updates={updates}
                  name={name}
                  onSelect={(id) => {
                    setPinned(id === updates.at(-1)?.id ? null : id);
                    setExpanded(id);
                  }}
                />
              )}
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
          <CaptainReportActions key={update.id} allowHandOff={reply} text={update.text} />
        </div>
      </div>
      <div key={update.id} className="max-h-96 overflow-auto text-sm leading-relaxed wrap-anywhere">
        <ChatMarkdown
          text={full ? update.text : preview}
          cwd={cwd}
          threadRef={threadRef}
          parseRawHtml={false}
        />
      </div>
      {!reply && updates[current] && onReuse && (
        <div className="mt-2">
          <Button size="compact" variant="outline" onClick={() => onReuse(update.text)}>
            <T>Use text as draft</T>
          </Button>
        </div>
      )}
      {preview !== update.text && (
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

function BriefingSearch({
  updates,
  name,
  onSelect,
}: {
  updates: readonly OrchestrationV2ConversationMessage[];
  name: string;
  onSelect: (id: string) => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const term = query.trim().toLocaleLowerCase();
  const rows = [];
  if (open) {
    for (let index = updates.length - 1; index >= 0 && rows.length < 50; index--) {
      const update = updates[index];
      if (!update) continue;
      const match = term ? update.text.toLocaleLowerCase().indexOf(term) : 0;
      if (match < 0) continue;
      const start = match > 16 ? match : 0;
      rows.push({
        id: update.id,
        label: update.role === "assistant" ? name : gt`Request`,
        timestamp: DateTime.formatIso(update.updatedAt),
        preview: (start ? "…" : "") + truncate(update.text.slice(start), 120),
      });
    }
  }
  const ids = rows.map((row) => row.id);
  const label = gt`Search updates`;
  return (
    <Combobox
      items={ids}
      filteredItems={ids}
      filter={null}
      autoHighlight
      value={null}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
      onValueChange={(id) => {
        if (id) onSelect(id);
      }}
    >
      <ComboboxTrigger
        aria-label={label}
        title={label}
        render={<Button variant="ghost-muted" size="icon-xs" />}
      >
        <SearchIcon />
      </ComboboxTrigger>
      <ComboboxPopup align="end" className="w-80">
        <ComboboxSearchInput
          aria-label={label}
          placeholder={label}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <ComboboxEmpty>{gt`No results found.`}</ComboboxEmpty>
        <ComboboxList scrollAreaClassName="max-h-72">
          {rows.map((row, index) => (
            <ComboboxItem key={row.id} index={index} value={row.id}>
              <span className="min-w-0">
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="truncate font-medium">{row.label}</span>
                  <RelativeTime timestamp={row.timestamp} />
                </span>
                <span className="block truncate" dir="auto">
                  {row.preview}
                </span>
              </span>
            </ComboboxItem>
          ))}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}
