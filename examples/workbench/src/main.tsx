import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import { Badge, Button, EditorToolbarButton, cn } from "@moritzbrantner/ui";
import { uiTheme as studioTheme } from "@moritzbrantner/ui/studio";
import { FileCode2Icon, SlidersHorizontalIcon } from "lucide-react";

import { compileWorkflowEditorDocument } from "@moritzbrantner/workflow-editor/compiler";
import {
  defaultWorkflowEditorBuiltInSettings,
  createWorkflowEditorLibraryReferenceResolver,
  createWorkflowEngineHttpResultsHost,
  createWorkflowEngineHttpRunHost,
  createWorkflowEngineHttpTriggerHost,
  WorkflowEditor,
  type WorkflowEditorDocument,
  type WorkflowEditorLibrary,
  type WorkflowEditorNodeTemplate,
  type WorkflowEditorTriggerStatus,
  type WorkflowExecutionArtifact,
  type WorkflowExecutionSnapshot,
  type WorkflowEngineHttpRunFollower,
  type WorkflowWorkbenchTestRunOptions,
  type WorkflowWorkbenchHumanTasks,
  type WorkflowWorkbenchPendingHumanTask,
} from "@moritzbrantner/workflow-editor";

import {
  loadSharedTemplates,
  loadWorkbenchSettings,
  settingsStorageKey,
  sharedTemplatesStorageKey,
  storageKey,
} from "./browser-storage";
import { CompilationPanel } from "./compilation-panel";
import { compileExample, type CompilationResult } from "./compile-example";
import { createExamplesLibrary } from "./example-library";
import {
  typeDefinitions,
  nodeTemplates,
  type ExampleNodeData,
  type ExampleDocument,
} from "./node-templates";
import { describeTestRun, latestTriggeredRunId, readExampleEngineHostConfig } from "./engine-host";
import {
  ShellPreferencesPanel,
  useWorkbenchSharedSettings,
  useStudioColorScheme,
  useWorkbenchShellBindings,
} from "./shell-preferences-panel";
import { readOnlySettingId, workbenchShellActions } from "./shell-preferences";
import "./styles.css";

