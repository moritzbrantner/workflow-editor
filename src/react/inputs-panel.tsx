import { useId, useState } from "react";

import { Button, Input } from "@moritzbrantner/ui";

import {
  getWorkflowEditorInputDeclarations,
  resolveWorkflowEditorInputValues,
  validateWorkflowEditorInputValues,
  workflowEditorPortTypeSource,
  type WorkflowEditorDocument,
  type WorkflowEditorInputProfile,
  type WorkflowEditorTypeDefinition,
  type WorkflowExecutionArtifact,
} from "../core";
import { createWorkflowEditorTypeResolver } from "../core-type-resolver";
import { findWorkflowEditorArtifactPortMismatch } from "../core-workflow-outputs";

/** Host wiring for named input profiles (#115); profiles live on the library entry. */
export type WorkflowWorkbenchInputProfiles = {
  profiles: readonly WorkflowEditorInputProfile[];
  onChange: (profiles: WorkflowEditorInputProfile[]) => void;
  /**
   * A connected host's Run/Test seam; it receives validated values with defaults filled in. A
   * returned promise is awaited: its text (for example the started run) is shown as the status and
   * a rejection as an error.
   */
  onRun?: (
    values: Record<string, unknown>,
    profile: WorkflowEditorInputProfile | undefined,
  ) => void | Promise<string | void>;
  /**
   * A connected host's Test seam (Decision Atlas 5.17): the same validated values, plus the test
   * mode and an optional exact worker count. `simulated` must run the compiled workflow through
   * the host's Workflow Runner with registered mock external operations; `real` uses the actual
   * services. A test never activates or fires triggers. A returned promise is awaited like
   * `onRun`'s. Without it the Test section says that no runner is connected.
   */
  onTest?: (
    values: Record<string, unknown>,
    profile: WorkflowEditorInputProfile | undefined,
    options: WorkflowWorkbenchTestRunOptions,
  ) => void | Promise<string | void>;
};

/** How a test run executes: isolated with mock external operations, or real and connected. */
export type WorkflowWorkbenchTestRunMode = "simulated" | "real";

/** The Test section's choices, passed to `onTest`. */
export type WorkflowWorkbenchTestRunOptions = {
  mode: WorkflowWorkbenchTestRunMode;
  /** Exact concurrent worker limit for this run (Runner TECH-012); the runner default if absent. */
  maxWorkers?: number;
};

function draftOf(value: unknown) {
  return value === undefined ? "" : typeof value === "string" ? value : JSON.stringify(value);
}

/** Text drafts become strings for string inputs and JSON for everything else. */
function parseDraft(draft: string, typeSource: string): unknown {
  if (draft.trim() === "") return undefined;
  if (typeSource === "string") return draft;
  try {
    return JSON.parse(draft) as unknown;
  } catch {
    return draft;
  }
}

let profileCounter = 0;

/**
 * The generated input form and named profiles, shown in document settings next to triggers.
 * Profile values never enter the document or its compiled workflow.
 */
