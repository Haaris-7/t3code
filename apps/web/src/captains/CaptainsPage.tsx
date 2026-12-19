import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { readComposerDraftPrompt, useComposerDraftStore } from "../composerDraftStore";
import { useAtomValue } from "@effect/atom-react";
import {
  AuthOrchestrationOperateScope,
  ThreadId,
  type CaptainProfile,
  type EnvironmentId,
} from "@t3tools/contracts";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import {
  ArrowUpRightIcon,
  ChevronRightIcon,
  FolderPlusIcon,
  OrbitIcon,
  PlusIcon,
} from "lucide-react";
import { useState } from "react";
import { openCommandPalette } from "../commandPaletteBus";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { Button } from "../components/ui/button";
import { SidebarInset } from "../components/ui/sidebar";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { isElectron } from "../env";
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
import { CaptainAvatar, avatarIds } from "./CaptainAvatar";
import { CaptainEditor } from "./CaptainEditor";
import { CaptainStation } from "./CaptainStation";
import lookout from "./lookout.svg";
import { useCaptainProfiles } from "./useCaptainActions";

export function CaptainsPage() {
  const search = useSearch({ from: "/_chat/captains" });
  const primary = usePrimaryEnvironmentId();
  const connected = useConnectedEnvironmentIds();
  const { environments } = useEnvironments();
  const navigate = useNavigate();
  const hosts = environments.filter((host) => connected.includes(host.environmentId));
  const environmentId = search.env
    ? connected.find((id) => id === search.env)
    : primary && connected.includes(primary)
      ? primary
      : connected[0];
  const gt = useGT();
  return (
    <SidebarInset {...workspaceAreaProps("captains", 1)} className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron} className="border-b">
        <h1 className="flex flex-1 items-center gap-2 text-sm font-medium">
          <OrbitIcon className="size-4 text-muted-foreground" />
          <T>Captains</T>
        </h1>
        {(hosts.length > 1 || !environmentId) && (
          <div className="max-w-[55%]">
            <Select
              value={environmentId ?? null}
              onValueChange={(env) => {
                if (env) void navigate({ to: "/captains", search: { env } });
              }}
            >
              <SelectTrigger aria-label={gt`Environment`}>
                <SelectValue>
                  {hosts.find((host) => host.environmentId === environmentId)?.label ??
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
      {environmentId ? (
        <Roster key={environmentId} environmentId={environmentId} />
      ) : (
        <p role="status" className="m-auto text-sm text-muted-foreground">
          <T>Connect to this environment to see its Captains.</T>
        </p>
      )}
    </SidebarInset>
  );
}

function Roster({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const navigate = useNavigate();
  const search = useSearch({ from: "/_chat/captains" });
  const profiles = useCaptainProfiles(environmentId);
  const projects = useProjects().filter((project) => project.environmentId === environmentId);
  const threads = useDestinationThreadShells(true).filter(
    (thread) => thread.environmentId === environmentId,
  );
  const promotable = threads.filter(
    (thread) =>
      !thread.archivedAt &&
      !thread.lineage.parentThreadId &&
      !profiles.some((profile) => profile.threadId === thread.id),
  );
  const canWrite = useAtomValue(serverEnvironment.updateSettings.permissionAtom(environmentId));
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const canEdit = canWrite && canOperate;
  const [editor, setEditor] = useState<{ profile?: CaptainProfile; initialAvatar?: string } | null>(
    null,
  );
  const selected =
    profiles.find((profile) => profile.threadId === (search.promote ?? search.id)) ?? profiles[0];
  const promote =
    search.promote && !profiles.some((p) => p.threadId === search.promote)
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
  const roles = [
    gt`Engineering lead`,
    gt`Pull request reviewer`,
    gt`Release manager`,
    gt`Bug triage`,
  ];
  const create = (initialAvatar: string) => {
    if (!projects.length) openCommandPalette({ open: "add-project" });
    else setEditor({ initialAvatar });
  };
  return (
    <div className="@container scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div className="mx-auto max-w-[1060px] px-4 py-5 @xl:px-8 @xl:py-8 @4xl:px-12">
        {selected ? (
          <>
            <div className="mb-6 flex items-center gap-2">
              <nav
                aria-label={gt`Your Captains`}
                className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto p-0.5"
              >
                {profiles.map((profile) => (
                  <button
                    key={profile.threadId}
                    type="button"
                    aria-pressed={profile === selected}
                    className={cn(
                      "flex shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring",
                      profile === selected ? "bg-muted text-foreground" : "text-muted-foreground",
                    )}
                    onClick={() => select(profile.threadId)}
                  >
                    <CaptainAvatar avatar={profile.avatar} size={25} />
                    <span
                      className={cn("max-w-36 truncate", profile !== selected && "@max-md:sr-only")}
                    >
                      {profile.name}
                    </span>
                    {threads.some(
                      (thread) =>
                        (thread.id === profile.threadId ||
                          thread.lineage.rootThreadId === profile.threadId) &&
                        (thread.hasPendingApprovals ||
                          thread.hasPendingUserInput ||
                          thread.hasActionableProposedPlan),
                    ) && (
                      <span
                        role="img"
                        aria-label={gt`Needs you`}
                        className="size-2 rounded-full bg-warning"
                      />
                    )}
                  </button>
                ))}
              </nav>
              {canEdit && (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={gt`New Captain`}
                  onClick={() => create(avatarIds[profiles.length % avatarIds.length] ?? "atlas")}
                >
                  <PlusIcon />
                  <span className="hidden @sm:inline">
                    <T>New Captain</T>
                  </span>
                </Button>
              )}
            </div>
            <CaptainStation
              key={selected.threadId}
              profile={selected}
              recipients={profiles.filter((profile) => profile.enabled && profile !== selected)}
              handOff={(recipient, text) => {
                const id = recipient.threadId;
                const target = scopeThreadRef(environmentId, id);
                const from = gt`From ${{ name: selected.name }}`;
                const quotation = `${from}\n> ${text.replaceAll("\n", "\n> ")}\n\n`;
                const prompt = [readComposerDraftPrompt(target), quotation]
                  .filter(Boolean)
                  .join("\n\n");
                useComposerDraftStore.getState().setPrompt(target, prompt);
                select(id);
              }}
              environmentId={environmentId}
              canEdit={canEdit}
              canOperate={canOperate}
              onEdit={() => setEditor({ profile: selected })}
              onRemove={() => select(undefined, true)}
            />
          </>
        ) : (
          <div className="mx-auto max-w-[720px] @2xl:pt-12">
            <div className="relative h-28 overflow-hidden rounded-2xl">
              <img
                alt=""
                src={lookout}
                className="absolute inset-0 size-full object-cover object-right"
              />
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
        {canEdit && promotable.length > 0 && (
          <div
            className={cn(
              "mt-6 flex items-center gap-2",
              selected ? "max-w-56" : "mx-auto max-w-[720px]",
            )}
          >
            <Select
              value={null}
              onValueChange={(id: string | null) => {
                if (id)
                  void navigate({ to: "/captains", search: { env: environmentId, promote: id } });
              }}
            >
              <SelectTrigger aria-label={gt`Promote a thread`}>
                <ArrowUpRightIcon className="size-4" />
                <SelectValue placeholder={gt`Promote a thread`} />
              </SelectTrigger>
              <SelectPopup>
                {promotable.map((thread) => (
                  <SelectItem key={thread.id} value={thread.id}>
                    {thread.title}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        )}
      </div>
      {canEdit && (editor || promote) && (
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
