import type { ReactNode } from "react";
import type {
  WorkflowEditorDocument,
  WorkflowEditorDocumentDiagnostic,
  WorkflowEditorInputProfile,
  WorkflowEditorNode,
  WorkflowEditorNodeTemplate,
  WorkflowEditorSelectionState,
  WorkflowEditorTypeDefinition,
} from "../core";
import type { WorkflowEditorHistoryState } from "../history";
import type {
  WorkflowEditorDocumentReferenceOption,
  WorkflowEditorLibrary,
  WorkflowEditorLibraryEntry,
  WorkflowEditorLibraryLoadResult,
  WorkflowEditorStorageAdapter,
} from "../persistence";
import type {
  WorkflowWorkbenchController,
  WorkflowWorkbenchPaletteItem,
  WorkflowWorkbenchProps,
  WorkflowWorkbenchSelection,
  WorkflowWorkbenchTestRunOptions,
} from "../react";
import type {
  WorkflowEditorBundleActions,
  WorkflowEditorBundleError,
  WorkflowEditorBundleImportState,
} from "./bundle-transfer";
import type { WorkflowEditorCatalogController } from "./catalog-controller";
import type {
  WorkflowEditorDocumentPathCrumb,
  WorkflowEditorDocumentPathItem,
} from "./document-navigation";
import type { WorkflowEditorDocumentTab, WorkflowEditorDocumentTabActions } from "./document-tabs";
import type { WorkflowEditorSettings, WorkflowEditorSettingsField } from "./settings";
import type {
  WorkflowEditorComparisonActions,
  WorkflowEditorComparisonState,
  WorkflowEditorPendingRestore,
} from "./version-compare";

/** A stored library that could not be loaded; it stays untouched until the user decides. */
export type WorkflowEditorStorageRecovery = Exclude<
  WorkflowEditorLibraryLoadResult,
  { status: "loaded" } | { status: "empty" }
> & {
  /** A readable last-known-good backup, when the storage adapter keeps one. */
  backupAvailable: boolean;
};

export type WorkflowEditorSaveState = "loading" | "dirty" | "saving" | "saved" | "error";

