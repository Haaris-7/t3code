import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import type {
  CaptainProfile,
  EnvironmentId,
  ModelSelection,
  ProjectId,
  RuntimeMode,
  ThreadId,
} from "@t3tools/contracts";
import { createModelSelection, resolveSelectableModel } from "@t3tools/shared/model";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { msg, T, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, SlidersHorizontalIcon } from "lucide-react";
import { type FormEvent, useId, useRef, useState } from "react";

import { ProviderModelPicker } from "~/components/chat/ProviderModelPicker";
import {
  resolveCompatibleRuntimeMode,
  resolveRuntimeModeOptions,
} from "~/components/chat/runtimeModeConfig";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "~/components/ui/collapsible";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Textarea } from "~/components/ui/textarea";
import { useEnvironmentSettings } from "~/hooks/useSettings";
import { getCustomModelOptionsByInstance } from "~/modelSelection";
import {
  isProviderInstancePickerReady,
  NO_PROVIDER_MODEL_SELECTION,
  providerInstanceEntriesFor,
} from "~/providerInstances";
import { useProjects, useQuietThreadShellSelector } from "~/state/entities";
import { useEnvironmentProvidersIgnoringCheckedAt } from "~/state/environments";
import { useManagedPolicy } from "~/state/managedPolicy";
import { runtimeModeLimitsTarget, useProviderRuntimeModeLimits } from "~/state/runtimeModeLimits";
import { EMPTY_SERVER_PROVIDERS } from "~/state/server";

import { CaptainAvatar, avatarIds } from "./CaptainAvatar";
import { useCaptainActions } from "./useCaptainActions";

const rolePresets = [
  {
    avatar: "atlas",
    name: "Atlas",
    role: msg("Engineering lead"),
    mission:
      "Turn requests into a plan, delegate independent implementation tasks, and verify the combined result before handing it back.",
  },
  {
    avatar: "scout",
    name: "Scout",
    role: msg("PR reviewer"),
    mission:
      "Review pull requests for correctness and regressions. Ask workers to check risky areas and report actionable findings with file and line references.",
  },
  {
    avatar: "relay",
    name: "Relay",
    role: msg("Release manager"),
    mission:
      "Coordinate release checks, verify build and deployment readiness, and summarize changes and blockers. Ask before publishing a release.",
  },
  {
    avatar: "fern",
    name: "Fern",
    role: msg("Bug triage"),
    mission:
      "Reproduce incoming bugs, narrow down likely causes, and delegate independent investigations. Prioritize fixes by impact and explain how to verify them.",
  },
] as const;

type CaptainEditorProps = {
  environmentId: EnvironmentId;
  profile?: CaptainProfile | undefined;
  promoteId?: ThreadId | undefined;
  initialAvatar?: string | undefined;
  onClose: () => void;
  onSaved: (threadId: ThreadId) => void;
};