function App() {
  const [resetToken, setResetToken] = useState(0);
  const [compilation, setCompilation] = useState<CompilationResult | null>(null);
  const [editorSettings, setEditorSettings] = useState(loadWorkbenchSettings);
  const [sharedTemplates, setSharedTemplates] = useState(loadSharedTemplates);
  const catalog = useMemo(() => [...nodeTemplates, ...sharedTemplates], [sharedTemplates]);
  const initialLibrary = useMemo(createExamplesLibrary, [resetToken]);
  // The latest library, so "Compile workflow" can resolve Workflow References (#95).
  const libraryRef = useRef<WorkflowEditorLibrary | null>(null);
  // Trigger activation needs a connected Workflow Engine host (#91); static Pages has none.
  const [engineHost] = useState(readExampleEngineHostConfig);
  // Run results and artifact downloads come from the same host (#102). The latest run a trigger
  // started is shown for its document; without a host nothing claims a run or a file.
  const resultsHost = useMemo(
    () => (engineHost ? createWorkflowEngineHttpResultsHost(engineHost) : undefined),
    [engineHost],
  );
  const [activeDocumentId, setActiveDocumentId] = useState<string>();
  const [runResults, setRunResults] = useState<Record<string, WorkflowExecutionSnapshot>>({});
  const [retainedArtifacts, setRetainedArtifacts] = useState<WorkflowExecutionArtifact[]>([]);
  const artifactAccess = useMemo(
    () => resultsHost?.artifactAccess(retainedArtifacts),
    [resultsHost, retainedArtifacts],
  );
  // Runs started from the Inputs panel, and their pending human tasks, come from the same host
  // (#105). The host persists each wait and resumes the same run once a person answers.
  const runHost = useMemo(
    () =>
      engineHost
        ? createWorkflowEngineHttpRunHost({
            ...engineHost,
            label: `Workflow Engine · ${new URL(engineHost.baseUrl).host}`,
          })
        : undefined,
    [engineHost],
  );
  const followers = useRef(new Map<string, WorkflowEngineHttpRunFollower>());
  const followedRuns = useRef(new Map<string, string>());
  const [pendingTasks, setPendingTasks] = useState<
    Record<string, WorkflowWorkbenchPendingHumanTask[]>
  >({});
  const [tasksError, setTasksError] = useState<string>();
  const followRun = useCallback(
    (documentId: string, runId: string, runDocument?: WorkflowEditorDocument<unknown, unknown>) => {
      if (!runHost) return;
      followers.current.get(documentId)?.stop();
      followedRuns.current.set(runId, documentId);
      followers.current.set(
        documentId,
        runHost.follow(runId, {
          onUpdate: ({ snapshot, tasks, finished }) => {
            setTasksError(undefined);
            // A test run names the design it ran, so edits after it mark connection values stale.
            setRunResults((current) => ({
              ...current,
              [documentId]: runDocument ? { ...snapshot, runDocument } : snapshot,
            }));
            setPendingTasks((current) => ({ ...current, [documentId]: tasks }));
            if (finished && resultsHost) {
              void resultsHost.listArtifacts().then(setRetainedArtifacts, () => {});
            }
          },
          onError: (error) => setTasksError(error instanceof Error ? error.message : String(error)),
        }),
      );
    },
    [runHost, resultsHost],
  );
  useEffect(() => {
    const active = followers.current;
    return () => {
      for (const follower of active.values()) follower.stop();
    };
  }, []);
  const humanTasks = useMemo<WorkflowWorkbenchHumanTasks | undefined>(
    () =>
      runHost
        ? {
            pending: (activeDocumentId && pendingTasks[activeDocumentId]) || [],
            respond: async (task, response) => {
              await runHost.respond(task, response);
              const documentId = followedRuns.current.get(task.runId);
              if (documentId) void followers.current.get(documentId)?.refresh();
            },
            ...(tasksError ? { error: tasksError } : {}),
          }
        : undefined,
    [runHost, activeDocumentId, pendingTasks, tasksError],
  );
  const onRunWorkflow = useMemo(
    () =>
      runHost
        ? async (
            values: Record<string, unknown>,
            _profile: unknown,
            { documentId }: { documentId: string },
          ) => {
            const started = await runHost.startRun({ documentId, input: values });
            followRun(documentId, started.runId);
            return `Started run ${started.runId} of ${started.workflowId} v${started.workflowVersion}, the version last activated on the host.`;
          }
        : undefined,
    [runHost, followRun],
  );
  // Activation and tests compile alike, so a test of an unchanged design reuses its version.
  const compileForHost = useCallback(
    (document: WorkflowEditorDocument<unknown, unknown>) =>
      compileWorkflowEditorDocument(document as WorkflowEditorDocument, {
        typeDefinitions,
        resolveWorkflowReference: createWorkflowEditorLibraryReferenceResolver(
          libraryRef.current ?? (initialLibrary as unknown as WorkflowEditorLibrary),
        ),
        nodeTemplates: catalog as readonly WorkflowEditorNodeTemplate<unknown>[],
        compositions: "expand",
      }),
    [catalog, initialLibrary],
  );
  // Isolated and real tests (#107, #271) register the open document and run that version through
  // the host's Workflow Runner, whose dispatcher swaps external operations for mocks when simulated.
  const onTestWorkflow = useMemo(
    () =>
      runHost
        ? async (
            values: Record<string, unknown>,
            _profile: unknown,
            options: WorkflowWorkbenchTestRunOptions,
            { documentId, document }: { documentId: string; document: ExampleDocument },
          ) => {
            const started = await runHost.startTestRun({
              documentId,
              workflow: compileForHost(document),
              input: values,
              ...options,
            });
            followRun(
              documentId,
              started.runId,
              document as WorkflowEditorDocument<unknown, unknown>,
            );
            return describeTestRun(started, options);
          }
        : undefined,
    [runHost, followRun, compileForHost],
  );
  const triggerActivation = useMemo(() => {
    if (!engineHost || !resultsHost) return undefined;
    const host = createWorkflowEngineHttpTriggerHost({
      ...engineHost,
      label: `Workflow Engine · ${new URL(engineHost.baseUrl).host}`,
      compile: compileForHost,
    });
    const showLatestRun = (
      documentId: string | undefined,
      statuses: readonly WorkflowEditorTriggerStatus[],
    ) => {
      const runId = latestTriggeredRunId(statuses);
      if (!documentId || !runId) return statuses;
      void Promise.all([resultsHost.snapshot(runId), resultsHost.listArtifacts()]).then(
        ([snapshot, artifacts]) => {
          setRunResults((current) => ({ ...current, [documentId]: snapshot }));
          setRetainedArtifacts(artifacts);
          // A triggered run that is still going, or waits for a person, is followed (#105).
          if (
            snapshot.state === "queued" ||
            snapshot.state === "running" ||
            snapshot.state === "waiting"
          ) {
            followRun(documentId, runId);
          }
        },
        // Results the host can no longer serve are not shown as if they were current.
        () =>
          setRunResults((current) => {
            const { [documentId]: _stale, ...rest } = current;
            return rest;
          }),
      );
      return statuses;
    };
    return {
      ...host,
      activate: async (request: Parameters<typeof host.activate>[0]) =>
        showLatestRun(request.documentId, await host.activate(request)),
      inspect: async (request: Parameters<typeof host.inspect>[0]) =>
        showLatestRun(request.documentId, await host.inspect(request)),
    };
  }, [engineHost, resultsHost, compileForHost, followRun]);
  const onLibraryChange = useCallback((library: WorkflowEditorLibrary<ExampleNodeData>) => {
    libraryRef.current = library as unknown as WorkflowEditorLibrary;
    setActiveDocumentId(library.activeDocumentId ?? undefined);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(settingsStorageKey, JSON.stringify(editorSettings));
    } catch {
      // Keep host settings usable when local storage is unavailable.
    }
  }, [editorSettings]);

  // Shared settings and input bindings (#191): one canvas preference and a few shell commands.
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [shellStatus, setShellStatus] = useState("");
  const [shellDispatches, setShellDispatches] = useState(0);
  const sharedSettings = useWorkbenchSharedSettings(setShellStatus);
  useStudioColorScheme(sharedSettings.colorScheme);
  /** `fallback` is the toolbar context's document; the F8 shortcut has none. */
  const compileActiveWorkflow = (fallback?: ExampleDocument) => {
    const library = libraryRef.current ?? (initialLibrary as unknown as WorkflowEditorLibrary);
    // An iteration body view (#94) compiles the whole document that stores it.
    const active = libraryRef.current?.documents.find(
      (entry) => entry.id === library.activeDocumentId,
    );
    const document =
      (active?.document as ExampleDocument | undefined) ??
      fallback ??
      initialLibrary.documents.find((entry) => entry.id === initialLibrary.activeDocumentId)
        ?.document;
    if (document) setCompilation(compileExample(document, library, catalog));
  };
  const toggleReadOnly = () => {
    const next = !sharedSettings.readOnly;
    sharedSettings.set(readOnlySettingId, { type: "bool", value: next });
    setShellStatus(next ? "Canvas is read-only." : "Canvas is editable.");
  };
  const shellBindings = useWorkbenchShellBindings({
    suspended: preferencesOpen,
    onStatus: setShellStatus,
    handlers: {
      [workbenchShellActions.compileWorkflow]: () => {
        setShellDispatches((count) => count + 1);
        compileActiveWorkflow();
        setShellStatus("Compiled the open workflow.");
      },
      [workbenchShellActions.toggleReadOnly]: () => {
        setShellDispatches((count) => count + 1);
        toggleReadOnly();
      },
    },
  });

  const resetExamples = () => {
    window.localStorage.removeItem(storageKey);
    window.localStorage.removeItem(settingsStorageKey);
    window.localStorage.removeItem(sharedTemplatesStorageKey);
    setSharedTemplates([]);
    setEditorSettings({ editor: defaultWorkflowEditorBuiltInSettings });
    setResetToken((current) => current + 1);
  };

  return (
    <main
      data-shell-dispatches={shellDispatches}
      data-canvas-read-only={sharedSettings.readOnly ? "true" : "false"}
      // Shell commands that change a preference apply once the shared settings session is ready.
      data-shared-settings={sharedSettings.session ? "ready" : "loading"}
      // Studio theme metadata (#250); its tokens come from the single Studio stylesheet.
      {...studioTheme.dataAttribute}
      className={cn(
        studioTheme.className,
        "grid h-screen min-h-0 min-w-80 overflow-hidden bg-background font-sans text-foreground",
      )}
    >
      <h1 className="sr-only">Workflow Editor</h1>
      <WorkflowEditor
        key={resetToken}
        storageKey={storageKey}
        initialLibrary={initialLibrary}
        onLibraryChange={onLibraryChange}
        settings={editorSettings}
        onSettingsChange={setEditorSettings}
        readOnly={sharedSettings.readOnly}
        // The canvas owns the viewport: chrome is one compact header row above an edge-to-edge
        // workbench, with no outer frame or gutter (#250).
        className="grid h-full min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] gap-0 [&_[data-slot='workbench-layout']]:min-h-0 [&_[data-slot='workbench-layout']]:rounded-none [&_[data-slot='workbench-layout']]:border-0 [&_[data-slot='workbench-layout']>div]:min-h-0"
        nodeTemplates={catalog}
        onNodeTemplatesChange={(templates) => {
          // Only published shared revisions are host-writable here; built-in templates stay fixed.
          const next = templates.filter(
            (template) => template.shared,
          ) as WorkflowEditorNodeTemplate<ExampleNodeData>[];
          setSharedTemplates(next);
          try {
            window.localStorage.setItem(sharedTemplatesStorageKey, JSON.stringify(next));
          } catch {
            // Shared templates stay usable for this session without local storage.
          }
        }}
        typeDefinitions={typeDefinitions}
        triggerActivation={triggerActivation}
        execution={activeDocumentId ? runResults[activeDocumentId] : undefined}
        artifactAccess={artifactAccess}
        humanTasks={humanTasks}
        onRunWorkflow={onRunWorkflow}
        onTestWorkflow={onTestWorkflow}
        compactControls
        showDocumentPath={false}
        showDocumentStats={false}
        showWorkbenchStats={false}
        renderToolbarActions={(context) => (
          <>
            <EditorToolbarButton
              label="Compile workflow"
              icon={<FileCode2Icon aria-hidden="true" />}
              showLabel
              onClick={() => compileActiveWorkflow(context.document)}
            />
            <EditorToolbarButton
              label="Preferences"
              icon={<SlidersHorizontalIcon aria-hidden="true" />}
              showLabel
              variant={preferencesOpen ? "secondary" : "ghost"}
              aria-expanded={preferencesOpen}
              onClick={() => setPreferencesOpen((open) => !open)}
            >
              Preferences
              {sharedSettings.readOnly ? (
                <Badge variant="outline" className="ml-0.5 border-warning/60 text-foreground">
                  Read-only
                </Badge>
              ) : null}
            </EditorToolbarButton>
          </>
        )}
        renderCompactMenuActions={() => (
          <Button type="button" size="sm" variant="outline" onClick={resetExamples}>
            Reset examples
          </Button>
        )}
        // Category headings already group these rows. Leave the line for the full name.
        renderNodeTemplate={(template) => (
          <span className="grid w-full min-w-0 gap-0.5">
            <strong className="truncate text-sm font-medium text-foreground">
              {template.label}
            </strong>
            {template.description ? (
              <span
                className="block truncate text-xs font-normal text-muted-foreground"
                title={template.description}
              >
                {template.description}
              </span>
            ) : null}
          </span>
        )}
      />
      {compilation ? (
        <CompilationPanel result={compilation} onClose={() => setCompilation(null)} />
      ) : null}
      {preferencesOpen ? (
        <ShellPreferencesPanel
          session={sharedSettings.session}
          values={sharedSettings.values}
          onSettingChange={sharedSettings.set}
          onResetSettings={sharedSettings.resetAll}
          profile={shellBindings.profile}
          onProfileChange={shellBindings.changeProfile}
          onClose={() => setPreferencesOpen(false)}
        />
      ) : null}
      <p role="status" className="sr-only" data-shell-status="">
        {shellStatus}
      </p>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
