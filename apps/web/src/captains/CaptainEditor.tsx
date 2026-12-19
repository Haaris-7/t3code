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
import { CheckIcon, ChevronDownIcon, SlidersHorizontalIcon } from "lucide-react";
import { type FormEvent, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { ProviderModelPicker } from "~/components/chat/ProviderModelPicker";
import {
  resolveCompatibleRuntimeMode,
  resolveRuntimeModeOptions,
} from "~/components/chat/runtimeModeConfig";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME } from "~/components/settings/settingsLayout";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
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
import { useCaptainActions, useCaptainProfiles } from "./useCaptainActions";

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

type RolePreset = (typeof rolePresets)[number];

function availablePresetName(name: string, profiles: readonly CaptainProfile[]) {
  const names = new Set(profiles.map((profile) => profile.name.trim().toLowerCase()));
  const normalizedName = name.toLowerCase();
  if (!names.has(normalizedName)) return name;

  let number = 2;
  while (names.has(`${normalizedName} ${number}`)) number += 1;
  return `${name} ${number}`;
}

function useProfileEdit<T extends string>(saved: T | undefined) {
  const [edit, setEdit] = useState<{ original: T | undefined; value: T } | null>(null);
  const change = (value: T | null) => {
    setEdit((previous) => {
      if (value === null || value === saved) return null;
      const original = previous === null || previous.value === saved ? saved : previous.original;
      return { original, value };
    });
  };
  const conflict = edit !== null && edit.original !== saved && edit.value !== saved;
  return [edit?.value ?? null, change, conflict] as const;
}

