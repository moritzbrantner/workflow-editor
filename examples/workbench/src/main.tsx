import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import { Badge, Button, EditorToolbarButton, cn } from "@moritzbrantner/ui";
import { uiTheme as studioTheme } from "@moritzbrantner/ui/studio";
import { FileCode2Icon, SlidersHorizontalIcon } from "lucide-react";

import {
  defaultWorkflowEditorBuiltInSettings,
  WorkflowEditor,
  type WorkflowEditorDocument,
  type WorkflowEditorLibrary,
  type WorkflowEditorNodeTemplate,
} from "@moritzbrantner/workflow-editor";

import {
  loadSharedTemplates,
  loadWorkbenchSettings,
  settingsStorageKey,
  sharedTemplatesStorageKey,
  storageKey,
} from "./browser-storage";
import { CompilationPanel } from "./compilation-panel";
import { compileExample, compileExampleDocument, type CompilationResult } from "./compile-example";
import { CrashScreen } from "./crash-screen";
import { createExamplesLibrary } from "./example-library";
import { GuidePanel, IntroLine, loadIntroDismissed, saveIntroDismissed } from "./guide";
import { closeMobileSheet } from "./mobile";
import {
  typeDefinitions,
  nodeTemplates,
  type ExampleNodeData,
  type ExampleDocument,
} from "./node-templates";
import {
  ShellPreferencesPanel,
  useWorkbenchSharedSettings,
  useStudioColorScheme,
  useWorkbenchShellBindings,
} from "./shell-preferences-panel";
import { readOnlySettingId, workbenchShellActions } from "./shell-preferences";
import { useEngineHostRuns } from "./use-engine-host-runs";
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
  const [activeDocumentId, setActiveDocumentId] = useState<string>();
  // Activation and tests compile alike, so a test of an unchanged design reuses its version.
  const compileForHost = useCallback(
    (document: WorkflowEditorDocument<unknown, unknown>) =>
      compileExampleDocument(
        document as WorkflowEditorDocument,
        libraryRef.current ?? (initialLibrary as unknown as WorkflowEditorLibrary),
        catalog,
      ),
    [catalog, initialLibrary],
  );
  const engineHostRuns = useEngineHostRuns({ activeDocumentId, compile: compileForHost });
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
  const [guideOpen, setGuideOpen] = useState(false);
  const [introDismissed, setIntroDismissed] = useState(loadIntroDismissed);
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
        "relative grid h-screen min-h-0 min-w-80 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] overflow-hidden bg-background font-sans text-foreground",
      )}
    >
      <h1 className="sr-only">Workflow Editor</h1>
      <div className="min-w-0">
        {introDismissed ? null : (
          <IntroLine
            onOpenGuide={() => setGuideOpen(true)}
            onDismiss={() => {
              saveIntroDismissed();
              setIntroDismissed(true);
            }}
          />
        )}
      </div>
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
        {...engineHostRuns}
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
              onClick={() => {
                closeMobileSheet();
                compileActiveWorkflow(context.document);
              }}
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
          <>
            <Button type="button" size="sm" variant="outline" onClick={() => setGuideOpen(true)}>
              Open guide
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={resetExamples}>
              Reset examples
            </Button>
          </>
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
      {guideOpen ? <GuidePanel onClose={() => setGuideOpen(false)} /> : null}
      <p role="status" className="sr-only" data-shell-status="">
        {shellStatus}
      </p>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CrashScreen>
      <App />
    </CrashScreen>
  </StrictMode>,
);