export type WorkflowEditorController<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
> = {
  activeDocument: WorkflowEditorDocument<TNodeData, TEdgeData>;
  activeEntry: WorkflowEditorLibraryEntry<TNodeData, TEdgeData> | null;
  catalog: WorkflowEditorCatalogController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
  documentPath: WorkflowEditorDocumentPathItem[];
  documentPathEntries: Array<{
    documentId: string;
    entry: WorkflowEditorLibraryEntry<TNodeData, TEdgeData> | null;
  }>;
  /** The hierarchy trail of `documentPath` (#257): names, opening instances and ownership. */
  documentPathCrumbs: WorkflowEditorDocumentPathCrumb[];
  documentReferenceOptions?: WorkflowEditorDocumentReferenceOption[];
  history: WorkflowEditorHistoryState<TNodeData, TEdgeData>;
  /** Warnings the active document keeps under the library `import` validation policy. */
  documentProblems: WorkflowEditorDocumentDiagnostic[];
  /** Message of the most recent rejected import, cleared by the next import or dismissal. */
  importError: string | null;
  /** A parsed workflow bundle whose import plan awaits confirmation. */
  bundleImport: WorkflowEditorBundleImportState<TNodeData, TEdgeData> | null;
  /** The most recent rejected bundle export or import. */
  bundleError: WorkflowEditorBundleError | null;
  /** Open document tabs (#100), each with the reference chain it was opened through. */
  tabs: WorkflowEditorDocumentTab[];
  /** The open version comparison, if any. */
  comparison: WorkflowEditorComparisonState | null;
  /** A saved version waiting for restore confirmation. */
  pendingRestore: WorkflowEditorPendingRestore | null;
  /** Set while a stored library could not be loaded; autosave is paused until resolved. */
  storageRecovery: WorkflowEditorStorageRecovery | null;
  library: WorkflowEditorLibrary<TNodeData, TEdgeData>;
  nameDraft: string;
  readOnly: boolean;
  saveState: WorkflowEditorSaveState;
  selectedVersionId: string;
  selection: WorkflowEditorSelectionState;
  settings: WorkflowEditorSettings<TAppSettings>;
  workbench?: WorkflowWorkbenchController<TNodeData, TEdgeData, TTemplateData>;
  actions: {
    createDocument: () => void;
    createWorkflowReference: (node: WorkflowEditorNode<TNodeData>) => void;
    deleteDocument: () => void;
    dismissImportError: () => void;
  } & WorkflowEditorBundleActions &
    WorkflowEditorComparisonActions &
    WorkflowEditorDocumentTabActions & {
      duplicateDocument: () => void;
      exportDocument: () => void;
      importDocumentFromFile: (file: File) => Promise<void>;
      openWorkflowReference: (node: WorkflowEditorNode<TNodeData>) => void;
      redo: () => void;
      renameDocument: () => void;
      /** Explicitly removes the edges listed in `documentProblems`, as one undoable edit. */
      repairDocument: () => void;
      /** Downloads the unreadable stored library for manual recovery. */
      downloadStoredLibrary: () => void;
      /** Drops the unreadable stored library: the in-memory library is saved over it. */
      discardStoredLibrary: () => void;
      /** Opens the last-known-good backup and saves it over the unreadable library. */
      restoreBackupLibrary: () => Promise<void>;
      restoreVersion: () => void;
      saveVersion: () => void;
      selectDocument: (documentId: string) => void;
      selectDocumentPathItem: (index: number) => void;
      /**
       * Opens the nested level `node` leads to (#257): a workflow reference's document, an
       * iteration body or a composition (read-only). Returning restores this level's selection.
       */
      openNestedLevel: (node: WorkflowEditorNode<TNodeData>) => void;
      setNameDraft: (value: string) => void;
      setSelectedVersionId: (versionId: string) => void;
      setSelection: (selection: WorkflowEditorSelectionState) => void;
      undo: () => void;
      updateActiveDocument: (document: WorkflowEditorDocument<TNodeData, TEdgeData>) => void;
    };
};

export type WorkflowEditorChromeRenderer<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
> = (
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>,
) => ReactNode;

export type WorkflowEditorChrome<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
> = {
  documentControls?:
    | "default"
    | "compact-menu"
    | "hidden"
    | WorkflowEditorChromeRenderer<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
  /**
   * The document tabs replace the breadcrumb row by default (#100). `"breadcrumb"` keeps the
   * legacy path row in addition to the tabs.
   */
  documentPath?:
    | "default"
    | "breadcrumb"
    | "hidden"
    | WorkflowEditorChromeRenderer<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
  inspector?: WorkflowWorkbenchProps<TNodeData, TEdgeData, TTemplateData>["chrome"] extends infer C
    ? C extends { inspector?: infer I }
      ? I
      : never
    : never;
  palette?: WorkflowWorkbenchProps<TNodeData, TEdgeData, TTemplateData>["chrome"] extends infer C
    ? C extends { palette?: infer P }
      ? P
      : never
    : never;
  workbenchToolbar?: WorkflowWorkbenchProps<
    TNodeData,
    TEdgeData,
    TTemplateData
  >["chrome"] extends infer C
    ? C extends { toolbar?: infer T }
      ? T
      : never
    : never;
};

