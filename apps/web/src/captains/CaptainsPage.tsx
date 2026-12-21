import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/shell";
import {
  readComposerDraftPrompt,
  useComposerDraftStore,
  useThreadHasUnsentDraft,
} from "../composerDraftStore";
import { useAtomValue } from "@effect/atom-react";
import {
  AuthOrchestrationOperateScope,
  ThreadId,
  type CaptainProfile,
  type EnvironmentId,
  type ProjectId,
} from "@t3tools/contracts";
import { useNavigate, useSearch } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import {
  MessageSquarePlusIcon,
  ChevronsUpDownIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  FolderPlusIcon,
  OrbitIcon,
  PencilLineIcon,
  PowerOffIcon,
  PlusIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { openCommandPalette } from "../commandPaletteBus";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import {
  Combobox,
  ComboboxTrigger,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxList,
  ComboboxItem,
  ComboboxEmpty,
} from "../components/ui/combobox";
import { canPromoteThread } from "./useThreadCaptain";
import { Button } from "../components/ui/button";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { SidebarInset } from "../components/ui/sidebar";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { isElectron } from "../env";
import { readLocalStorageValue, writeLocalStorageValue } from "../hooks/useLocalStorage";
import { observeResize } from "../lib/observeResize";
import { cn } from "../lib/utils";
import { workspaceAreaProps } from "../lib/workspaceFocus";
import {
  useConnectedEnvironmentIds,
  useEnvironments,
  usePrimaryEnvironmentId,
} from "../state/environments";
import { useProjects, useDestinationThreadShells } from "../state/entities";
import { serverEnvironment } from "../state/server";
import { useEnvironmentScope } from "../state/session";
import { useEnvironmentShellHasSnapshot } from "../state/shell";
import { CaptainAvatar, avatarIds } from "./CaptainAvatar";
import { CaptainEditor } from "./CaptainEditor";
import { CaptainStation } from "./CaptainStation";
import { readCaptainQuotes } from "./captainQuotes";
import { CaptainSky } from "./CaptainSky";
import { useCaptainProfiles } from "./useCaptainActions";

export function CaptainsPage() {
  const search = useSearch({ from: "/_chat/captains" });
  const primary = usePrimaryEnvironmentId();
  const connected = useConnectedEnvironmentIds();
  const { environments, isReady } = useEnvironments();
  const navigate = useNavigate();
  const hosts = environments.filter((host) => connected.includes(host.environmentId));
  const environmentId = search.env
    ? environments.find((host) => host.environmentId === search.env)?.environmentId
    : primary && connected.includes(primary)
      ? primary
      : (connected[0] ?? primary);
  const online = !!environmentId && connected.includes(environmentId);
  const hasSnapshot = useEnvironmentShellHasSnapshot(environmentId ?? null);
  const phase = environments.find((host) => host.environmentId === environmentId)?.connection.phase;
  const loading = !isReady || online || phase === "connecting" || phase === "reconnecting";
  const gt = useGT();
  return (
    <SidebarInset {...workspaceAreaProps("captains", 1)} className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron} className="border-b">
        <h1 className="flex flex-1 items-center gap-2 text-sm font-medium">
          <OrbitIcon className="size-4 text-muted-foreground" />
          <T>Captains</T>
        </h1>
        {(hosts.length > 1 || (!online && hosts.length > 0)) && (
          <div className="max-w-[55%]">
            <Select
              value={environmentId ?? null}
              onValueChange={(env) => {
                if (env) void navigate({ to: "/captains", search: { env } });
              }}
            >
              <SelectTrigger aria-label={gt`Environment`}>
                <SelectValue>
                  {environments.find((host) => host.environmentId === environmentId)?.label ??
                    gt`Choose environment`}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {hosts.map((host) => (
                  <SelectItem key={host.environmentId} value={host.environmentId}>
                    {host.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        )}
      </WorkspacePageHeader>
      {environmentId && hasSnapshot ? (
        <Roster key={environmentId} environmentId={environmentId} online={online} />
      ) : (
        <p role="status" className="m-auto text-sm text-muted-foreground">
          {loading ? gt`Loading Captains…` : gt`Connect to this environment to see its Captains.`}
        </p>
      )}
    </SidebarInset>
  );
}

function Roster({ environmentId, online }: { environmentId: EnvironmentId; online: boolean }) {
  const gt = useGT();
  const navigate = useNavigate();
  const search = useSearch({ from: "/_chat/captains" });
  const profiles = useCaptainProfiles(environmentId);
  const names = new Set<string>();
  const repeatedNames = new Set<string>();
  const portraits = new Set<string>();
  for (const { name, avatar } of profiles) {
    if (names.has(name)) repeatedNames.add(name);
    names.add(name);
    portraits.add(avatarIds.find((id) => id === avatar) ?? "atlas");
  }
  const showSwitcher = repeatedNames.size > 0 || portraits.size < profiles.length;
  const projects = useProjects().filter((project) => project.environmentId === environmentId);
  const threads = useDestinationThreadShells(true).filter(
    (thread) => thread.environmentId === environmentId,
  );
  const existing = new Set(profiles.map((profile) => profile.threadId));
  const promotable = threads.filter(
    (thread) => !existing.has(thread.id) && canPromoteThread(thread),
  );
  const canWrite = useAtomValue(serverEnvironment.updateSettings.permissionAtom(environmentId));
  const hasOperateScope = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const canOperate = online && hasOperateScope;
  const canEdit = canWrite && canOperate;
  const [editor, setEditor] = useState<{
    profile?: CaptainProfile;
    initialAvatar?: string;
    initialProjectId?: ProjectId | undefined;
  } | null>(null);
  const handoffTarget = useRef<ThreadId | null>(null);
  const storageKey = `t3code:last-captain:${environmentId}`;
  const requestedId = search.promote ?? search.id;
  const targetId = requestedId ?? readLocalStorageValue(storageKey, "", Schema.String);
  const selected = profiles.find((profile) => profile.threadId === targetId) ?? profiles[0];
  const selectedId = selected?.threadId;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- persist explicit selections without following other tabs while drafting
  useEffect(() => {
    if (selectedId && selectedId === requestedId) {
      writeLocalStorageValue(storageKey, selectedId, "", Schema.String);
    }
  }, [requestedId, selectedId, storageKey]);
  const promote =
    search.promote && promotable.some((thread) => thread.id === search.promote)
      ? ThreadId.make(search.promote)
      : null;
  function select(id?: ThreadId, replace = false) {
    setEditor(null);
    void navigate({
      to: "/captains",
      search: { env: environmentId, ...(id ? { id } : {}) },
      replace,
    });
  }
  const projectNames = new Map(projects.map((project) => [project.id, project.title]));
  const projectByThread = new Map<ThreadId, string | undefined>();
  const status = new Map<ThreadId, "attention" | "active">();
  for (const thread of threads) {
    if (existing.has(thread.id)) projectByThread.set(thread.id, projectNames.get(thread.projectId));
    const root = thread.lineage.rootThreadId ?? thread.id;
    if (
      thread.hasPendingApprovals ||
      thread.hasPendingUserInput ||
      thread.hasActionableProposedPlan ||
      thread.pendingSubagentRequest
    ) {
      status.set(root, "attention");
    } else if (
      !status.has(root) &&
      (threadRuntimeIsActive(thread.runtime) || thread.runningSubagentCount || thread.remoteWorking)
    ) {
      status.set(root, "active");
    }
  }
  const picker = canEdit && promotable.length > 0 && (
    <PromoteThread
      threads={promotable}
      projects={projects}
      compact={!!selected}
      onSelect={(id) =>
        void navigate({ to: "/captains", search: { env: environmentId, promote: id } })
      }
    />
  );
  const roles = [
    gt`Engineering lead`,
    gt`Pull request reviewer`,
    gt`Release manager`,
    gt`Bug triage`,
  ];
  const create = (initialAvatar: string) => {
    if (!projects.length) openCommandPalette({ open: "add-project" });
    else
      setEditor({
        initialAvatar,
        initialProjectId: threads.find((thread) => thread.id === selected?.threadId)?.projectId,
      });
  };
  const loaded = useAtomValue(
    serverEnvironment.configValueAtom(environmentId),
    (config) => config !== null,
  );
  return (
    <div className="@container scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div className="mx-auto max-w-[1140px] px-4 py-4 @xl:px-7 @xl:py-6 @4xl:px-12">
        {!online && (
          <p
            role="status"
            className="mb-4 rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground"
          >
            <T>Reconnect to this environment to manage your Captains.</T>
          </p>
        )}
        {selected ? (
          <>
            <div className="mb-4 flex items-center gap-2">
              <nav
                aria-label={gt`Your Captains`}
                className={cn(
                  "flex min-w-0 flex-1 items-center gap-1 overflow-x-auto p-0.5",
                  showSwitcher && "@max-md:hidden",
                )}
              >
                {profiles.map((profile) => (
                  <CaptainTab
                    key={profile.threadId}
                    environmentId={environmentId}
                    profile={profile}
                    selected={selected === profile}
                    status={status.get(profile.threadId)}
                    onSelect={() => select(profile.threadId)}
                  />
                ))}
              </nav>
              {showSwitcher && (
                <CaptainSwitcher
                  profiles={profiles}
                  selected={selected}
                  projectByThread={projectByThread}
                  mobileOnly={profiles.length <= avatarIds.length && repeatedNames.size === 0}
                  status={status}
                  onSelect={select}
                />
              )}
              {picker}
              {canEdit && (
                <SharedTooltipTrigger
                  label={gt`New Captain`}
                  side="bottom"
                  render={
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={gt`New Captain`}
                      onClick={() => create("atlas")}
                    />
                  }
                >
                  <PlusIcon />
                  <span className="hidden @xl:inline">
                    <T>New Captain</T>
                  </span>
                </SharedTooltipTrigger>
              )}
            </div>
            <CaptainStation
              key={selected.threadId}
              profile={selected}
              recipients={profiles
                .filter((profile) => profile.enabled && profile !== selected)
                .map((profile) =>
                  repeatedNames.has(profile.name)
                    ? {
                        ...profile,
                        detail: [projectByThread.get(profile.threadId), profile.mission]
                          .filter(Boolean)
                          .join(" · "),
                      }
                    : profile,
                )}
              handOff={(recipient, text) => {
                const id = recipient.threadId;
                const target = scopeThreadRef(environmentId, id);
                const from = gt`From ${{ name: selected.name }}`;
                const quotation = `${from}\n> ${text.replaceAll("\n", "\n> ")}\n\n`;
                const prompt = readComposerDraftPrompt(target) ?? "";
                if (
                  !readCaptainQuotes(prompt, profiles, gt).some(({ quote }) => quote === quotation)
                ) {
                  useComposerDraftStore.getState().setPrompt(target, quotation + prompt);
                }
                handoffTarget.current = id;
                select(id);
              }}
              onComposerReady={(input) => {
                if (handoffTarget.current !== selected.threadId) return;
                handoffTarget.current = null;
                if (!input.ownerDocument.defaultView?.matchMedia("(pointer: coarse)").matches) {
                  input.focus();
                }
              }}
              environmentId={environmentId}
              canEdit={canEdit}
              canOperate={canOperate}
              onEdit={() => setEditor({ profile: selected })}
              onRemove={() => select(undefined, true)}
            />
          </>
        ) : !online ? null : !loaded ? (
          <p role="status" className="py-8 text-center text-sm text-muted-foreground">
            <T>Loading Captains…</T>
          </p>
        ) : (
          <div className="mx-auto max-w-[720px] @2xl:pt-12">
            <div className="relative h-28 overflow-hidden rounded-2xl">
              <CaptainSky avatar="atlas" />
            </div>
            <h2 className="mt-7 text-2xl font-semibold tracking-tight @md:text-3xl">
              <T>Meet your first Captain</T>
            </h2>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted-foreground">
              <T>
                Give a Captain a project and a standing brief. It can delegate work to other
                threads, remember your rules and check in on a schedule.
              </T>
            </p>
            {!canEdit ? (
              <p className="mt-6 text-sm">
                <T>You need permission to manage settings and run threads on this environment.</T>
              </p>
            ) : projects.length === 0 ? (
              <div className="mt-6">
                <Button onClick={() => openCommandPalette({ open: "add-project" })}>
                  <FolderPlusIcon />
                  <T>Add a project</T>
                </Button>
              </div>
            ) : (
              <div className="mt-7 divide-y border-y">
                {avatarIds.map((avatar, index) => (
                  <button
                    type="button"
                    className="group flex w-full cursor-pointer items-center gap-4 py-3.5 text-left transition-colors hover:bg-muted/60 focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring @sm:px-3"
                    key={avatar}
                    onClick={() => create(avatar)}
                  >
                    <span className="transition-transform motion-safe:group-hover:-translate-y-0.5">
                      <CaptainAvatar avatar={avatar} size={44} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5 @md:flex-row @md:items-center">
                      <strong className="w-24 text-base font-semibold capitalize">{avatar}</strong>
                      <span className="text-sm text-muted-foreground">{roles[index]}</span>
                    </span>
                    <ChevronRightIcon className="mr-2 size-4 text-muted-foreground group-hover:text-foreground" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {!selected && canEdit && loaded && (
          <div className="mx-auto mt-5 flex max-w-[720px] flex-wrap items-center gap-2">
            {projects.length > 0 && (
              <Button variant="outline" size="sm" onClick={() => setEditor({})}>
                <PencilLineIcon />
                <T>Write my own</T>
              </Button>
            )}
            {picker}
          </div>
        )}
      </div>
      {(editor || (canEdit && promote)) && (
        <CaptainEditor
          environmentId={environmentId}
          {...editor}
          {...(promote ? { promoteId: promote } : {})}
          onClose={() => (promote ? select(selected?.threadId, true) : setEditor(null))}
          onSaved={(id) => select(id, true)}
        />
      )}
    </div>
  );
}

function CaptainSwitcher({
  profiles,
  selected,
  projectByThread,
  mobileOnly,
  status,
  onSelect,
}: {
  profiles: readonly CaptainProfile[];
  selected: CaptainProfile;
  projectByThread: ReadonlyMap<ThreadId, string | undefined>;
  mobileOnly: boolean;
  status: ReadonlyMap<ThreadId, "attention" | "active">;
  onSelect: (id: ThreadId) => void;
}) {
  const gt = useGT();
  const needsAttention = profiles.some(
    (profile) => profile !== selected && status.get(profile.threadId) === "attention",
  );
  return (
    <Combobox
      items={profiles}
      value={selected}
      itemToStringLabel={(profile) => profile.name}
      itemToStringValue={(profile) => profile.threadId}
      filter={(profile, query) => {
        const term = query.trim().toLocaleLowerCase();
        return [profile.name, projectByThread.get(profile.threadId), profile.mission].some((text) =>
          text?.toLocaleLowerCase().includes(term),
        );
      }}
      autoHighlight
      onValueChange={(profile) => {
        if (profile) onSelect(profile.threadId);
      }}
    >
      <ComboboxTrigger
        aria-label={gt`Your Captains`}
        className={cn("min-w-0 flex-1 @md:flex-none", mobileOnly && "@md:hidden")}
        render={<Button variant="outline" size="sm-touch" />}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2 @md:hidden">
          <CaptainAvatar avatar={selected.avatar} size={28} />
          <span className="truncate" dir="auto">
            {selected.name}
          </span>
        </span>
        <span className="relative">
          <ChevronsUpDownIcon className="size-4" />
          {needsAttention && (
            <span
              role="img"
              aria-label={gt`Needs you`}
              className="absolute -top-1 -right-1 size-2 rounded-full bg-warning"
            />
          )}
        </span>
      </ComboboxTrigger>
      <ComboboxPopup align="end" className="w-80">
        <ComboboxSearchInput
          placeholder={gt({ context: "search field placeholder" })`Search`}
          aria-label={gt`Your Captains`}
        />
        <ComboboxEmpty>{gt`No results found.`}</ComboboxEmpty>
        <ComboboxList scrollAreaClassName="max-h-72">
          {(profile: CaptainProfile) => {
            const state = status.get(profile.threadId);
            const label =
              state === "attention"
                ? gt`Needs you`
                : state === "active"
                  ? gt`Working`
                  : !profile.enabled
                    ? gt`Role off`
                    : null;
            return (
              <ComboboxItem key={profile.threadId} value={profile}>
                <CaptainAvatar avatar={profile.avatar} size={28} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="truncate font-medium" dir="auto">
                      {profile.name}
                    </span>
                    {label && (
                      <span
                        className={cn(
                          "shrink-0 text-xs",
                          state === "attention"
                            ? "text-warning-foreground"
                            : "text-muted-foreground",
                        )}
                      >
                        {label}
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground" dir="auto">
                    {[projectByThread.get(profile.threadId), profile.mission]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
              </ComboboxItem>
            );
          }}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}

function keepCaptainVisible(node: HTMLButtonElement | null) {
  const roster = node?.parentElement;
  if (!node || !roster) return;
  if (roster.clientWidth) node.scrollIntoView({ block: "nearest", inline: "nearest" });
  return observeResize([roster, node], () => {
    const tab = node.getBoundingClientRect();
    const bounds = roster.getBoundingClientRect();
    if (tab.left < bounds.left) roster.scrollLeft += tab.left - bounds.left;
    else if (tab.right > bounds.right) roster.scrollLeft += tab.right - bounds.right;
  });
}

function CaptainTab({
  environmentId,
  profile,
  selected,
  status,
  onSelect,
}: {
  environmentId: EnvironmentId;
  profile: CaptainProfile;
  selected: boolean;
  status: "attention" | "active" | undefined;
  onSelect: () => void;
}) {
  const gt = useGT();
  const draft = useThreadHasUnsentDraft(scopeThreadRef(environmentId, profile.threadId));
  return (
    <SharedTooltipTrigger
      label={profile.name}
      side="bottom"
      render={
        <button
          type="button"
          aria-pressed={selected}
          ref={selected ? keepCaptainVisible : undefined}
          onKeyDown={(event) => {
            const current = event.currentTarget;
            const next =
              event.key === "ArrowRight"
                ? current.nextElementSibling
                : event.key === "ArrowLeft"
                  ? current.previousElementSibling
                  : event.key === "Home"
                    ? current.parentElement?.firstElementChild
                    : event.key === "End"
                      ? current.parentElement?.lastElementChild
                      : null;
            if (next instanceof HTMLButtonElement) {
              event.preventDefault();
              next.focus();
            }
          }}
          className={cn(
            "group flex shrink-0 cursor-pointer items-center gap-2 rounded-xl px-2 py-2 text-sm font-medium transition-colors hover:bg-accent focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring @xl:px-3",
            selected
              ? "bg-accent text-foreground ring-inset ring-1 ring-border"
              : "text-muted-foreground hover:text-foreground",
          )}
          onClick={onSelect}
        />
      }
    >
      <span className="relative flex motion-safe:transition-transform motion-safe:group-hover:-translate-y-0.5">
        <CaptainAvatar avatar={profile.avatar} size={28} />
        {status === "attention" ? (
          <CircleAlertIcon
            role="img"
            aria-label={gt`Needs you`}
            className="absolute -right-1 -bottom-1 size-3.5 rounded-full bg-background text-warning-foreground"
          />
        ) : status === "active" ? (
          <span
            role="img"
            aria-label={gt`Working`}
            className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-background bg-success"
          />
        ) : null}
      </span>
      <span className={cn("max-w-32 truncate @max-md:max-w-20", !selected && "@max-md:sr-only")}>
        {profile.name}
      </span>
      {!profile.enabled ? (
        <PowerOffIcon aria-label={gt`Role off`} className="size-3.5" />
      ) : (
        draft && <PencilLineIcon aria-label={gt`Draft`} className="size-3.5" />
      )}
    </SharedTooltipTrigger>
  );
}

function PromoteThread({
  threads,
  projects,
  compact,
  onSelect,
}: {
  threads: ReturnType<typeof useDestinationThreadShells>;
  projects: ReturnType<typeof useProjects>;
  compact: boolean;
  onSelect: (id: ThreadId) => void;
}) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const names = new Map(projects.map((project) => [project.id, project.title]));
  const term = query.trim().toLocaleLowerCase();
  const rows = open
    ? threads
        .filter(
          (thread) =>
            !term ||
            [thread.title, names.get(thread.projectId), thread.branch].some((value) =>
              value?.toLocaleLowerCase().includes(term),
            ),
        )
        .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 50)
    : [];
  const ids = rows.map((row) => row.id);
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
        if (id) {
          setOpen(false);
          setQuery("");
          onSelect(id);
        }
      }}
    >
      <ComboboxTrigger
        aria-label={gt`Promote a thread`}
        render={<Button variant={compact ? "ghost-muted" : "outline"} size="sm" />}
      >
        <MessageSquarePlusIcon />
        <span className={cn(compact && "hidden @3xl:inline")}>
          <T>Promote a thread</T>
        </span>
      </ComboboxTrigger>
      <ComboboxPopup align={compact ? "end" : "start"} className="w-80">
        <ComboboxSearchInput
          aria-label={gt`Search threads`}
          placeholder={gt`Search by thread, project or branch`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <ComboboxEmpty>
          <T>No threads found.</T>
        </ComboboxEmpty>
        <ComboboxList scrollAreaClassName="max-h-72">
          {rows.map((thread, index) => (
            <ComboboxItem key={thread.id} index={index} value={thread.id}>
              <span className="min-w-0">
                <span className="block truncate font-medium" dir="auto">
                  {thread.title}
                </span>
                <span className="block truncate text-xs text-muted-foreground" dir="auto">
                  {[names.get(thread.projectId), thread.branch].filter(Boolean).join(" · ")}
                </span>
              </span>
            </ComboboxItem>
          ))}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}