function useCaptainLaunch(environmentId: EnvironmentId, creating: boolean) {
  const messages = useMessages();
  const [projectId, setProjectId] = useState<ProjectId | null>(null);
  const [chosenModel, setChosenModel] = useState<ModelSelection | null>(null);
  const [chosenRuntimeMode, setRuntimeMode] = useState<RuntimeMode | null>(null);
  const projects = useProjects().filter((project) => project.environmentId === environmentId);
  const project = projectId
    ? projects.find((candidate) => candidate.id === projectId)
    : projects[0];
  const settings = useEnvironmentSettings(environmentId);
  const providersByEnvironment = useEnvironmentProvidersIgnoringCheckedAt();
  const providers =
    (creating ? providersByEnvironment.get(environmentId) : undefined) ?? EMPTY_SERVER_PROVIDERS;
  const projectSettings = resolveProjectSettings(settings, project?.id ?? null, project).settings;
  const preferredModel = chosenModel ?? projectSettings.defaultModelSelection;
  const entries = providerInstanceEntriesFor(providers, settings, project?.id ?? null);
  const optionsByInstance = getCustomModelOptionsByInstance(
    settings,
    providers,
    preferredModel?.instanceId,
    preferredModel?.model,
  );

  const preferredEntry = entries.find(
    (entry) =>
      entry.instanceId === preferredModel?.instanceId && isProviderInstancePickerReady(entry),
  );
  const preferredSlug =
    preferredEntry && preferredModel
      ? resolveSelectableModel(
          preferredEntry.driverKind,
          preferredModel.model,
          (optionsByInstance.get(preferredEntry.instanceId) ?? []).filter(
            (option) => !option.isUnavailable,
          ),
        )
      : null;
  const fallback =
    entries.flatMap((entry) => {
      if (!isProviderInstancePickerReady(entry)) return [];
      const options = optionsByInstance
        .get(entry.instanceId)
        ?.filter((option) => !option.isUnavailable);
      const model = options?.find((option) => option.isDefault) ?? options?.[0];
      return model ? [createModelSelection(entry.instanceId, model.slug)] : [];
    })[0] ?? null;
  const model =
    preferredModel && preferredSlug
      ? { ...preferredModel, model: preferredSlug }
      : chosenModel
        ? null
        : fallback;
  const modelEntry = entries.find((entry) => entry.instanceId === model?.instanceId);

  const managedPolicy = useManagedPolicy(creating ? environmentId : null);
  const runtimeLimits = useProviderRuntimeModeLimits(
    runtimeModeLimitsTarget(
      creating ? environmentId : null,
      model?.instanceId,
      project?.workspaceRoot ?? null,
    ),
  );
  const { mode, modes } = resolveCompatibleRuntimeMode(
    chosenRuntimeMode ?? projectSettings.defaultRuntimeMode,
    modelEntry?.snapshot.supportedRuntimeModes,
  );
  const runtimeOptions = resolveRuntimeModeOptions(modes, managedPolicy, messages, runtimeLimits);
  const runtimeOption =
    runtimeOptions.find((option) => option.mode === mode && !option.disabledReason) ??
    runtimeOptions.find((option) => !option.disabledReason);

  return {
    projects,
    project,
    setProjectId,
    model,
    chosenModel,
    setChosenModel,
    entries,
    optionsByInstance,
    runtimeOption,
    runtimeOptions,
    setRuntimeMode,
  };
}