export type WorkflowEditorProps<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
> = {
  storageKey?: string;
  initialLibrary?: WorkflowEditorLibrary<TNodeData, TEdgeData>;
  storage?: WorkflowEditorStorageAdapter<TNodeData, TEdgeData>;
  nodeTemplates?: ReadonlyArray<WorkflowWorkbenchPaletteItem<TTemplateData>>;
  onNodeTemplatesChange?: (
    templates: ReadonlyArray<WorkflowEditorNodeTemplate<TTemplateData>>,
  ) => void;
  readOnly?: boolean;
  className?: string;
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
  onTypeDefinitionsChange?: (definitions: readonly WorkflowEditorTypeDefinition[]) => void;
  maxVersions?: number;
  enableNestedWorkflows?: boolean;
  maxNestedWorkflowDepth?: number;
  compactControls?: boolean;
  settings?: Partial<WorkflowEditorSettings<TAppSettings>>;
  settingsFields?: readonly WorkflowEditorSettingsField<TAppSettings>[];
  onSettingsChange?: (settings: WorkflowEditorSettings<TAppSettings>) => void;
  layout?: "default" | "unstyled";
  chrome?: WorkflowEditorChrome<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
  showDocumentStats?: boolean;
  showDocumentPath?: boolean;
  showWorkbenchStats?: boolean;
  renderChrome?: WorkflowEditorChromeRenderer<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
  renderCompactMenuActions?: () => ReactNode;
  onLibraryChange?: (library: WorkflowEditorLibrary<TNodeData, TEdgeData>) => void;
  onDocumentPathChange?: (path: WorkflowEditorDocumentPathItem[]) => void;
  onError?: (error: Error) => void;
  onSelectionChange?: (selection: WorkflowWorkbenchSelection<TNodeData, TEdgeData>) => void;
  renderNodeTemplate?: WorkflowWorkbenchProps<
    TNodeData,
    TEdgeData,
    TTemplateData
  >["renderNodeTemplate"];
  renderInspector?: WorkflowWorkbenchProps<TNodeData, TEdgeData, TTemplateData>["renderInspector"];
  /** Host-supplied run state shown over the canvas; never stored in the document. */
  execution?: WorkflowWorkbenchProps<TNodeData, TEdgeData, TTemplateData>["execution"];
  triggerActivation?: WorkflowWorkbenchProps<
    TNodeData,
    TEdgeData,
    TTemplateData
  >["triggerActivation"];
  /** Pending human tasks of connected runs and the host's answer channel (#105). */
  humanTasks?: WorkflowWorkbenchProps<TNodeData, TEdgeData, TTemplateData>["humanTasks"];
  /** Connected host's access to retained run artifacts: download and reuse as inputs (#102). */
  artifactAccess?: WorkflowWorkbenchProps<TNodeData, TEdgeData, TTemplateData>["artifactAccess"];
  /**
   * Connected host's Run/Test seam (#115): receives validated input values (defaults filled in)
   * and the selected profile, and the library entry it runs (`documentId`, the id the trigger host
   * also receives). Without it the Inputs panel only authors profiles. A returned promise is
   * awaited: its text is shown as the run status and a rejection as an error (#105).
   */
  onRunWorkflow?: (
    values: Record<string, unknown>,
    profile: WorkflowEditorInputProfile | undefined,
    context: { documentId: string; document: WorkflowEditorDocument<TNodeData, TEdgeData> },
  ) => void | Promise<string | void>;
  /**
   * Connected host's Test seam (Decision Atlas 5.17, #107): like `onRunWorkflow`, plus the chosen
   * mode (`simulated`: registered mock external operations; `real`: actual services) and an
   * optional exact worker count. The host runs the compiled document through its Workflow Runner
   * and never activates or fires triggers for a test. Without it the Test section says no runner
   * is connected.
   */
  onTestWorkflow?: (
    values: Record<string, unknown>,
    profile: WorkflowEditorInputProfile | undefined,
    options: WorkflowWorkbenchTestRunOptions,
    context: { documentId: string; document: WorkflowEditorDocument<TNodeData, TEdgeData> },
  ) => void | Promise<string | void>;
  inspectorFieldRenderers?: WorkflowWorkbenchProps<
    TNodeData,
    TEdgeData,
    TTemplateData
  >["inspectorFieldRenderers"];
  formatExecutionLabel?: WorkflowWorkbenchProps<
    TNodeData,
    TEdgeData,
    TTemplateData
  >["formatExecutionLabel"];
  renderExecutionDetails?: WorkflowWorkbenchProps<
    TNodeData,
    TEdgeData,
    TTemplateData
  >["renderExecutionDetails"];
  renderToolbarActions?: (
    context: Parameters<
      NonNullable<
        WorkflowWorkbenchProps<TNodeData, TEdgeData, TTemplateData>["renderToolbarActions"]
      >
    >[0],
  ) => ReactNode;
};

export type WorkflowEditorControllerProps<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
> = WorkflowEditorProps<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