export function WorkflowInputsPanel({
  document,
  typeDefinitions,
  readOnly,
  inputProfiles,
  artifacts = [],
}: {
  document: WorkflowEditorDocument<unknown, unknown>;
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
  readOnly: boolean;
  inputProfiles?: WorkflowWorkbenchInputProfiles;
  /** Host-retained run artifacts that can be chosen as input values (#102). */
  artifacts?: readonly WorkflowExecutionArtifact[];
}) {
  const declarations = getWorkflowEditorInputDeclarations(document);
  const profiles = inputProfiles?.profiles ?? [];
  const [profileId, setProfileId] = useState(profiles[0]?.id ?? "");
  const selected = profiles.find((profile) => profile.id === profileId);
  const [drafts, setDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      declarations.map((input) => [input.id, draftOf(selected?.values[input.id])]),
    ),
  );
  const [name, setName] = useState(selected?.name ?? "");
  const [running, setRunning] = useState(false);
  const [runStatus, setRunStatus] = useState<{ error: boolean; text: string } | null>(null);

  if (declarations.length === 0) {
    return (
      <section aria-label="Inputs" className="grid gap-1 border-t p-4 text-sm">
        <h3 className="text-sm font-semibold">Inputs</h3>
        <p className="text-xs text-muted-foreground">
          Add output ports to a Start node to declare typed workflow inputs.
        </p>
        {inputProfiles ? (
          <WorkflowTestRunControls
            disabled={false}
            onTest={
              inputProfiles.onTest
                ? (options) => inputProfiles.onTest?.({}, undefined, options)
                : undefined
            }
          />
        ) : null}
      </section>
    );
  }

  const values = Object.fromEntries(
    declarations.flatMap((input) => {
      const value = parseDraft(drafts[input.id] ?? "", workflowEditorPortTypeSource(input.type));
      return value === undefined ? [] : [[input.id, value]];
    }),
  );
  const diagnostics = validateWorkflowEditorInputValues(document, values, { typeDefinitions });
  const resolver = artifacts.length
    ? createWorkflowEditorTypeResolver(typeDefinitions, document.typeDeclarations)
    : undefined;
  const choose = (id: string) => {
    const profile = profiles.find((candidate) => candidate.id === id);
    setProfileId(id);
    setName(profile?.name ?? "");
    setDrafts(
      Object.fromEntries(
        declarations.map((input) => [input.id, draftOf(profile?.values[input.id])]),
      ),
    );
  };
  const save = () => {
    if (!inputProfiles) return;
    const id = selected?.id ?? `profile-${Date.now().toString(36)}-${(profileCounter += 1)}`;
    const profile = { id, name: name.trim() || "Untitled profile", values };
    inputProfiles.onChange(
      selected
        ? profiles.map((candidate) => (candidate.id === id ? profile : candidate))
        : [...profiles, profile],
    );
    setProfileId(id);
  };

  return (
    <section aria-label="Inputs" className="grid gap-2 border-t p-4 text-sm">
      <h3 className="text-sm font-semibold">Inputs</h3>
      {inputProfiles ? (
        <select
          aria-label="Input profile"
          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
          value={profileId}
          onChange={(event) => choose(event.target.value)}
        >
          <option value="">New profile</option>
          {profiles.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.name}
            </option>
          ))}
        </select>
      ) : null}
      {declarations.map((input) => {
        const message = diagnostics.find((diagnostic) => diagnostic.inputId === input.id)?.message;
        return (
          <label key={`${input.nodeId}:${input.id}`} className="grid gap-1 text-xs">
            <span>
              {input.label}
              {input.required ? " *" : ""}{" "}
              <code className="text-muted-foreground">
                {workflowEditorPortTypeSource(input.type)}
              </code>
            </span>
            <Input
              aria-label={`Input ${input.label}`}
              placeholder={
                input.defaultValue === undefined ? "" : `Default: ${draftOf(input.defaultValue)}`
              }
              value={drafts[input.id] ?? ""}
              disabled={readOnly}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setDrafts((current) => ({ ...current, [input.id]: value }));
              }}
            />
            {resolver ? (
              <select
                aria-label={`Use artifact for ${input.label}`}
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                value=""
                disabled={readOnly}
                onChange={(event) => {
                  const artifact = artifacts.find(
                    (candidate) => candidate.artifactId === event.currentTarget.value,
                  );
                  if (artifact) {
                    setDrafts((current) => ({
                      ...current,
                      [input.id]: JSON.stringify(artifact),
                    }));
                  }
                }}
              >
                <option value="">Use a run artifact…</option>
                {artifacts.map((artifact) => {
                  const mismatch = findWorkflowEditorArtifactPortMismatch(
                    resolver,
                    artifact,
                    input,
                  );
                  return (
                    <option
                      key={artifact.artifactId}
                      value={artifact.artifactId}
                      disabled={!!mismatch}
                      title={mismatch}
                    >
                      {`${artifact.name ?? artifact.artifactId} · ${artifact.mediaType}${artifact.provenance.simulated ? " · simulated" : ""}${mismatch ? " (incompatible)" : ""}`}
                    </option>
                  );
                })}
              </select>
            ) : null}
            {message ? (
              <span role="alert" className="text-destructive">
                {message}
              </span>
            ) : null}
          </label>
        );
      })}
      {inputProfiles ? (
        <p className="text-xs text-muted-foreground">
          Profiles are saved as plain values with the library. Don't put secrets in them; pass a
          host reference such as a secret name instead.
        </p>
      ) : null}
      {inputProfiles ? (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="Profile name"
            className="h-8 w-40"
            value={name}
            placeholder="Profile name"
            disabled={readOnly}
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <Button type="button" size="sm" variant="outline" disabled={readOnly} onClick={save}>
            Save profile
          </Button>
          {selected ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={readOnly}
              onClick={() => {
                inputProfiles.onChange(profiles.filter((profile) => profile.id !== selected.id));
                choose("");
              }}
            >
              Delete profile
            </Button>
          ) : null}
        </div>
      ) : null}
      {inputProfiles?.onRun ? (
        <div className="grid gap-1">
          <Button
            type="button"
            size="sm"
            className="justify-self-start"
            disabled={diagnostics.length > 0 || running}
            onClick={async () => {
              setRunning(true);
              setRunStatus(null);
              try {
                const message = await inputProfiles.onRun?.(
                  resolveWorkflowEditorInputValues(document, values),
                  selected,
                );
                if (typeof message === "string") setRunStatus({ error: false, text: message });
              } catch (reason) {
                setRunStatus({
                  error: true,
                  text: reason instanceof Error ? reason.message : String(reason),
                });
              } finally {
                setRunning(false);
              }
            }}
          >
            {running ? "Starting run…" : "Run with these inputs"}
          </Button>
          {runStatus ? (
            <p
              role={runStatus.error ? "alert" : "status"}
              className={runStatus.error ? "text-xs text-destructive" : "text-xs"}
            >
              {runStatus.text}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          No workflow host is connected, so runs are unavailable; profiles are saved with the
          library.
        </p>
      )}
      {inputProfiles ? (
        <WorkflowTestRunControls
          disabled={diagnostics.length > 0}
          onTest={
            inputProfiles.onTest
              ? (options) =>
                  inputProfiles.onTest?.(
                    resolveWorkflowEditorInputValues(document, values),
                    selected,
                    options,
                  )
              : undefined
          }
        />
      ) : null}
    </section>
  );
}