export function CaptainEditor({
  environmentId,
  profile,
  promoteId,
  initialAvatar,
  onClose,
  onSaved,
}: CaptainEditorProps) {
  const gt = useGT();
  const messages = useMessages();
  const actions = useCaptainActions();
  const formId = useId();
  const savingRef = useRef(false);
  const threadId = profile?.threadId ?? promoteId;
  const creating = threadId === undefined;
  const promotedTitle = useQuietThreadShellSelector(
    promoteId ? scopeThreadRef(environmentId, promoteId) : null,
    (thread) => thread?.title,
  );
  const startingPreset =
    rolePresets.find((preset) => preset.avatar === initialAvatar) ?? rolePresets[0];
  const [avatar, setAvatar] = useState(profile?.avatar ?? initialAvatar ?? startingPreset.avatar);
  const [nameOverride, setName] = useState<string | null>(profile?.name ?? null);
  const [mission, setMission] = useState(
    profile?.mission ?? (creating ? startingPreset.mission : ""),
  );
  const [memory, setMemory] = useState(profile?.memory ?? "");
  const [isolation, setIsolation] = useState<CaptainProfile["isolation"]>(
    profile?.isolation ?? "shared",
  );
  const [maxWorkers, setMaxWorkers] = useState(String(profile?.maxWorkers ?? 4));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const launch = useCaptainLaunch(environmentId, creating);
  const name =
    nameOverride ?? (creating ? startingPreset.name : (promotedTitle?.slice(0, 60) ?? ""));
  const workerLimit = Number(maxWorkers);
  const canLaunch = Boolean(launch.project && launch.model && launch.runtimeOption);
  const canSave =
    Boolean(name.trim() && (!creating || mission.trim())) &&
    Number.isInteger(workerLimit) &&
    workerLimit >= 1 &&
    workerLimit <= 12 &&
    (!creating || canLaunch);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current || !canSave) return;

    const draft = {
      avatar,
      name: name.trim(),
      mission: mission.trim(),
      memory,
      isolation,
      maxWorkers: workerLimit,
      enabled: profile?.enabled ?? true,
    };
    const { project, model, runtimeOption } = launch;

    savingRef.current = true;
    setSaving(true);
    setError(null);
    let savedThreadId: ThreadId | undefined;
    try {
      if (threadId !== undefined) {
        await actions.save(environmentId, { ...draft, threadId });
        savedThreadId = threadId;
      } else if (project && model && runtimeOption) {
        savedThreadId = await actions.create(
          environmentId,
          project.id,
          model,
          draft,
          runtimeOption.mode,
        );
      }
    } catch (cause) {
      setError(errorDisplayMessage(cause, messages) ?? gt`Could not save Captain. Try again.`);
    }
    savingRef.current = false;
    setSaving(false);
    if (savedThreadId !== undefined) onSaved(savedThreadId);
  }

  const shownModel = launch.model ?? launch.chosenModel ?? NO_PROVIDER_MODEL_SELECTION;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !savingRef.current) onClose();
      }}
    >
      <DialogPopup className="sm:max-w-[36rem]" showCloseButton={!saving}>
        <DialogHeader>
          <div className="flex items-center gap-3 pe-8">
            <div
              aria-hidden
              className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/70"
            >
              <CaptainAvatar avatar={avatar} size={40} />
            </div>
            <div className="min-w-0">
              <DialogTitle>
                {profile ? (
                  <T>Edit Captain</T>
                ) : promoteId ? (
                  <T>Promote to Captain</T>
                ) : (
                  <T>Create Captain</T>
                )}
              </DialogTitle>
              <DialogDescription>
                {promoteId && !profile ? (
                  <T>Give this thread a role and let it coordinate workers.</T>
                ) : (
                  <T>Define the role this Captain will play on your team.</T>
                )}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <DialogPanel>
          <form
            id={formId}
            className="space-y-4"
            onSubmit={submit}
            onKeyDown={(event) => {
              if (
                event.key !== "Enter" ||
                (!event.metaKey && !event.ctrlKey) ||
                event.nativeEvent.isComposing
              )
                return;
              event.preventDefault();
              event.currentTarget.requestSubmit();
            }}
          >
            {creating ? (
              <fieldset className="min-w-0" disabled={saving}>
                <legend className="mb-1.5 text-sm font-medium">
                  <T>Start from a role</T>
                </legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {rolePresets.map((preset) => {
                    const selected =
                      avatar === preset.avatar &&
                      name === preset.name &&
                      mission === preset.mission;
                    return (
                      <button
                        key={preset.avatar}
                        type="button"
                        aria-pressed={selected}
                        className="flex min-w-0 flex-col items-start gap-1 rounded-lg border border-border bg-muted/35 px-2.5 py-2 text-start transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-pressed:border-ring/75 aria-pressed:bg-accent"
                        onClick={() => {
                          setAvatar(preset.avatar);
                          setName(preset.name);
                          setMission(preset.mission);
                        }}
                      >
                        <span className="flex items-center gap-1.5">
                          <span aria-hidden>
                            <CaptainAvatar avatar={preset.avatar} size={25} />
                          </span>
                          <span className="text-sm font-semibold">{preset.name}</span>
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {messages(preset.role)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ) : (
              <fieldset className="min-w-0" disabled={saving}>
                <legend className="mb-1.5 text-sm font-medium">
                  <T>Portrait</T>
                </legend>
                <div className="flex flex-wrap gap-2">
                  {avatarIds.map((id) => (
                    <label
                      key={id}
                      className="relative flex size-10 cursor-pointer items-center justify-center rounded-lg border border-border bg-muted/35 transition-colors hover:bg-accent has-checked:border-ring/75 has-checked:bg-accent has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring"
                    >
                      <input
                        type="radio"
                        name={`${formId}-portrait`}
                        className="sr-only"
                        aria-label={gt`Portrait: ${{ portrait: rolePresets.find((preset) => preset.avatar === id)?.name ?? id }}`}
                        checked={avatar === id}
                        onChange={() => setAvatar(id)}
                      />
                      <span aria-hidden>
                        <CaptainAvatar avatar={id} size={31} />
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            <div className="grid gap-1.5">
              <Label htmlFor={`${formId}-name`}>
                <T>Name</T>
              </Label>
              <Input
                id={`${formId}-name`}
                value={name}
                onChange={(event) => setName(event.currentTarget.value)}
                maxLength={60}
                autoComplete="off"
                required
                disabled={saving}
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor={`${formId}-mission`}>
                <T>Role instructions</T>
              </Label>
              <Textarea
                id={`${formId}-mission`}
                value={mission}
                onChange={(event) => setMission(event.currentTarget.value)}
                placeholder={gt`What should this Captain own, delegate, and verify?`}
                rows={3}
                maxLength={4000}
                required={creating}
                disabled={saving}
              />
            </div>

            {creating ? (
              <div className="grid grid-cols-2 items-start gap-x-3 gap-y-3 sm:grid-cols-3">
                <div className="col-span-2 grid min-w-0 gap-1.5 sm:col-span-1">
                  <Label htmlFor={`${formId}-project`}>
                    <T>Project</T>
                  </Label>
                  <Select
                    value={launch.project?.id ?? null}
                    onValueChange={(value) => {
                      launch.setProjectId(value);
                      launch.setChosenModel(null);
                    }}
                    disabled={saving || launch.projects.length === 0}
                  >
                    <SelectTrigger id={`${formId}-project`}>
                      <SelectValue placeholder={gt`Choose project`}>
                        {launch.project?.title}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {launch.projects.map((project) => (
                        <SelectItem key={project.id} value={project.id} label={project.title}>
                          <span className="block truncate" dir="auto">
                            {project.title}
                          </span>
                          {launch.projects.some(
                            (other) => other.id !== project.id && other.title === project.title,
                          ) ? (
                            <span
                              className="block max-w-60 truncate text-xs text-muted-foreground"
                              dir="auto"
                            >
                              {project.workspaceRoot}
                            </span>
                          ) : null}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </div>

                <div
                  className="grid min-w-0 gap-1.5"
                  role="group"
                  aria-labelledby={`${formId}-model`}
                >
                  <span id={`${formId}-model`} className="text-base/4.5 sm:text-sm/4 font-medium">
                    <T>Model</T>
                  </span>
                  <ProviderModelPicker
                    environmentId={environmentId}
                    workspaceCwd={launch.project?.workspaceRoot ?? null}
                    activeInstanceId={shownModel.instanceId}
                    model={shownModel.model}
                    lockedProvider={null}
                    instanceEntries={launch.entries}
                    modelOptionsByInstance={launch.optionsByInstance}
                    size="sm"
                    triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                    disabled={saving || !launch.project}
                    onInstanceModelChange={(instanceId, model) =>
                      launch.setChosenModel(createModelSelection(instanceId, model))
                    }
                  />
                </div>

                <div className="grid min-w-0 gap-1.5">
                  <Label htmlFor={`${formId}-runtime`}>
                    <T>Permissions</T>
                  </Label>
                  <Select
                    value={launch.runtimeOption?.mode ?? null}
                    onValueChange={launch.setRuntimeMode}
                    disabled={saving || !launch.model}
                  >
                    <SelectTrigger id={`${formId}-runtime`}>
                      <SelectValue placeholder={gt`Choose permissions`}>
                        {launch.runtimeOption?.label}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {launch.runtimeOptions.map((option) => (
                        <SelectItem
                          key={option.mode}
                          value={option.mode}
                          label={option.label}
                          disabled={Boolean(option.disabledReason)}
                        >
                          <span className="flex items-center gap-2">
                            <option.icon />
                            {option.label}
                          </span>
                          <span className="block max-w-60 text-xs text-muted-foreground">
                            {option.disabledReason ?? option.description}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </div>

                {!canLaunch && (
                  <p className="col-span-full text-xs text-muted-foreground">
                    {!launch.project ? (
                      <T>Add or choose a project on this environment to create a Captain.</T>
                    ) : !launch.model ? (
                      <T>Choose an available model for this project.</T>
                    ) : (
                      <T>This model has no available permission modes for the selected project.</T>
                    )}
                  </p>
                )}
              </div>
            ) : null}

            <div className="border-t border-border pt-2">
              <Collapsible defaultOpen={Boolean(profile)}>
                <CollapsibleTrigger
                  className="group"
                  render={<Button size="sm" variant="ghost" type="button" />}
                  disabled={saving}
                >
                  <SlidersHorizontalIcon aria-hidden />
                  <T>Advanced</T>
                  <ChevronDownIcon
                    aria-hidden
                    className="transition-transform group-data-panel-open:rotate-180 motion-reduce:transition-none"
                  />
                </CollapsibleTrigger>
                <CollapsiblePanel animate={false}>
                  <div className="grid gap-3 pt-3 pb-1">
                    <div className="grid gap-1.5">
                      <Label htmlFor={`${formId}-memory`}>
                        <T>Persistent memory</T>
                      </Label>
                      <Textarea
                        id={`${formId}-memory`}
                        value={memory}
                        onChange={(event) => setMemory(event.currentTarget.value)}
                        placeholder={gt`Add notes this Captain should keep across runs.`}
                        rows={2}
                        maxLength={8000}
                        disabled={saving}
                      />
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-3">
                      <div className="grid min-w-0 gap-1.5">
                        <Label htmlFor={`${formId}-isolation`}>
                          <T>Worker workspace</T>
                        </Label>
                        <Select
                          value={isolation}
                          onValueChange={(value) => {
                            if (value) setIsolation(value);
                          }}
                          disabled={saving}
                        >
                          <SelectTrigger id={`${formId}-isolation`}>
                            <SelectValue>
                              {isolation === "shared"
                                ? gt`Shared checkout`
                                : gt`Separate worktrees`}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectPopup>
                            <SelectItem value="shared">
                              <T>Shared checkout</T>
                            </SelectItem>
                            <SelectItem value="worktree">
                              <T>Separate worktrees</T>
                            </SelectItem>
                          </SelectPopup>
                        </Select>
                      </div>
                      <div className="grid gap-1.5">
                        <Label htmlFor={`${formId}-workers`}>
                          <T>Max workers</T>
                        </Label>
                        <Input
                          id={`${formId}-workers`}
                          type="number"
                          min={1}
                          max={12}
                          step={1}
                          required
                          value={maxWorkers}
                          onChange={(event) => setMaxWorkers(event.currentTarget.value)}
                          disabled={saving}
                        />
                      </div>
                    </div>
                  </div>
                </CollapsiblePanel>
              </Collapsible>
            </div>
          </form>
        </DialogPanel>
        <DialogFooter className="flex-wrap max-sm:flex-row max-sm:justify-end">
          {error ? (
            <p role="alert" className="w-full wrap-anywhere text-sm text-destructive-foreground">
              {error}
            </p>
          ) : null}
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            <T>Cancel</T>
          </Button>
          <Button type="submit" form={formId} disabled={!canSave || saving} aria-busy={saving}>
            {saving ? (
              <T>Saving…</T>
            ) : profile ? (
              <T>Save changes</T>
            ) : promoteId ? (
              <T>Promote thread</T>
            ) : (
              <T>Create Captain</T>
            )}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