function CaptainRolePresets({
  selected,
  disabled,
  onSelect,
}: {
  selected: RolePreset | null;
  disabled: boolean;
  onSelect: (preset: RolePreset | null) => void;
}) {
  const messages = useMessages();
  const legendId = useId();

  return (
    <div className="grid gap-2" role="group" aria-labelledby={legendId}>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h3 id={legendId} className="text-sm font-medium">
          <T>Role template</T>
        </h3>
        <Button
          type="button"
          size="sm-multiline"
          variant={selected === null ? "secondary" : "ghost"}
          aria-pressed={selected === null}
          onClick={() => onSelect(null)}
          disabled={disabled}
        >
          {selected === null && <CheckIcon aria-hidden />}
          <T>Write my own</T>
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2 max-[350px]:grid-cols-1">
        {rolePresets.map((preset) => (
          <button
            key={preset.avatar}
            type="button"
            aria-pressed={selected === preset}
            disabled={disabled}
            className="flex min-h-14 min-w-0 items-center gap-2.5 rounded-lg border border-border bg-muted/35 px-2.5 py-2 text-start transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-64 aria-pressed:border-ring/75 aria-pressed:bg-accent"
            onClick={() => onSelect(preset)}
          >
            <CaptainAvatar avatar={preset.avatar} size={28} />
            <span className="grid min-w-0 flex-1 gap-0.5 wrap-anywhere">
              <span className="text-sm leading-tight font-medium">{messages(preset.role)}</span>
              <span className="flex items-center gap-1.5 text-xs leading-tight text-muted-foreground">
                {preset.name}
                {selected === preset && <CheckIcon aria-hidden className="size-3 shrink-0" />}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function CaptainPortraitPicker({
  name,
  avatar,
  disabled,
  onChange,
}: {
  name: string;
  avatar: string;
  disabled: boolean;
  onChange: (avatar: string) => void;
}) {
  const gt = useGT();

  return (
    <fieldset className="min-w-0" disabled={disabled}>
      <legend className="mb-1.5 text-base/4.5 font-medium sm:text-sm/4">
        <T>Portrait</T>
      </legend>
      <div className="flex flex-wrap gap-1.5">
        {rolePresets.map((preset) => (
          <label
            key={preset.avatar}
            className="relative flex size-10 cursor-pointer items-center justify-center rounded-lg border border-border bg-muted/35 transition-colors hover:bg-accent has-checked:border-ring/75 has-checked:bg-accent has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring"
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              aria-label={gt`Portrait: ${{ portrait: preset.name }}`}
              checked={avatar === preset.avatar}
              onChange={() => onChange(preset.avatar)}
            />
            <CaptainAvatar avatar={preset.avatar} size={28} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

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
  const preferredRuntimeMode = chosenRuntimeMode ?? projectSettings.defaultRuntimeMode;
  const { modes } = resolveCompatibleRuntimeMode(
    preferredRuntimeMode,
    modelEntry?.snapshot.supportedRuntimeModes,
  );
  const runtimeOptions = resolveRuntimeModeOptions(modes, managedPolicy, messages, runtimeLimits);
  const runtimeOption =
    runtimeOptions.find(
      (option) => option.mode === preferredRuntimeMode && !option.disabledReason,
    ) ??
    (chosenRuntimeMode === null
      ? runtimeOptions.find(
          (option) => option.mode === "approval-required" && !option.disabledReason,
        )
      : undefined);

  return {
    projects,
    project,
    projectId,
    setProjectId,
    model,
    chosenModel,
    setChosenModel,
    entries,
    optionsByInstance,
    runtimeOption,
    runtimeOptions,
    chosenRuntimeMode,
    setRuntimeMode,
  };
}

export function CaptainEditor(props: CaptainEditorProps) {
  const target = props.profile?.threadId ?? props.promoteId ?? "new";
  return <CaptainEditorForm key={`${props.environmentId}/${target}`} {...props} />;
}

function CaptainEditorForm({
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
  const profiles = useCaptainProfiles(environmentId);
  const latest = profile && profiles.find((candidate) => candidate.threadId === threadId);
  const savedProfile = latest ?? profile;
  const promotedTitle = useQuietThreadShellSelector(
    promoteId ? scopeThreadRef(environmentId, promoteId) : null,
    (thread) => thread?.title,
  );
  const startingPreset = creating
    ? (rolePresets.find((preset) => preset.avatar === initialAvatar) ?? null)
    : null;
  const defaultAvatar = savedProfile?.avatar ?? initialAvatar ?? avatarIds[0];
  const defaultMission = savedProfile?.mission ?? startingPreset?.mission ?? "";
  const defaultMemory = savedProfile?.memory ?? "";
  const defaultIsolation = savedProfile?.isolation ?? "shared";
  const defaultMaxWorkers = String(savedProfile?.maxWorkers ?? 4);
  const [preset, setPreset] = useState<RolePreset | null>(startingPreset);
  const [avatarOverride, setAvatar, avatarConflict] = useProfileEdit(savedProfile?.avatar);
  const [nameOverride, setName, nameConflict] = useProfileEdit(savedProfile?.name);
  const [missionOverride, setMission, missionConflict] = useProfileEdit(savedProfile?.mission);
  const [memoryOverride, setMemory, memoryConflict] = useProfileEdit(savedProfile?.memory);
  const [isolationOverride, setIsolation, isolationConflict] = useProfileEdit(
    savedProfile?.isolation,
  );
  const [workersOverride, setMaxWorkers, workersConflict] = useProfileEdit(
    savedProfile?.maxWorkers.toString(),
  );
  const removed = profile !== undefined && latest === undefined;
  const conflict =
    avatarConflict ||
    nameConflict ||
    missionConflict ||
    memoryConflict ||
    isolationConflict ||
    workersConflict;
  const [advancedOpen, setAdvancedOpen] = useState(Boolean(profile));
  const [submitted, setSubmitted] = useState(false);
  const [confirmation, setConfirmation] = useState<"discard" | RolePreset | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const launch = useCaptainLaunch(environmentId, creating);
  const originalName = savedProfile?.name ?? promotedTitle?.slice(0, 60) ?? "";
  const initialName = startingPreset
    ? availablePresetName(startingPreset.name, profiles)
    : originalName;
  const name = nameOverride ?? (preset ? availablePresetName(preset.name, profiles) : originalName);
  const avatar = avatarOverride ?? preset?.avatar ?? defaultAvatar;
  const visibleAvatar = avatarIds.find((id) => id === avatar) ?? avatarIds[0];
  const mission = missionOverride ?? defaultMission;
  const memory = memoryOverride ?? defaultMemory;
  const isolation = isolationOverride ?? defaultIsolation;
  const maxWorkers = workersOverride ?? defaultMaxWorkers;
  const dirty =
    name !== initialName ||
    avatar !== defaultAvatar ||
    mission !== defaultMission ||
    memory !== defaultMemory ||
    isolation !== defaultIsolation ||
    maxWorkers !== defaultMaxWorkers ||
    launch.projectId !== null ||
    launch.chosenModel !== null ||
    launch.chosenRuntimeMode !== null;
  const workerLimit = Number(maxWorkers);
  const nameError = name.trim() ? null : gt`Enter a name for the Captain.`;
  const missionError =
    !profile && !mission.trim() ? gt`Describe the work this Captain should handle.` : null;
  const workersError =
    !Number.isInteger(workerLimit) || workerLimit < 1 || workerLimit > 12
      ? gt`Enter a whole number from 1 to 12.`
      : null;
  const hasRuntimeOptions = launch.runtimeOptions.some((option) => !option.disabledReason);
  const launchIssue = !creating
    ? null
    : !launch.project
      ? {
          field: "launch-issue",
          message: gt`Add or choose a project on this environment to create a Captain.`,
        }
      : !launch.model
        ? { field: "model-picker", message: gt`Choose an available model for this project.` }
        : !launch.runtimeOption
          ? {
              field: hasRuntimeOptions ? "runtime" : "launch-issue",
              message: hasRuntimeOptions
                ? gt`Choose permissions available for this model and project.`
                : gt`Choose a different model or project to use an available permission mode.`,
            }
          : null;
  const invalidField = nameError
    ? "name"
    : missionError
      ? "mission"
      : (launchIssue?.field ?? (workersError ? "workers" : null));

  function choosePreset(next: RolePreset | null) {
    if (next === preset) return;
    if (next && mission.trim() && mission !== (preset?.mission ?? "") && mission !== next.mission) {
      setConfirmation(next);
      return;
    }
    if (next || mission === preset?.mission) setMission(next?.mission ?? "");
    setPreset(next);
  }

  function requestClose() {
    if (savingRef.current || confirmation) return;
    if (dirty) setConfirmation("discard");
    else onClose();
  }

  function reloadProfile() {
    if (avatarConflict) setAvatar(null);
    if (nameConflict) setName(null);
    if (missionConflict) setMission(null);
    if (memoryConflict) setMemory(null);
    if (isolationConflict) setIsolation(null);
    if (workersConflict) setMaxWorkers(null);
    setError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current || confirmation || removed || conflict) return;
    if (invalidField) {
      const form = event.currentTarget;
      flushSync(() => {
        setSubmitted(true);
        setError(null);
        if (invalidField === "workers") setAdvancedOpen(true);
      });
      const target = form.ownerDocument.getElementById(`${formId}-${invalidField}`);
      const picker = invalidField === "model-picker" ? target?.querySelector("button") : null;
      (picker ?? target)?.focus();
      return;
    }

    const draft = {
      avatar,
      name: name.trim(),
      mission: missionOverride === null && savedProfile ? mission : mission.trim(),
      memory,
      isolation,
      maxWorkers: workerLimit,
      enabled: savedProfile?.enabled ?? true,
    };
    const { project, model, runtimeOption } = launch;

    savingRef.current = true;
    setSaving(true);
    setError(null);
    let savedThreadId: ThreadId | undefined;
    try {
      if (threadId !== undefined) {
        await actions.save(environmentId, { ...draft, threadId }, latest ?? null);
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
      onOpenChange={(open, details) => {
        if (!open) {
          details.cancel();
          requestClose();
        }
      }}
    >
      <DialogPopup className="sm:max-w-[40rem]" showCloseButton={!saving}>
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
                {profile ? (
                  <T>Update what this Captain handles and remembers across runs.</T>
                ) : promoteId ? (
                  <T>Keep the conversation and give this thread a lasting role.</T>
                ) : (
                  <T>Set up a persistent assistant to coordinate work in a project.</T>
                )}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <DialogPanel>
          <form
            id={formId}
            className="space-y-5"
            noValidate
            onSubmit={submit}
            onKeyDown={(event) => {
              if (
                event.key !== "Enter" ||
                (!event.metaKey && !event.ctrlKey) ||
                event.nativeEvent.isComposing ||
                event.defaultPrevented
              )
                return;
              event.preventDefault();
              event.currentTarget.requestSubmit();
            }}
          >
            {creating && (
              <CaptainRolePresets selected={preset} onSelect={choosePreset} disabled={saving} />
            )}

            <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div className="grid min-w-0 gap-1.5">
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
                  aria-invalid={submitted && Boolean(nameError)}
                  aria-describedby={submitted && nameError ? `${formId}-name-error` : undefined}
                  disabled={saving}
                />
                {submitted && nameError && (
                  <p id={`${formId}-name-error`} className="text-sm text-destructive-foreground">
                    {nameError}
                  </p>
                )}
              </div>
              <CaptainPortraitPicker
                name={`${formId}-portrait`}
                avatar={visibleAvatar}
                onChange={setAvatar}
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
                required={!profile}
                aria-invalid={submitted && Boolean(missionError)}
                aria-describedby={submitted && missionError ? `${formId}-mission-error` : undefined}
                disabled={saving}
              />
              {submitted && missionError && (
                <p id={`${formId}-mission-error`} className="text-sm text-destructive-foreground">
                  {missionError}
                </p>
              )}
            </div>

            {creating ? (
              <div className="grid grid-cols-2 items-start gap-3 border-t border-border pt-4 max-[350px]:grid-cols-1 sm:grid-cols-3">
                <div className="col-span-full grid min-w-0 gap-1.5 sm:col-span-1">
                  <Label htmlFor={`${formId}-project`}>
                    <T>Project</T>
                  </Label>
                  <Select
                    value={launch.project?.id ?? null}
                    onValueChange={launch.setProjectId}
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
                  id={`${formId}-model-picker`}
                  className="grid min-w-0 gap-1.5"
                  role="group"
                  aria-labelledby={`${formId}-model`}
                  aria-describedby={
                    launchIssue?.field === "model-picker" ? `${formId}-launch-issue` : undefined
                  }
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
                    {...(!launch.model ? { triggerLabel: gt`Choose model` } : {})}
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
                    <SelectTrigger
                      id={`${formId}-runtime`}
                      aria-invalid={submitted && launchIssue?.field === "runtime"}
                      aria-describedby={
                        launchIssue?.field === "runtime" ? `${formId}-launch-issue` : undefined
                      }
                    >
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
                          <span className="flex items-center gap-2 wrap-anywhere">
                            <option.icon aria-hidden />
                            {option.label}
                          </span>
                          <span className="block max-w-60 text-xs wrap-anywhere text-muted-foreground">
                            {option.disabledReason ?? option.description}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </div>

                {launchIssue && (
                  <p
                    id={`${formId}-launch-issue`}
                    tabIndex={-1}
                    className={
                      submitted
                        ? "col-span-full text-sm text-destructive-foreground"
                        : "col-span-full text-sm text-muted-foreground"
                    }
                  >
                    {launchIssue.message}
                  </p>
                )}
              </div>
            ) : null}

            <div className="border-t border-border pt-2">
              <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
                <CollapsibleTrigger
                  className="group"
                  render={<Button size="sm-multiline" variant="ghost" type="button" />}
                  disabled={saving}
                >
                  <SlidersHorizontalIcon aria-hidden />
                  <T>Memory and worker settings</T>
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
                    <div className="grid items-start gap-3 sm:grid-cols-2">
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
                          aria-invalid={submitted && Boolean(workersError)}
                          aria-describedby={
                            submitted && workersError ? `${formId}-workers-error` : undefined
                          }
                          disabled={saving}
                        />
                        {submitted && workersError && (
                          <p
                            id={`${formId}-workers-error`}
                            className="text-sm text-destructive-foreground"
                          >
                            {workersError}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </CollapsiblePanel>
              </Collapsible>
            </div>
          </form>
        </DialogPanel>
        <DialogFooter className="flex-row flex-wrap items-center justify-end">
          {!saving && (removed || conflict) ? (
            <div role="alert" className="flex w-full flex-wrap items-center gap-2 text-sm">
              <p className="min-w-48 flex-1 text-warning-foreground">
                {removed
                  ? gt`This Captain was removed. Copy any edits you want to keep before closing.`
                  : gt`This Captain changed elsewhere. Copy any edits you want to keep before reloading.`}
              </p>
              {!removed && (
                <Button type="button" variant="outline" onClick={reloadProfile}>
                  <T>Reload</T>
                </Button>
              )}
            </div>
          ) : error ? (
            <p role="alert" className="w-full wrap-anywhere text-sm text-destructive-foreground">
              {error}
            </p>
          ) : null}
          <p
            role="status"
            className="me-auto text-xs text-muted-foreground max-sm:w-full empty:sr-only"
          >
            {dirty && <T>Unsaved changes</T>}
          </p>
          <Button
            type="button"
            size="multiline"
            variant="outline"
            onClick={requestClose}
            disabled={saving}
          >
            <T>Cancel</T>
          </Button>
          <Button
            type="submit"
            size="multiline"
            form={formId}
            disabled={saving || removed || conflict}
            aria-busy={saving}
          >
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
        <AlertDialog
          open={confirmation !== null}
          onOpenChange={(open) => {
            if (!open) setConfirmation(null);
          }}
        >
          <AlertDialogPopup>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {confirmation === "discard" ? (
                  <T>Discard unsaved changes?</T>
                ) : (
                  <T>Replace role instructions?</T>
                )}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {confirmation === "discard" ? (
                  <T>Closing the editor will discard this draft.</T>
                ) : (
                  <T>The new template will replace the role instructions you wrote.</T>
                )}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogClose render={<Button variant="outline" size="multiline" />}>
                <T>Keep editing</T>
              </AlertDialogClose>
              <Button
                size="multiline"
                variant="destructive"
                onClick={() => {
                  setConfirmation(null);
                  if (confirmation === "discard") {
                    onClose();
                  } else if (confirmation) {
                    setPreset(confirmation);
                    setMission(confirmation.mission);
                  }
                }}
              >
                {confirmation === "discard" ? <T>Discard draft</T> : <T>Replace instructions</T>}
              </Button>
            </AlertDialogFooter>
          </AlertDialogPopup>
        </AlertDialog>
      </DialogPopup>
    </Dialog>
  );
}