const testModeLabels: Record<WorkflowWorkbenchTestRunMode, { title: string; detail: string }> = {
  simulated: {
    title: "Isolated",
    detail: "sample inputs and registered mock external operations; results are simulated.",
  },
  real: {
    title: "Real",
    detail: "the connected runner and the actual external services.",
  },
};

/** The worker count draft: empty means the runner default, otherwise a positive whole number. */
function parseWorkerCount(draft: string): { value?: number; error?: string } {
  const text = draft.trim();
  if (!text) return {};
  const value = Number(text);
  return /^\d+$/u.test(text) && Number.isSafeInteger(value) && value > 0
    ? { value }
    : { error: "Workers must be a positive whole number." };
}

/**
 * The Test section (Decision Atlas 5.17): choose isolated or real execution before launching,
 * optionally an exact worker count, and start one test run through the connected host. The
 * toolbar's Test command opens it. Without a host it says so and never claims a test ran.
 */
function WorkflowTestRunControls({
  disabled,
  onTest,
}: {
  /** The input values do not validate. */
  disabled: boolean;
  onTest?: (options: WorkflowWorkbenchTestRunOptions) => void | Promise<string | void>;
}) {
  const id = useId();
  const [mode, setMode] = useState<WorkflowWorkbenchTestRunMode>("simulated");
  const [workersDraft, setWorkersDraft] = useState("");
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(null);
  const workers = parseWorkerCount(workersDraft);
  const warningId = `${id}-real-warning`;

  return (
    <fieldset
      data-slot="workflow-test-run"
      aria-label="Test run"
      tabIndex={-1}
      className="mt-1 grid gap-2 rounded-md border p-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <legend className="px-1 text-xs font-semibold">Test</legend>
      {onTest ? (
        <>
          <div role="radiogroup" aria-label="Test mode" className="grid gap-1">
            {(["simulated", "real"] as const).map((value) => (
              <label key={value} className="flex items-start gap-2 text-xs">
                <input
                  type="radio"
                  name={`${id}-mode`}
                  value={value}
                  checked={mode === value}
                  className="mt-0.5"
                  onChange={() => {
                    setMode(value);
                    setStatus(null);
                  }}
                />
                <span>
                  <span className="font-medium">{testModeLabels[value].title}</span>
                  <span className="text-muted-foreground"> — {testModeLabels[value].detail}</span>
                </span>
              </label>
            ))}
          </div>
          {mode === "real" ? (
            <p
              id={warningId}
              data-slot="workflow-test-real-warning"
              className="text-xs font-medium text-amber-700 dark:text-amber-400"
            >
              A real test calls the connected services: it may cost money and change external
              systems.
            </p>
          ) : null}
          <label className="grid gap-1 text-xs">
            <span>Workers</span>
            <Input
              aria-label="Test workers"
              inputMode="numeric"
              className="h-8 w-32"
              placeholder="Runner default"
              value={workersDraft}
              onChange={(event) => setWorkersDraft(event.currentTarget.value)}
            />
            {workers.error ? (
              <span role="alert" className="text-destructive">
                {workers.error}
              </span>
            ) : null}
          </label>
          <Button
            type="button"
            size="sm"
            variant={mode === "real" ? "destructive" : "default"}
            className="justify-self-start"
            aria-describedby={mode === "real" ? warningId : undefined}
            disabled={disabled || running || Boolean(workers.error)}
            onClick={async () => {
              setRunning(true);
              setStatus(null);
              try {
                const message = await onTest({
                  mode,
                  ...(workers.value === undefined ? {} : { maxWorkers: workers.value }),
                });
                if (typeof message === "string") setStatus({ error: false, text: message });
              } catch (reason) {
                setStatus({
                  error: true,
                  text: reason instanceof Error ? reason.message : String(reason),
                });
              } finally {
                setRunning(false);
              }
            }}
          >
            {running
              ? "Starting test…"
              : mode === "simulated"
                ? "Run isolated test"
                : "Run real test"}
          </Button>
          <p className="text-xs text-muted-foreground">
            A test runs the version registered on the host and never activates or fires triggers.
          </p>
          {status ? (
            <p
              role={status.error ? "alert" : "status"}
              className={status.error ? "text-xs text-destructive" : "text-xs"}
            >
              {status.text}
            </p>
          ) : null}
        </>
      ) : (
        <p className="text-xs text-muted-foreground">
          No workflow runner is connected, so nothing is tested here. This editor validates and
          compiles the workflow; isolated and real tests need a connected host.
        </p>
      )}
    </fieldset>
  );
}
