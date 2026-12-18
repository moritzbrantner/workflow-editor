"use client";

import { createWorkflowEditorTypeResolver } from "./core-type-resolver";
import {
  WorkflowEditorDocumentProblems,
  WorkflowEditorImportErrorAlert,
  WorkflowEditorStorageRecoveryAlert,
} from "./editor/chrome";
export {
  WorkflowEditorBundleTransferButtons,
  WorkflowEditorBundleTransferStatus,
  type WorkflowEditorBundleActions,
  type WorkflowEditorBundleError,
  type WorkflowEditorBundleImportState,
} from "./editor/bundle-transfer";
export {
  WorkflowEditorDocumentTabs,
  type WorkflowEditorDocumentTab,
  type WorkflowEditorDocumentTabActions,
} from "./editor/document-tabs";
export {
  WorkflowEditorCompareVersionsButton,
  WorkflowEditorVersionComparison,
  type WorkflowEditorComparisonActions,
  type WorkflowEditorComparisonSide,
  type WorkflowEditorComparisonState,
  type WorkflowEditorPendingRestore,
} from "./editor/version-compare";
import {
  useWorkflowEditorDocumentTabs,
  WorkflowEditorDocumentTabs,
  type WorkflowEditorDocumentTab,
  type WorkflowEditorDocumentTabActions,
} from "./editor/document-tabs";
import {
  describeWorkflowEditorDocumentPath,
  useWorkflowEditorDocumentNavigation,
  useWorkflowEditorEmbeddedView,
  useWorkflowEditorLevelDocument,
  type WorkflowEditorDocumentPathCrumb,
  type WorkflowEditorDocumentPathItem,
} from "./editor/document-navigation";

export { WorkflowEditorDocumentBreadcrumbs } from "./editor/document-breadcrumbs";
export {
  describeWorkflowEditorDocumentPath,
  type WorkflowEditorDocumentPathCrumb,
} from "./editor/document-navigation";
import {
  useWorkflowEditorVersionComparison,
  WorkflowEditorCompareVersionsButton,
  WorkflowEditorVersionComparison,
  type WorkflowEditorComparisonActions,
  type WorkflowEditorComparisonState,
  type WorkflowEditorPendingRestore,
} from "./editor/version-compare";
import { useWorkflowEditorHistorySelection } from "./editor/history-selection";
import { NativeWorkflowTypes } from "./editor/native-types";
import { workflowEditorPortTypeSource } from "./core-type-source";

import { type ChangeEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import {
  Badge,
  Button,
  EditorToolbarButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Input,
  Textarea,
  WorkbenchToolbar,
  cn,
} from "@moritzbrantner/ui";
import { SearchField } from "@moritzbrantner/ui/data";
import { BracesIcon, ChevronDownIcon, Redo2Icon, Undo2Icon } from "lucide-react";

import {
  canRedoWorkflowEditorHistory,
  canUndoWorkflowEditorHistory,
  commitWorkflowEditorHistory,
  createWorkflowEditorHistory,
  redoWorkflowEditorHistory,
  resetWorkflowEditorHistory,
  undoWorkflowEditorHistory,
  type WorkflowEditorHistoryState,
} from "./history";
import {
  activeWorkflowEditorEntry,
  buildWorkflowEditorDocumentFileFromEntry,
  createBlankWorkflowEditorDocument,
  createLocalStorageWorkflowEditorStorage,
  createWorkflowEditorEntry,
  createWorkflowEditorLibrary,
  createWorkflowEditorVersion,
  defaultWorkflowEditorMaxVersions,
  defaultWorkflowEditorStorageKey,
  downloadWorkflowEditorDocumentJson,
  duplicateWorkflowEditorEntry,
  listWorkflowEditorDocumentReferenceOptions,
  readWorkflowEditorDocumentFile,
  removeWorkflowEditorEntry,
  renameWorkflowEditorEntry,
  resolveWorkflowEditorDocumentReference,
  restoreWorkflowEditorVersion,
  saveWorkflowEditorLibrary,
  loadWorkflowEditorLibrary,
  downloadWorkflowEditorStoredData,
  type WorkflowEditorLibraryLoadResult,
  upsertWorkflowEditorEntry,
  type WorkflowEditorDocumentReferenceOption,
  type WorkflowEditorLibrary,
  type WorkflowEditorLibraryEntry,
  type WorkflowEditorStorageAdapter,
} from "./persistence";
import {
  WorkflowWorkbench,
  WorkflowEditorComposedNodesPanel,
  WorkflowEditorCurrentNodeTypesPanel,
  WorkflowEditorCurrentNodesPanel,
  defaultWorkflowWorkbenchHotkeys,
  useWorkflowWorkbenchController,
  type WorkflowWorkbenchPaletteItem,
  type WorkflowWorkbenchProps,
  type WorkflowWorkbenchSelection,
  type WorkflowWorkbenchController,
  type WorkflowWorkbenchTestRunOptions,
} from "./react";
import { ExactNumberInput } from "./react/exact-number-input";
import { formatEditorShortcutLabel } from "@moenarch/editor-core/hotkeys";
import {
  useWorkflowEditorBundleTransfer,
  WorkflowEditorBundleTransferButtons,
  WorkflowEditorBundleTransferStatus,
  type WorkflowEditorBundleActions,
  type WorkflowEditorBundleError,
  type WorkflowEditorBundleImportState,
} from "./editor/bundle-transfer";
import {
  defaultWorkflowEditorNodeTemplates,
  createWorkflowEditorNodeTemplateRegistry,
  isWorkflowEditorIterationNode,
  normalizeWorkflowEditorSelection,
  repairWorkflowEditorDocument,
  resolveWorkflowEditorDocumentTypes,
  setWorkflowEditorIterationBodyDocument,
  updateWorkflowEditorIterationBoundaries,
  updateWorkflowEditorNodeWorkflowReference,
  validateWorkflowEditorDocument,
  validateWorkflowEditorIterationNode,
  type WorkflowEditorIterationBoundaries,
  workflowEditorValidationPolicies,
  type WorkflowEditorDocument,
  type WorkflowEditorInputProfile,
  type WorkflowEditorDocumentDiagnostic,
  type WorkflowEditorNodeTemplate,
  type WorkflowEditorNodeTemplateRegistry,
  type WorkflowEditorNode,
  type WorkflowEditorSelectionState,
  type WorkflowEditorTypeDefinition,
  listWorkflowEditorLinkedInstances,
} from "./core";

export {
  WorkflowEditorCompactMenu,
  WorkflowEditorDocumentControls,
  WorkflowEditorDocumentMenu,
  WorkflowEditorDocumentPath,
  WorkflowEditorDocumentProblems,
  WorkflowEditorStorageRecoveryAlert,
  WorkflowEditorHistoryControls,
  WorkflowEditorImportErrorAlert,
  WorkflowEditorImportExportControls,
  WorkflowEditorSaveStateBadge,
  WorkflowEditorVersionControls,
} from "./editor/chrome";

export type { WorkflowEditorDocumentPathItem } from "./editor/document-navigation";

/** A stored library that could not be loaded; it stays untouched until the user decides. */
export type WorkflowEditorStorageRecovery = Exclude<
  WorkflowEditorLibraryLoadResult,
  { status: "loaded" } | { status: "empty" }
> & {
  /** A readable last-known-good backup, when the storage adapter keeps one. */
  backupAvailable: boolean;
};

export type WorkflowEditorSaveState = "loading" | "dirty" | "saving" | "saved" | "error";

export type WorkflowEditorBuiltInSettings = {
  compactControls: boolean;
  enableNestedWorkflows: boolean;
  maxNestedWorkflowDepth: number;
  maxVersions: number;
  portTypeColors: Readonly<Record<string, string>>;
  readOnly: boolean;
  showDocumentPath: boolean;
  showDocumentStats: boolean;
  showWorkbenchStats: boolean;
};

export type WorkflowEditorSettings<
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
> = {
  editor: WorkflowEditorBuiltInSettings;
  app?: TAppSettings;
};

export type WorkflowEditorSettingsField<TAppSettings extends Record<string, unknown>> = {
  key: keyof TAppSettings & string;
  label: string;
  description?: string;
  kind: "boolean" | "number" | "string" | "select";
  min?: number;
  max?: number;
  step?: number;
  options?: Array<{ value: string; label: string }>;
};

export const defaultWorkflowEditorBuiltInSettings: WorkflowEditorBuiltInSettings = {
  compactControls: false,
  enableNestedWorkflows: true,
  maxNestedWorkflowDepth: 64,
  maxVersions: defaultWorkflowEditorMaxVersions,
  portTypeColors: {},
  readOnly: false,
  showDocumentPath: true,
  showDocumentStats: true,
  showWorkbenchStats: true,
};

export type WorkflowEditorCatalogController<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  _TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
> = {
  settings: WorkflowEditorSettings<TAppSettings>;
  settingsFields: readonly WorkflowEditorSettingsField<TAppSettings>[];
  typeDefinitions: readonly WorkflowEditorTypeDefinition[];
  nodeTemplates: readonly WorkflowEditorNodeTemplate<TTemplateData>[];
  /** Validation and lookups for `nodeTemplates`, shared with the palette. */
  nodeTemplateRegistry: WorkflowEditorNodeTemplateRegistry<TTemplateData>;
  writable: {
    settings: boolean;
    typeDefinitions: boolean;
    nodeTemplates: boolean;
  };
  actions: {
    updateSettings(next: WorkflowEditorSettings<TAppSettings>): void;
    updateBuiltInSetting<K extends keyof WorkflowEditorBuiltInSettings>(
      key: K,
      value: WorkflowEditorBuiltInSettings[K],
    ): void;
    updateAppSetting<K extends keyof TAppSettings & string>(key: K, value: TAppSettings[K]): void;
    createTypeDefinition(): void;
    updateTypeDefinition(name: string, next: WorkflowEditorTypeDefinition): void;
    duplicateTypeDefinition(name: string): void;
    deleteTypeDefinition(name: string): void;
    createNodeTemplate(): void;
    updateNodeTemplate(id: string, next: WorkflowEditorNodeTemplate<TTemplateData>): void;
    duplicateNodeTemplate(id: string): void;
    deleteNodeTemplate(id: string): void;
  };
};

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

type SaveState = WorkflowEditorSaveState;

const emptyWorkflowEditorSelection: WorkflowEditorSelectionState = {
  nodeIds: [],
  edgeIds: [],
};

type WorkflowEditorSettingsResolutionProps<
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
> = {
  compactControls?: boolean;
  enableNestedWorkflows?: boolean;
  maxNestedWorkflowDepth?: number;
  maxVersions?: number;
  readOnly?: boolean;
  settings?: Partial<WorkflowEditorSettings<TAppSettings>>;
  showDocumentPath?: boolean;
  showDocumentStats?: boolean;
  showWorkbenchStats?: boolean;
};

export function resolveWorkflowEditorSettings<
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>({
  compactControls,
  enableNestedWorkflows,
  maxNestedWorkflowDepth,
  maxVersions,
  readOnly,
  settings,
  showDocumentPath,
  showDocumentStats,
  showWorkbenchStats,
}: WorkflowEditorSettingsResolutionProps<TAppSettings>): WorkflowEditorSettings<TAppSettings> {
  const editor = {
    ...defaultWorkflowEditorBuiltInSettings,
    ...(settings?.editor ?? {}),
    ...(compactControls !== undefined ? { compactControls } : {}),
    ...(enableNestedWorkflows !== undefined ? { enableNestedWorkflows } : {}),
    ...(maxNestedWorkflowDepth !== undefined ? { maxNestedWorkflowDepth } : {}),
    ...(maxVersions !== undefined ? { maxVersions } : {}),
    ...(readOnly !== undefined ? { readOnly } : {}),
    ...(showDocumentPath !== undefined ? { showDocumentPath } : {}),
    ...(showDocumentStats !== undefined ? { showDocumentStats } : {}),
    ...(showWorkbenchStats !== undefined ? { showWorkbenchStats } : {}),
  };

  return {
    editor,
    ...(settings?.app ? { app: settings.app as TAppSettings } : {}),
  };
}

export function updateWorkflowEditorBuiltInSetting<
  TAppSettings extends Record<string, unknown>,
  K extends keyof WorkflowEditorBuiltInSettings,
>(
  settings: WorkflowEditorSettings<TAppSettings>,
  key: K,
  value: WorkflowEditorBuiltInSettings[K],
): WorkflowEditorSettings<TAppSettings> {
  return { ...settings, editor: { ...settings.editor, [key]: value } };
}

export function updateWorkflowEditorAppSetting<
  TAppSettings extends Record<string, unknown>,
  K extends keyof TAppSettings & string,
>(
  settings: WorkflowEditorSettings<TAppSettings>,
  key: K,
  value: TAppSettings[K],
): WorkflowEditorSettings<TAppSettings> {
  return { ...settings, app: { ...(settings.app ?? ({} as TAppSettings)), [key]: value } };
}

/**
 * Host type definitions feed inferred ports (for example Object Decomposition outputs), so a
 * catalog edit reprojects the active document with the new definitions at this mutation boundary.
 */
function withWorkflowEditorCatalogReprojection<TNodeData, TEdgeData>(
  onTypeDefinitionsChange:
    | ((definitions: readonly WorkflowEditorTypeDefinition[]) => void)
    | undefined,
  activeDocument: WorkflowEditorDocument<TNodeData, TEdgeData> | undefined,
  updateDocument: (document: WorkflowEditorDocument<TNodeData, TEdgeData>) => void,
) {
  if (!onTypeDefinitionsChange) {
    return undefined;
  }
  return (definitions: readonly WorkflowEditorTypeDefinition[]) => {
    onTypeDefinitionsChange(definitions);
    if (!activeDocument) {
      return;
    }
    let projected: WorkflowEditorDocument<TNodeData, TEdgeData>;
    try {
      projected = resolveWorkflowEditorDocumentTypes(activeDocument, {
        typeDefinitions: definitions,
      });
    } catch {
      // Invalid catalog states surface through validation; keep the document unchanged.
      return;
    }
    if (JSON.stringify(projected) !== JSON.stringify(activeDocument)) {
      updateDocument(projected);
    }
  };
}

function createWorkflowEditorCatalogController<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
  TAppSettings extends Record<string, unknown>,
>({
  settings,
  settingsFields,
  typeDefinitions = [],
  nodeTemplates,
  onSettingsChange,
  onTypeDefinitionsChange,
  onNodeTemplatesChange,
}: {
  settings: WorkflowEditorSettings<TAppSettings>;
  settingsFields: readonly WorkflowEditorSettingsField<TAppSettings>[];
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
  nodeTemplates: ReadonlyArray<WorkflowEditorNodeTemplate<TTemplateData>>;
  onSettingsChange?: (settings: WorkflowEditorSettings<TAppSettings>) => void;
  onTypeDefinitionsChange?: (definitions: readonly WorkflowEditorTypeDefinition[]) => void;
  onNodeTemplatesChange?: (
    templates: ReadonlyArray<WorkflowEditorNodeTemplate<TTemplateData>>,
  ) => void;
}): WorkflowEditorCatalogController<TNodeData, TEdgeData, TTemplateData, TAppSettings> {
  const updateSettings = (next: WorkflowEditorSettings<TAppSettings>) => {
    onSettingsChange?.(next);
  };

  return {
    settings,
    settingsFields,
    typeDefinitions,
    nodeTemplates,
    nodeTemplateRegistry: createWorkflowEditorNodeTemplateRegistry(nodeTemplates, {
      typeDefinitions,
    }),
    writable: {
      settings: Boolean(onSettingsChange),
      typeDefinitions: Boolean(onTypeDefinitionsChange),
      nodeTemplates: Boolean(onNodeTemplatesChange),
    },
    actions: {
      updateSettings,
      updateBuiltInSetting: (key, value) => {
        updateSettings(updateWorkflowEditorBuiltInSetting(settings, key, value));
      },
      updateAppSetting: (key, value) => {
        updateSettings(updateWorkflowEditorAppSetting(settings, key, value));
      },
      createTypeDefinition: () => {
        if (!onTypeDefinitionsChange) {
          return;
        }
        const names = new Set(typeDefinitions.map((definition) => definition.name));
        const name = createWorkflowEditorUniqueCatalogId(names, "Type");
        onTypeDefinitionsChange([...typeDefinitions, { name, type: { kind: "object" } }]);
      },
      updateTypeDefinition: (name, next) => {
        if (
          !onTypeDefinitionsChange ||
          !next.name.trim() ||
          typeDefinitions.some(
            (definition) => definition.name !== name && definition.name === next.name,
          )
        ) {
          return;
        }
        onTypeDefinitionsChange(
          typeDefinitions.map((definition) => (definition.name === name ? next : definition)),
        );
      },
      duplicateTypeDefinition: (name) => {
        if (!onTypeDefinitionsChange) {
          return;
        }
        const definition = typeDefinitions.find((candidate) => candidate.name === name);
        if (!definition) {
          return;
        }
        const nextName = createWorkflowEditorUniqueCatalogId(
          new Set(typeDefinitions.map((candidate) => candidate.name)),
          `${definition.name}Copy`,
        );
        onTypeDefinitionsChange([...typeDefinitions, { ...definition, name: nextName }]);
      },
      deleteTypeDefinition: (name) => {
        onTypeDefinitionsChange?.(typeDefinitions.filter((definition) => definition.name !== name));
      },
      createNodeTemplate: () => {
        if (!onNodeTemplatesChange) {
          return;
        }
        const ids = new Set(nodeTemplates.map((template) => template.id));
        const id = createWorkflowEditorUniqueCatalogId(ids, "template");
        onNodeTemplatesChange([...nodeTemplates, { id, label: "New node template" }]);
      },
      updateNodeTemplate: (id, next) => {
        if (
          !onNodeTemplatesChange ||
          // Published shared template revisions are immutable (#65).
          nodeTemplates.some((template) => template.id === id && template.shared) ||
          !next.id.trim() ||
          !next.label.trim() ||
          nodeTemplates.some((template) => template.id !== id && template.id === next.id)
        ) {
          return;
        }
        onNodeTemplatesChange(
          nodeTemplates.map((template) => (template.id === id ? next : template)),
        );
      },
      duplicateNodeTemplate: (id) => {
        if (!onNodeTemplatesChange) {
          return;
        }
        const template = nodeTemplates.find((candidate) => candidate.id === id);
        if (!template) {
          return;
        }
        const nextId = createWorkflowEditorUniqueCatalogId(
          new Set(nodeTemplates.map((candidate) => candidate.id)),
          `${template.id}-copy`,
        );
        onNodeTemplatesChange([
          ...nodeTemplates,
          { ...template, id: nextId, label: `${template.label} Copy` },
        ]);
      },
      deleteNodeTemplate: (id) => {
        onNodeTemplatesChange?.(nodeTemplates.filter((template) => template.id !== id));
      },
    },
  };
}

export function WorkflowEditor<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>({
  storageKey = defaultWorkflowEditorStorageKey,
  initialLibrary,
  storage,
  nodeTemplates = defaultWorkflowEditorNodeTemplates as ReadonlyArray<
    WorkflowWorkbenchPaletteItem<TTemplateData>
  >,
  onNodeTemplatesChange,
  readOnly: readOnlyProp,
  className,
  typeDefinitions,
  onTypeDefinitionsChange,
  maxVersions: maxVersionsProp,
  enableNestedWorkflows: enableNestedWorkflowsProp,
  maxNestedWorkflowDepth: maxNestedWorkflowDepthProp,
  compactControls: compactControlsProp,
  settings,
  settingsFields = [],
  onSettingsChange,
  layout = "default",
  chrome,
  showDocumentStats: showDocumentStatsProp,
  showDocumentPath: showDocumentPathProp,
  showWorkbenchStats: showWorkbenchStatsProp,
  onLibraryChange,
  onDocumentPathChange,
  onError,
  onSelectionChange,
  renderNodeTemplate,
  renderInspector,
  execution,
  inspectorFieldRenderers,
  triggerActivation,
  humanTasks,
  artifactAccess,
  onRunWorkflow,
  onTestWorkflow,
  formatExecutionLabel,
  renderExecutionDetails,
  renderToolbarActions,
  renderCompactMenuActions,
  renderChrome,
}: WorkflowEditorProps<TNodeData, TEdgeData, TTemplateData, TAppSettings>) {
  const [showTypes, setShowTypes] = useState(false);
  const resolvedSettings = resolveWorkflowEditorSettings<TAppSettings>({
    compactControls: compactControlsProp,
    enableNestedWorkflows: enableNestedWorkflowsProp,
    maxNestedWorkflowDepth: maxNestedWorkflowDepthProp,
    maxVersions: maxVersionsProp,
    readOnly: readOnlyProp,
    settings,
    showDocumentPath: showDocumentPathProp,
    showDocumentStats: showDocumentStatsProp,
    showWorkbenchStats: showWorkbenchStatsProp,
  });
  const {
    compactControls,
    enableNestedWorkflows,
    maxNestedWorkflowDepth,
    maxVersions,
    readOnly,
    showDocumentPath,
    showDocumentStats,
    showWorkbenchStats,
  } = resolvedSettings.editor;
  const fallbackLibrary = useMemo(
    () => initialLibrary ?? createWorkflowEditorLibrary<TNodeData, TEdgeData>(),
    [initialLibrary],
  );
  const storageAdapter = useMemo(
    () => storage ?? createLocalStorageWorkflowEditorStorage<TNodeData, TEdgeData>(storageKey),
    [storage, storageKey],
  );
  const [library, setLibrary] =
    useState<WorkflowEditorLibrary<TNodeData, TEdgeData>>(fallbackLibrary);
  const [loaded, setLoaded] = useState(false);
  const [storageRecovery, setStorageRecovery] = useState<WorkflowEditorStorageRecovery | null>(
    null,
  );
  const [saveState, setSaveState] = useState<SaveState>("loading");
  const [importError, setImportError] = useState<string | null>(null);
  // A rejected import keeps the badge on "Save error" until it is dismissed or replaced, even when
  // a save that was already in flight completes afterwards (#87).
  const importErrorRef = useRef<string | null>(null);
  importErrorRef.current = importError;
  const lastSaveOutcomeRef = useRef<"saved" | "error">("saved");
  const [selection, setSelection] = useState<WorkflowEditorSelectionState>(
    emptyWorkflowEditorSelection,
  );
  const initialActiveEntry = activeWorkflowEditorEntry(fallbackLibrary);
  const [documentPath, setDocumentPath] = useState<WorkflowEditorDocumentPathItem[]>(() =>
    initialActiveEntry ? [{ documentId: initialActiveEntry.id }] : [],
  );
  const [historyByDocumentId, setHistoryByDocumentId] = useState<
    Record<string, WorkflowEditorHistoryState<TNodeData, TEdgeData>>
  >(() =>
    initialActiveEntry
      ? { [initialActiveEntry.id]: createWorkflowEditorHistory(initialActiveEntry.document) }
      : {},
  );
  const historySelection = useWorkflowEditorHistorySelection({
    setSelection,
    setHistoryByDocumentId,
  });
  const activeEntry = workflowEditorEntryForPath(library, documentPath);
  const [nameDraft, setNameDraft] = useState(activeEntry?.name ?? "Untitled Workflow");
  const [selectedVersionId, setSelectedVersionId] = useState(activeEntry?.versions[0]?.id ?? "");
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const rootDocument = useMemo(
    () => activeEntry?.document ?? createBlankWorkflowEditorDocument<TNodeData, TEdgeData>(),
    [activeEntry?.document],
  );
  // The host learns which library entry it activates, so it can keep a stable workflow id (#91).
  const activeEntryId = activeEntry?.id;
  const boundTriggerActivation = useMemo(() => {
    if (!triggerActivation || !activeEntryId) return triggerActivation;
    const { activate, inspect } = triggerActivation;
    return {
      ...triggerActivation,
      activate: (request: Parameters<typeof activate>[0]) =>
        activate({ ...request, documentId: activeEntryId }),
      ...(inspect
        ? {
            inspect: (request: Parameters<typeof inspect>[0]) =>
              inspect({ ...request, documentId: activeEntryId }),
          }
        : {}),
    };
  }, [triggerActivation, activeEntryId]);
  // A nested level (#94, #257) shows an iteration body or a composition stored in the document.
  const {
    embeddedPath: iterationBodyPath,
    view: embeddedView,
    activeDocument,
  } = useWorkflowEditorEmbeddedView({
    rootDocument,
    documentPath,
    nodeTemplates: nodeTemplates as unknown as readonly WorkflowEditorNodeTemplate<unknown>[],
    setDocumentPath,
  });
  // Only iteration bodies are edited in place; a composition, or anything inside one, is
  // read-only, because its boundaries define the composed node's ports.
  const viewReadOnly = readOnly || (embeddedView ? !embeddedView.editable : false);
  const toRootDocument = (document: WorkflowEditorDocument<TNodeData, TEdgeData>) =>
    embeddedView?.editable
      ? setWorkflowEditorIterationBodyDocument(rootDocument, iterationBodyPath, document)
      : document;
  const history =
    (activeEntry ? historyByDocumentId[activeEntry.id] : undefined) ??
    createWorkflowEditorHistory(activeDocument);
  const documentProblems = useMemo(
    () =>
      validateWorkflowEditorDocument(activeDocument, {
        policy: workflowEditorValidationPolicies.import,
      }).filter((diagnostic) => diagnostic.severity === "warning"),
    [activeDocument],
  );
  const documentReferenceOptions = enableNestedWorkflows
    ? listWorkflowEditorDocumentReferenceOptions(library)
    : undefined;
  const canOpenNestedWorkflow =
    documentPath.filter((item) => !item.nodeId).length < Math.max(1, maxNestedWorkflowDepth);

  useEffect(() => {
    let canceled = false;
    setLoaded(false);
    setSaveState("loading");

    loadWorkflowEditorLibrary(storageAdapter)
      .then((result) => {
        if (canceled) {
          return;
        }
        // Unreadable stored data is kept untouched; the editor opens its defaults in memory.
        if (result.status === "loaded" || result.status === "empty") {
          setStorageRecovery(null);
        } else {
          setStorageRecovery({ ...result, backupAvailable: false });
          onError?.(
            new Error(
              result.diagnostics[0]?.message ?? "Saved workflow library could not be loaded",
            ),
          );
          void storageAdapter
            .loadBackup?.()
            .then((backup) => {
              if (!canceled && backup.status === "loaded") {
                setStorageRecovery((current) =>
                  current ? { ...current, backupAvailable: true } : current,
                );
              }
            })
            .catch(() => {});
        }
        const nextLibrary = result.status === "loaded" ? result.library : fallbackLibrary;
        setLibrary(nextLibrary);
        const nextEntry = activeWorkflowEditorEntry(nextLibrary);
        setDocumentPath(nextEntry ? [{ documentId: nextEntry.id }] : []);
        setHistoryByDocumentId(
          nextEntry ? { [nextEntry.id]: createWorkflowEditorHistory(nextEntry.document) } : {},
        );
        setNameDraft(nextEntry?.name ?? "Untitled Workflow");
        setSelectedVersionId(nextEntry?.versions[0]?.id ?? "");
        setSaveState("saved");
      })
      .catch((error: unknown) => {
        if (canceled) {
          return;
        }
        const nextError =
          error instanceof Error ? error : new Error("Failed to load workflow library");
        onError?.(nextError);
        setLibrary(fallbackLibrary);
        const nextEntry = activeWorkflowEditorEntry(fallbackLibrary);
        setDocumentPath(nextEntry ? [{ documentId: nextEntry.id }] : []);
        setHistoryByDocumentId(
          nextEntry ? { [nextEntry.id]: createWorkflowEditorHistory(nextEntry.document) } : {},
        );
        setSaveState("error");
      })
      .finally(() => {
        if (!canceled) {
          setLoaded(true);
        }
      });

    return () => {
      canceled = true;
    };
  }, [fallbackLibrary, onError, storageAdapter]);

  useEffect(() => {
    // While a stored library awaits recovery, nothing overwrites it.
    if (!loaded || readOnly || storageRecovery) {
      return;
    }

    let canceled = false;
    setSaveState("saving");
    saveWorkflowEditorLibrary(storageAdapter, library)
      .then(() => {
        if (!canceled) {
          lastSaveOutcomeRef.current = "saved";
          setSaveState(importErrorRef.current ? "error" : "saved");
        }
      })
      .catch((error: unknown) => {
        if (!canceled) {
          lastSaveOutcomeRef.current = "error";
          setSaveState("error");
          onError?.(error instanceof Error ? error : new Error("Failed to save workflow library"));
        }
      });
    onLibraryChange?.(library);

    return () => {
      canceled = true;
    };
  }, [library, loaded, onError, onLibraryChange, readOnly, storageAdapter, storageRecovery]);

  useEffect(() => {
    setNameDraft(activeEntry?.name ?? "Untitled Workflow");
    setSelectedVersionId(activeEntry?.versions[0]?.id ?? "");
    // Returning to a level restores the selection it was left with (#257).
    setSelection(navigation.arrivalSelection() ?? emptyWorkflowEditorSelection);
    // navigation is recreated every render; the active entry decides when this runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEntry?.id]);

  useEffect(() => {
    if (!activeEntry) {
      return;
    }

    setHistoryByDocumentId((current) =>
      current[activeEntry.id]
        ? current
        : { ...current, [activeEntry.id]: createWorkflowEditorHistory(activeEntry.document) },
    );
  }, [activeEntry]);

  useEffect(() => {
    onDocumentPathChange?.(documentPath);
  }, [documentPath, onDocumentPathChange]);

  const normalizedSelection = normalizeWorkflowEditorSelection(activeDocument, selection);
  const selectedNodeId =
    normalizedSelection.primary?.type === "node"
      ? normalizedSelection.primary.id
      : (normalizedSelection.nodeIds[0] ?? null);
  const selectedEdgeId =
    normalizedSelection.primary?.type === "edge"
      ? normalizedSelection.primary.id
      : (normalizedSelection.edgeIds[0] ?? null);
  const selectionFingerprint = JSON.stringify(normalizedSelection);
  const documentPathEntries = documentPath.map((item) => ({
    documentId: item.documentId,
    entry: library.documents.find((candidate) => candidate.id === item.documentId) ?? null,
  }));
  const documentPathCrumbs = describeWorkflowEditorDocumentPath(library, documentPath, {
    nodeTemplates: nodeTemplates as unknown as readonly WorkflowEditorNodeTemplate<unknown>[],
    readOnly,
  });

  const updateLibrary = (nextLibrary: WorkflowEditorLibrary<TNodeData, TEdgeData>) => {
    setSaveState("dirty");
    setLibrary(nextLibrary);
  };
  /** Makes `path` the current level with `nextSelection`; the one entry point of navigation. */
  const activatePath = (
    path: WorkflowEditorDocumentPathItem[],
    nextSelection: WorkflowEditorSelectionState,
    sourceLibrary: WorkflowEditorLibrary<TNodeData, TEdgeData> = library,
  ) => {
    const entry = workflowEditorEntryForPath(sourceLibrary, path);
    if (!entry) {
      return;
    }
    setSelection(nextSelection);
    setDocumentPath(path);
    setHistoryByDocumentId((current) => ({
      ...current,
      [entry.id]: current[entry.id] ?? createWorkflowEditorHistory(entry.document),
    }));
    if (sourceLibrary !== library || library.activeDocumentId !== entry.id) {
      updateLibrary({ ...sourceLibrary, activeDocumentId: entry.id });
    }
  };
  const navigation = useWorkflowEditorDocumentNavigation<
    WorkflowEditorLibrary<TNodeData, TEdgeData>
  >({
    documentPath,
    selection: normalizedSelection,
    activate: activatePath,
  });
  const viewDocument = useWorkflowEditorLevelDocument(
    navigation,
    activeDocument,
    !!embeddedView || readOnly,
  );
  // A crumb or menu item that opened another level is gone afterwards; keyboard focus continues
  // on the canvas instead of falling back to the page (#257).
  const sectionRef = useRef<HTMLElement | null>(null);
  const previousNavigationKeyRef = useRef(navigation.key);
  useEffect(() => {
    if (previousNavigationKeyRef.current === navigation.key) return;
    previousNavigationKeyRef.current = navigation.key;
    const section = sectionRef.current;
    const active = section?.ownerDocument.activeElement;
    if (section && (!active || active === section.ownerDocument.body)) {
      section
        .querySelector<HTMLElement>("[data-slot='workflow-builder-surface']")
        ?.focus({ preventScroll: true });
    }
  }, [navigation.key]);
  const bundleTransfer = useWorkflowEditorBundleTransfer({
    library,
    activeEntry,
    readOnly,
    onError,
    onApply: (nextLibrary, plan) => {
      setSelection(emptyWorkflowEditorSelection);
      setDocumentPath([{ documentId: plan.rootDocumentId }]);
      setHistoryByDocumentId((current) => {
        const next = { ...current };
        for (const item of plan.items) {
          const entry = nextLibrary.documents.find((d) => d.id === item.targetDocumentId);
          if (entry && item.action !== "reuse") {
            next[entry.id] = resetWorkflowEditorHistory(entry.document);
          }
        }
        return next;
      });
      updateLibrary(nextLibrary);
    },
  });

  const downloadStoredLibrary = () => {
    if (storageRecovery) {
      downloadWorkflowEditorStoredData(storageRecovery.raw);
    }
  };
  const discardStoredLibrary = () => {
    setStorageRecovery(null);
    setSaveState("dirty");
  };
  const restoreBackupLibrary = async () => {
    const backup = await storageAdapter.loadBackup?.();
    if (backup?.status !== "loaded") {
      onError?.(new Error("No readable backup of the workflow library is available"));
      return;
    }
    const nextEntry = activeWorkflowEditorEntry(backup.library);
    setLibrary(backup.library);
    setDocumentPath(nextEntry ? [{ documentId: nextEntry.id }] : []);
    setHistoryByDocumentId(
      nextEntry ? { [nextEntry.id]: createWorkflowEditorHistory(nextEntry.document) } : {},
    );
    setStorageRecovery(null);
    setSaveState("dirty");
  };

  useEffect(() => {
    onSelectionChange?.(selectionStateToSingleSelection(activeDocument, normalizedSelection));
  }, [activeDocument, onSelectionChange, selectionFingerprint]);

  const updateActiveEntry = (
    updater: (
      entry: WorkflowEditorLibraryEntry<TNodeData, TEdgeData>,
    ) => WorkflowEditorLibraryEntry<TNodeData, TEdgeData>,
    options: { resetHistory?: boolean } = {},
  ) => {
    if (!activeEntry || readOnly) {
      return;
    }

    const nextEntry = updater(activeEntry);
    updateLibrary(upsertWorkflowEditorEntry(library, nextEntry, { activate: true }));
    if (options.resetHistory) {
      setHistoryByDocumentId((current) => ({
        ...current,
        [nextEntry.id]: resetWorkflowEditorHistory(nextEntry.document),
      }));
    }
  };

  /**
   * Commits the active view; `root` commits a whole document even in an iteration body view. A
   * `transient` frame of a gesture, such as a node drag, joins the gesture's one edit (#300).
   */
  const updateDocument = (
    document: WorkflowEditorDocument<TNodeData, TEdgeData>,
    options: { root?: boolean; transient?: boolean } = {},
  ) => {
    // A read-only composition view never writes back into its document (#257).
    if (!activeEntry || readOnly || (viewReadOnly && !options.root)) {
      return;
    }

    const nextRoot = options.root ? document : toRootDocument(document);
    const nextView = embeddedView && !options.root ? document : nextRoot;
    const nextHistory = commitWorkflowEditorHistory(history, nextRoot, {
      selectionBefore: normalizedSelection,
      selectionAfter: historySelection.selectionAfterEdit(
        normalizeWorkflowEditorSelection(nextView, normalizedSelection),
      ),
      ...(options.transient ? { transient: true } : {}),
    });
    setHistoryByDocumentId((current) => ({ ...current, [activeEntry.id]: nextHistory }));
    // Only an added edit takes the selection set next in this update.
    if (nextHistory.past !== history.past) {
      historySelection.recordEdit(activeEntry.id);
    }
    setSelection((current) => normalizeWorkflowEditorSelection(nextView, current));
    updateActiveEntry((entry) => ({
      ...entry,
      updatedAt: new Date().toISOString(),
      document: nextHistory.present,
    }));
  };
  const commitRootDocument = (document: WorkflowEditorDocument<TNodeData, TEdgeData>) =>
    updateDocument(document, { root: true });
  const versionComparison = useWorkflowEditorVersionComparison({
    activeEntry,
    activeDocument: rootDocument,
    selectedVersionId,
    readOnly,
    setSelection,
    commitDocument: commitRootDocument,
  });

  const selectDocument = (documentId: string) => {
    const entry = library.documents.find((candidate) => candidate.id === documentId);
    if (!entry) {
      return;
    }

    setSelection(emptyWorkflowEditorSelection);
    setDocumentPath([{ documentId: entry.id }]);
    setHistoryByDocumentId((current) => ({
      ...current,
      [entry.id]: current[entry.id] ?? createWorkflowEditorHistory(entry.document),
    }));
    updateLibrary({ ...library, activeDocumentId: entry.id });
  };

  const createDocument = () => {
    if (readOnly) {
      return;
    }

    const entry = createWorkflowEditorEntry<TNodeData, TEdgeData>({
      name: "Untitled Workflow",
    });
    setDocumentPath([{ documentId: entry.id }]);
    setHistoryByDocumentId((current) => ({
      ...current,
      [entry.id]: createWorkflowEditorHistory(entry.document),
    }));
    updateLibrary(upsertWorkflowEditorEntry(library, entry, { activate: true }));
  };

  const renameDocument = () => {
    if (!activeEntry || readOnly) {
      return;
    }

    updateLibrary(renameWorkflowEditorEntry(library, activeEntry.id, nameDraft));
  };

  const duplicateDocument = () => {
    if (!activeEntry || readOnly) {
      return;
    }

    const nextLibrary = duplicateWorkflowEditorEntry(library, activeEntry.id);
    const nextEntry = activeWorkflowEditorEntry(nextLibrary);
    setDocumentPath(nextEntry ? [{ documentId: nextEntry.id }] : []);
    setHistoryByDocumentId((current) =>
      nextEntry
        ? { ...current, [nextEntry.id]: resetWorkflowEditorHistory(nextEntry.document) }
        : current,
    );
    updateLibrary(nextLibrary);
  };

  const deleteDocument = () => {
    if (!activeEntry || readOnly) {
      return;
    }

    const nextLibrary = removeWorkflowEditorEntry(library, activeEntry.id);
    const nextPath = reconcileWorkflowEditorDocumentPath(nextLibrary, documentPath);
    const nextEntry = workflowEditorEntryForPath(nextLibrary, nextPath);
    setDocumentPath(nextPath);
    setHistoryByDocumentId((current) => {
      const { [activeEntry.id]: _removed, ...remaining } = current;
      return nextEntry && !remaining[nextEntry.id]
        ? { ...remaining, [nextEntry.id]: resetWorkflowEditorHistory(nextEntry.document) }
        : remaining;
    });
    updateLibrary({
      ...nextLibrary,
      activeDocumentId: nextEntry?.id ?? nextLibrary.activeDocumentId,
    });
  };

  const saveVersion = () => {
    updateActiveEntry((entry) => {
      const nextEntry = createWorkflowEditorVersion(entry, { maxVersions });
      setSelectedVersionId(nextEntry.versions[0]?.id ?? "");
      return nextEntry;
    });
  };

  // Restoring asks for confirmation and then commits the version as one undoable edit.
  const restoreVersion = () => versionComparison.actions.requestRestoreVersion();

  const undo = () => {
    if (!activeEntry || readOnly) {
      return;
    }

    if (!canUndoWorkflowEditorHistory(history)) {
      return;
    }

    const nextHistory = undoWorkflowEditorHistory(history);
    setHistoryByDocumentId((current) => ({ ...current, [activeEntry.id]: nextHistory }));
    historySelection.restore(nextHistory);
    updateActiveEntry((entry) => ({
      ...entry,
      updatedAt: new Date().toISOString(),
      document: nextHistory.present,
    }));
  };

  const redo = () => {
    if (!activeEntry || readOnly) {
      return;
    }

    if (!canRedoWorkflowEditorHistory(history)) {
      return;
    }

    const nextHistory = redoWorkflowEditorHistory(history);
    setHistoryByDocumentId((current) => ({ ...current, [activeEntry.id]: nextHistory }));
    historySelection.restore(nextHistory);
    updateActiveEntry((entry) => ({
      ...entry,
      updatedAt: new Date().toISOString(),
      document: nextHistory.present,
    }));
  };

  const exportDocument = () => {
    if (!activeEntry) {
      return;
    }

    const file = buildWorkflowEditorDocumentFileFromEntry(activeEntry);
    downloadWorkflowEditorDocumentJson(
      activeEntry.document,
      `${safeFilename(activeEntry.name)}.json`,
      {
        documentId: file.documentId,
        documentName: file.documentName,
        documentVersion: file.documentVersion,
        exportedAt: file.exportedAt,
      },
    );
  };

  const importDocument = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || readOnly) {
      return;
    }

    setImportError(null);
    try {
      const restored = await readWorkflowEditorDocumentFile<TNodeData, TEdgeData>(file);
      const entry = createWorkflowEditorEntry<TNodeData, TEdgeData>({
        name: restored.documentName ?? (file.name.replace(/\.json$/iu, "") || "Imported Workflow"),
        version: restored.documentVersion,
        updatedAt: restored.exportedAt,
        document: restored.document,
      });
      setDocumentPath([{ documentId: entry.id }]);
      setHistoryByDocumentId((current) => ({
        ...current,
        [entry.id]: resetWorkflowEditorHistory(entry.document),
      }));
      updateLibrary(upsertWorkflowEditorEntry(library, entry, { activate: true }));
    } catch (error) {
      const importFailure =
        error instanceof Error ? error : new Error("Failed to import workflow document");
      setSaveState("error");
      setImportError(importFailure.message);
      onError?.(importFailure);
    }
  };

  // Every nested level opens through `navigation` (#257), which remembers the level it leaves.
  const openWorkflowReference = (node: WorkflowEditorNode<TNodeData>) => {
    if (!enableNestedWorkflows || !canOpenNestedWorkflow) {
      return;
    }

    const targetEntry = resolveWorkflowEditorDocumentReference(library, node.workflowRef);
    if (!targetEntry) {
      return;
    }

    navigation.open({ documentId: targetEntry.id, referenceNodeId: node.id }, node.id);
  };

  const createWorkflowReference = (node: WorkflowEditorNode<TNodeData>) => {
    if (!activeEntry || viewReadOnly || !enableNestedWorkflows || !canOpenNestedWorkflow) {
      return;
    }

    const childEntry = createWorkflowEditorEntry<TNodeData, TEdgeData>({
      name: `${node.label} Workflow`,
    });
    const nextParentDocument = toRootDocument(
      updateWorkflowEditorNodeWorkflowReference(activeDocument, node.id, {
        documentId: childEntry.id,
      }),
    );
    const nextParentHistory = commitWorkflowEditorHistory(history, nextParentDocument, {
      selectionBefore: normalizedSelection,
    });
    const nextParentEntry = {
      ...activeEntry,
      updatedAt: new Date().toISOString(),
      document: nextParentHistory.present,
    };
    const nextLibrary = upsertWorkflowEditorEntry(
      upsertWorkflowEditorEntry(library, nextParentEntry),
      childEntry,
      { activate: true },
    );

    setHistoryByDocumentId((current) => ({ ...current, [activeEntry.id]: nextParentHistory }));
    navigation.open({ documentId: childEntry.id, referenceNodeId: node.id }, node.id, nextLibrary);
  };

  /** Opens an iteration body (#94) or a composition (#257, read-only) in its own view. */
  const openEmbeddedView = (node: WorkflowEditorNode<TNodeData>) => {
    if (!activeEntry || (!node.composition && !isWorkflowEditorIterationNode(node))) {
      return;
    }
    navigation.open({ documentId: activeEntry.id, nodeId: node.id }, node.id);
  };
  const openNestedLevel = (node: WorkflowEditorNode<TNodeData>) => {
    if (!isWorkflowEditorIterationNode(node) && node.workflowRef?.documentId) {
      openWorkflowReference(node);
    } else {
      openEmbeddedView(node);
    }
  };
  const workflowReferenceUnavailableReason =
    enableNestedWorkflows && !canOpenNestedWorkflow
      ? `Nested workflows open at most ${Math.max(1, maxNestedWorkflowDepth)} levels deep. Return to a parent level to open this reference.`
      : undefined;
  const iterationBodyNode = embeddedView?.kind === "iteration-body" ? embeddedView.node : undefined;
  const iterationBody = iterationBodyNode
    ? {
        node: iterationBodyNode as WorkflowEditorNode<Record<string, unknown>>,
        diagnostics: validateWorkflowEditorIterationNode(iterationBodyNode, {
          ...(typeDefinitions ? { typeDefinitions } : {}),
          ...(rootDocument.typeDeclarations !== undefined
            ? { typeDeclarations: rootDocument.typeDeclarations }
            : {}),
        }),
        ...(viewReadOnly
          ? {}
          : {
              onBoundariesChange: (boundaries: Partial<WorkflowEditorIterationBoundaries>) =>
                commitRootDocument(
                  updateWorkflowEditorIterationBoundaries(
                    rootDocument,
                    iterationBodyPath,
                    boundaries,
                  ),
                ),
            }),
      }
    : undefined;

  const documentTabs = useWorkflowEditorDocumentTabs({
    library,
    documentPath,
    activatePath: navigation.goTo,
    updateLibrary: (nextLibrary) => setLibrary(nextLibrary),
  });

  const selectDocumentPathItem = navigation.goToIndex;

  const importDocumentFromFile = async (file: File) => {
    if (readOnly) {
      return;
    }

    setImportError(null);
    try {
      const restored = await readWorkflowEditorDocumentFile<TNodeData, TEdgeData>(file);
      const entry = createWorkflowEditorEntry<TNodeData, TEdgeData>({
        name: restored.documentName ?? (file.name.replace(/\.json$/iu, "") || "Imported Workflow"),
        version: restored.documentVersion,
        updatedAt: restored.exportedAt,
        document: restored.document,
      });
      setDocumentPath([{ documentId: entry.id }]);
      setHistoryByDocumentId((current) => ({
        ...current,
        [entry.id]: resetWorkflowEditorHistory(entry.document),
      }));
      updateLibrary(upsertWorkflowEditorEntry(library, entry, { activate: true }));
    } catch (error) {
      const importFailure =
        error instanceof Error ? error : new Error("Failed to import workflow document");
      setSaveState("error");
      setImportError(importFailure.message);
      onError?.(importFailure);
    }
  };

  const workbenchController = useWorkflowWorkbenchController<TNodeData, TEdgeData, TTemplateData>({
    document: viewDocument,
    selectedNodeId,
    selectedEdgeId,
    selectedNodeIds: normalizedSelection.nodeIds,
    selectedEdgeIds: normalizedSelection.edgeIds,
    selectedGroupIds: normalizedSelection.groupIds,
    readOnly: viewReadOnly,
    nodeTemplates,
    typeDefinitions,
    portTypeColors: resolvedSettings.editor.portTypeColors,
    documentReferences: documentReferenceOptions,
    onOpenWorkflowReference: canOpenNestedWorkflow ? openWorkflowReference : undefined,
    onCreateWorkflowReference: canOpenNestedWorkflow ? createWorkflowReference : undefined,
    onOpenIterationBody: openEmbeddedView,
    onOpenComposition: openEmbeddedView,
    ...(documentPath.length > 1 ? { onOpenParent: navigation.openParent } : {}),
    onViewportChange: navigation.rememberViewport,
    ...(workflowReferenceUnavailableReason ? { workflowReferenceUnavailableReason } : {}),
    ...(iterationBody ? { iterationBody } : {}),
    onDocumentChange: updateDocument,
    onSelectionChange,
    onSelectionStateChange: historySelection.setSelection,
    renderNodeTemplate,
    renderInspector,
    renderToolbarActions,
    showGraphStats: showWorkbenchStats,
    showShortcutHint: !compactControls,
  });

  const catalogController = createWorkflowEditorCatalogController<
    TNodeData,
    TEdgeData,
    TTemplateData,
    TAppSettings
  >({
    settings: resolvedSettings,
    settingsFields,
    typeDefinitions,
    nodeTemplates,
    onSettingsChange,
    onTypeDefinitionsChange: withWorkflowEditorCatalogReprojection(
      onTypeDefinitionsChange,
      readOnly ? undefined : activeDocument,
      updateDocument,
    ),
    onNodeTemplatesChange,
  });

  const editorController = {
    activeDocument,
    activeEntry,
    catalog: catalogController,
    documentPath,
    documentPathEntries,
    documentPathCrumbs,
    documentReferenceOptions,
    documentProblems,
    history,
    importError,
    bundleImport: bundleTransfer.bundleImport,
    bundleError: bundleTransfer.bundleError,
    tabs: documentTabs.tabs,
    comparison: versionComparison.comparison,
    pendingRestore: versionComparison.pendingRestore,
    storageRecovery,
    library,
    nameDraft,
    readOnly,
    saveState,
    selectedVersionId,
    selection: normalizedSelection,
    settings: resolvedSettings,
    workbench: workbenchController,
    actions: {
      createDocument,
      createWorkflowReference,
      deleteDocument,
      dismissImportError: () => {
        setImportError(null);
        // Show the last persistence outcome again unless a save is still running.
        setSaveState((current) => (current === "error" ? lastSaveOutcomeRef.current : current));
      },
      ...bundleTransfer.actions,
      ...versionComparison.actions,
      ...documentTabs.actions,
      duplicateDocument,
      exportDocument,
      importDocumentFromFile,
      openWorkflowReference,
      redo,
      renameDocument,
      downloadStoredLibrary,
      discardStoredLibrary,
      restoreBackupLibrary,
      repairDocument: () => updateDocument(repairWorkflowEditorDocument(activeDocument).document),
      restoreVersion,
      saveVersion,
      selectDocument,
      selectDocumentPathItem,
      openNestedLevel,
      setNameDraft,
      setSelectedVersionId,
      setSelection: historySelection.setSelection,
      undo,
      updateActiveDocument: updateDocument,
    },
  } satisfies WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;

  const updatePortTypeColors = (colors: Readonly<Record<string, string>>) => {
    catalogController.actions.updateBuiltInSetting("portTypeColors", colors);
  };
  const documentControlsChrome =
    chrome?.documentControls ?? (compactControls ? "compact-menu" : "default");
  const documentPathChrome = chrome?.documentPath ?? "default";

  return (
    <section
      ref={sectionRef}
      className={cn(layout === "unstyled" ? "min-w-0" : "grid gap-3", className)}
      data-testid="workflow-editor"
    >
      {renderChrome?.(editorController)}
      {typeof documentControlsChrome === "function" ? (
        documentControlsChrome(editorController)
      ) : documentControlsChrome === "hidden" ||
        layout === "unstyled" ? null : documentControlsChrome === "compact-menu" ? (
        <WorkbenchToolbar className="flex flex-wrap items-center justify-between gap-2 border border-border bg-background px-2 py-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  data-workflow-document-menu-trigger=""
                  className="min-w-0 max-w-full font-semibold"
                >
                  <span className="truncate">{activeEntry?.name ?? "Workflow"}</span>
                  <ChevronDownIcon aria-hidden="true" className="text-muted-foreground" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                aria-label="Workflow document menu"
                align="start"
                className="z-[22000] w-80 p-3"
                onCloseAutoFocus={(event) => event.preventDefault()}
              >
                <div className="grid gap-3" onKeyDown={(event) => event.stopPropagation()}>
                  <div className="grid gap-1.5">
                    <h2 className="text-sm font-semibold">Workflow</h2>
                    <select
                      aria-label="Workflow document"
                      className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                      value={activeEntry?.id ?? ""}
                      disabled={library.documents.length === 0}
                      onChange={(event) => documentTabs.actions.openDocument(event.target.value)}
                    >
                      {library.documents.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid gap-1.5">
                    <Input
                      aria-label="Document name"
                      className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                      value={nameDraft}
                      disabled={readOnly || !activeEntry}
                      onChange={(event) => setNameDraft(event.target.value)}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={readOnly || !activeEntry}
                      onClick={renameDocument}
                    >
                      Rename
                    </Button>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={readOnly}
                      onClick={createDocument}
                    >
                      New
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={readOnly || !activeEntry}
                      onClick={duplicateDocument}
                    >
                      Duplicate
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={readOnly || !activeEntry || library.documents.length <= 1}
                      onClick={deleteDocument}
                    >
                      Delete
                    </Button>
                  </div>

                  <hr className="border-border" />

                  <div className="grid gap-1.5">
                    <h2 className="text-sm font-semibold">Versions and files</h2>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={readOnly || !activeEntry}
                        onClick={saveVersion}
                      >
                        Save version
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={readOnly || !selectedVersionId}
                        onClick={restoreVersion}
                      >
                        Restore
                      </Button>
                      <WorkflowEditorCompareVersionsButton controller={editorController} />
                    </div>
                    <select
                      aria-label="Saved versions"
                      className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                      value={selectedVersionId}
                      disabled={readOnly || !activeEntry || activeEntry.versions.length === 0}
                      onChange={(event) => setSelectedVersionId(event.target.value)}
                    >
                      <option value="">No saved versions</option>
                      {activeEntry?.versions.map((version) => (
                        <option key={version.id} value={version.id}>
                          v{version.version} {version.name}
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        ref={importInputRef}
                        aria-label="Import workflow JSON"
                        className="hidden"
                        type="file"
                        accept="application/json,.json"
                        disabled={readOnly}
                        onChange={importDocument}
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={readOnly}
                        onClick={() => importInputRef.current?.click()}
                      >
                        Import JSON
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!activeEntry}
                        onClick={exportDocument}
                      >
                        Export JSON
                      </Button>
                      <WorkflowEditorBundleTransferButtons controller={editorController} />
                    </div>
                  </div>

                  {renderCompactMenuActions ? (
                    <>
                      <hr className="border-border" />
                      <div className="grid gap-2">{renderCompactMenuActions()}</div>
                    </>
                  ) : null}

                  <hr className="border-border" />

                  <div className="grid gap-1.5 text-xs text-muted-foreground">
                    <h2 className="text-sm font-semibold text-foreground">Hotkeys</h2>
                    <div className="flex justify-between gap-3">
                      <span>Duplicate selection</span>
                      <span>
                        {formatEditorShortcutLabel(defaultWorkflowWorkbenchHotkeys.duplicateNode)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span>Copy selection</span>
                      <span>
                        {formatEditorShortcutLabel(defaultWorkflowWorkbenchHotkeys.copySelection)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span>Paste selection</span>
                      <span>
                        {formatEditorShortcutLabel(defaultWorkflowWorkbenchHotkeys.pasteSelection)}
                      </span>
                    </div>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
            {documentTabs.tabs.length > 1 || documentPath.length > 1 ? (
              <WorkflowEditorDocumentTabs controller={editorController} showOpenSelect={false} />
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={readOnly || !canUndoWorkflowEditorHistory(history)}
              onClick={undo}
              aria-label="Undo"
            >
              <Undo2Icon aria-hidden="true" />
              <span className="max-sm:sr-only">Undo</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={readOnly || !canRedoWorkflowEditorHistory(history)}
              onClick={redo}
              aria-label="Redo"
            >
              <Redo2Icon aria-hidden="true" />
              <span className="max-sm:sr-only">Redo</span>
            </Button>
            {/* The routine saved state is quiet text; only states that need attention are badges. */}
            {saveState === "saved" || saveState === "loading" ? (
              <span
                data-testid="save-state"
                data-save-state={saveState}
                className="px-1 text-xs text-muted-foreground"
              >
                {formatSaveState(saveState)}
              </span>
            ) : (
              <Badge
                variant={saveState === "error" ? "outline" : "secondary"}
                data-testid="save-state"
                data-save-state={saveState}
                className={cn(saveState === "error" && "border-destructive/60 text-destructive")}
              >
                {formatSaveState(saveState)}
              </Badge>
            )}
          </div>
          <WorkflowEditorImportErrorAlert controller={editorController} />
          <WorkflowEditorBundleTransferStatus controller={editorController} />
          <WorkflowEditorVersionComparison controller={editorController} />
          <WorkflowEditorStorageRecoveryAlert controller={editorController} />
          <WorkflowEditorDocumentProblems controller={editorController} />
        </WorkbenchToolbar>
      ) : (
        <>
          <WorkbenchToolbar className="flex flex-wrap items-center justify-between gap-3 border border-border bg-background px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <WorkflowEditorDocumentTabs controller={editorController} />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly}
                onClick={createDocument}
              >
                New
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly || !activeEntry}
                onClick={duplicateDocument}
              >
                Duplicate document
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly || !activeEntry || library.documents.length <= 1}
                onClick={deleteDocument}
              >
                Delete document
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={saveState === "error" ? "outline" : "secondary"}
                data-testid="save-state"
              >
                {formatSaveState(saveState)}
              </Badge>
              {showDocumentStats ? (
                <>
                  <Badge variant="outline" data-testid="active-node-count">
                    {activeDocument.nodes.length} nodes
                  </Badge>
                  <Badge variant="outline" data-testid="active-edge-count">
                    {activeDocument.edges.length} edges
                  </Badge>
                </>
              ) : null}
            </div>
          </WorkbenchToolbar>

          <WorkbenchToolbar className="flex flex-wrap items-center justify-between gap-3 border border-border bg-background px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label="Document name"
                className="h-9 min-w-48 rounded-md border border-input bg-background px-2 text-sm"
                value={nameDraft}
                disabled={readOnly || !activeEntry}
                onChange={(event) => setNameDraft(event.target.value)}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly || !activeEntry}
                onClick={renameDocument}
              >
                Rename
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly || !canUndoWorkflowEditorHistory(history)}
                onClick={undo}
                aria-label="Undo"
              >
                Undo
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly || !canRedoWorkflowEditorHistory(history)}
                onClick={redo}
                aria-label="Redo"
              >
                Redo
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly || !activeEntry}
                onClick={saveVersion}
              >
                Save version
              </Button>
              <select
                aria-label="Saved versions"
                className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                value={selectedVersionId}
                disabled={readOnly || !activeEntry || activeEntry.versions.length === 0}
                onChange={(event) => setSelectedVersionId(event.target.value)}
              >
                <option value="">No saved versions</option>
                {activeEntry?.versions.map((version) => (
                  <option key={version.id} value={version.id}>
                    v{version.version} {version.name}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly || !selectedVersionId}
                onClick={restoreVersion}
              >
                Restore version
              </Button>
              <WorkflowEditorCompareVersionsButton controller={editorController} />
              <input
                ref={importInputRef}
                aria-label="Import workflow JSON"
                className="hidden"
                type="file"
                accept="application/json,.json"
                disabled={readOnly}
                onChange={importDocument}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly}
                onClick={() => importInputRef.current?.click()}
              >
                Import JSON
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!activeEntry}
                onClick={exportDocument}
              >
                Export JSON
              </Button>
              <WorkflowEditorBundleTransferButtons controller={editorController} />
            </div>
            <WorkflowEditorImportErrorAlert controller={editorController} />
            <WorkflowEditorBundleTransferStatus controller={editorController} />
            <WorkflowEditorVersionComparison controller={editorController} />
            <WorkflowEditorStorageRecoveryAlert controller={editorController} />
            <WorkflowEditorDocumentProblems controller={editorController} />
          </WorkbenchToolbar>
        </>
      )}

      {typeof documentPathChrome === "function" ? (
        documentPathChrome(editorController)
      ) : documentPathChrome === "hidden" || layout === "unstyled" ? null : enableNestedWorkflows &&
        showDocumentPath &&
        documentPathChrome === "breadcrumb" ? (
        <WorkbenchToolbar
          className="flex flex-wrap items-center gap-2 border border-border bg-background px-3 py-2"
          aria-label="Workflow path"
        >
          <span className="text-xs text-muted-foreground">Path</span>
          {documentPathEntries.map((item, index) => (
            <Button
              key={`${item.documentId}-${index}`}
              type="button"
              size="sm"
              variant={index === documentPathEntries.length - 1 ? "secondary" : "ghost"}
              disabled={!item.entry || index === documentPathEntries.length - 1}
              onClick={() => selectDocumentPathItem(index)}
            >
              {documentPathCrumbs[index]?.label ??
                item.entry?.name ??
                `Missing: ${item.documentId}`}
            </Button>
          ))}
        </WorkbenchToolbar>
      ) : null}

      <div className="relative grid min-h-0 min-w-0">
        <WorkflowWorkbench
          document={viewDocument}
          selectedNodeId={selectedNodeId}
          selectedEdgeId={selectedEdgeId}
          selectedNodeIds={normalizedSelection.nodeIds}
          selectedEdgeIds={normalizedSelection.edgeIds}
          selectedGroupIds={normalizedSelection.groupIds}
          readOnly={viewReadOnly}
          nodeTemplates={nodeTemplates}
          typeDefinitions={typeDefinitions}
          portTypeColors={resolvedSettings.editor.portTypeColors}
          sharedTemplates={
            onNodeTemplatesChange
              ? {
                  // Publishing adds an immutable revision to the host catalog (#65, TECH-001).
                  onPublish: (template) =>
                    onNodeTemplatesChange([
                      ...nodeTemplates,
                      template as unknown as WorkflowEditorNodeTemplate<TTemplateData>,
                    ]),
                  listInstances: (templateId) =>
                    listWorkflowEditorLinkedInstances(
                      library.documents as unknown as Parameters<
                        typeof listWorkflowEditorLinkedInstances
                      >[0],
                      templateId,
                      nodeTemplates as unknown as Parameters<
                        typeof listWorkflowEditorLinkedInstances
                      >[2],
                    ),
                }
              : undefined
          }
          documentReferences={documentReferenceOptions}
          chrome={{
            ...(chrome?.workbenchToolbar ? { toolbar: chrome.workbenchToolbar } : {}),
            ...(chrome?.palette ? { palette: chrome.palette } : {}),
            ...(chrome?.inspector ? { inspector: chrome.inspector } : {}),
          }}
          layout={layout}
          onOpenWorkflowReference={canOpenNestedWorkflow ? openWorkflowReference : undefined}
          onCreateWorkflowReference={canOpenNestedWorkflow ? createWorkflowReference : undefined}
          onOpenIterationBody={openEmbeddedView}
          onOpenComposition={openEmbeddedView}
          onOpenParent={documentPath.length > 1 ? navigation.openParent : undefined}
          onViewportChange={navigation.rememberViewport}
          workflowReferenceUnavailableReason={workflowReferenceUnavailableReason}
          iterationBody={iterationBody}
          execution={execution}
          inspectorFieldRenderers={inspectorFieldRenderers}
          triggerActivation={boundTriggerActivation}
          humanTasks={humanTasks}
          artifactAccess={artifactAccess}
          inputProfiles={
            activeEntry
              ? {
                  profiles: activeEntry.inputProfiles ?? [],
                  onChange: (profiles) =>
                    updateActiveEntry((entry) => ({
                      ...entry,
                      ...(profiles.length
                        ? { inputProfiles: profiles }
                        : { inputProfiles: undefined }),
                    })),
                  ...(onRunWorkflow
                    ? {
                        onRun: (values, profile) =>
                          onRunWorkflow(values, profile, {
                            documentId: activeEntry.id,
                            document: activeEntry.document,
                          }),
                      }
                    : {}),
                  ...(onTestWorkflow
                    ? {
                        onTest: (values, profile, options) =>
                          onTestWorkflow(values, profile, options, {
                            documentId: activeEntry.id,
                            document: activeEntry.document,
                          }),
                      }
                    : {}),
                }
              : undefined
          }
          formatExecutionLabel={formatExecutionLabel}
          renderExecutionDetails={renderExecutionDetails}
          onDocumentChange={updateDocument}
          onSelectionChange={onSelectionChange}
          onSelectionStateChange={historySelection.setSelection}
          history={{
            canUndo: canUndoWorkflowEditorHistory(history),
            canRedo: canRedoWorkflowEditorHistory(history),
            undo,
            redo,
          }}
          renderNodeTemplate={renderNodeTemplate}
          renderInspector={renderInspector}
          renderToolbarActions={(context) => (
            <>
              <EditorToolbarButton
                label="Types"
                icon={<BracesIcon aria-hidden="true" />}
                showLabel
                variant={showTypes ? "secondary" : "ghost"}
                aria-expanded={showTypes}
                onClick={() => setShowTypes(!showTypes)}
              />
              {renderToolbarActions?.(context)}
            </>
          )}
          showGraphStats={showWorkbenchStats}
          showShortcutHint={!compactControls}
        />
        {showTypes ? (
          <aside
            aria-label="Workflow types"
            className="absolute bottom-0 right-0 top-10 z-[21000] grid w-80 max-w-full content-start gap-3 overflow-auto rounded-md border border-border bg-card p-3 shadow-md"
          >
            <h2 className="sr-only">Workflow types</h2>
            <Button type="button" size="sm" variant="outline" onClick={() => setShowTypes(false)}>
              Close types
            </Button>
            <NativeWorkflowTypes
              key={`${activeEntry?.id}:${activeDocument.typeDeclarations ?? ""}`}
              document={activeDocument}
              definitions={typeDefinitions ?? []}
              selectedNodeId={normalizedSelection.nodeIds[0]}
              readOnly={readOnly}
              portTypeColors={resolvedSettings.editor.portTypeColors}
              onPortTypeColorsChange={
                catalogController.writable.settings ? updatePortTypeColors : undefined
              }
              onChange={updateDocument}
            />
          </aside>
        ) : null}
      </div>
    </section>
  );
}

export type WorkflowEditorControllerProps<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
> = WorkflowEditorProps<TNodeData, TEdgeData, TTemplateData, TAppSettings>;

export function useWorkflowEditorController<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>({
  storageKey = defaultWorkflowEditorStorageKey,
  initialLibrary,
  storage,
  nodeTemplates = defaultWorkflowEditorNodeTemplates as ReadonlyArray<
    WorkflowWorkbenchPaletteItem<TTemplateData>
  >,
  onNodeTemplatesChange,
  readOnly: readOnlyProp,
  typeDefinitions,
  onTypeDefinitionsChange,
  maxVersions: maxVersionsProp,
  enableNestedWorkflows: enableNestedWorkflowsProp,
  maxNestedWorkflowDepth: maxNestedWorkflowDepthProp,
  showDocumentPath: showDocumentPathProp,
  showDocumentStats: showDocumentStatsProp,
  showWorkbenchStats: showWorkbenchStatsProp,
  compactControls: compactControlsProp,
  settings,
  settingsFields = [],
  onSettingsChange,
  onLibraryChange,
  onDocumentPathChange,
  onError,
  onSelectionChange,
  renderNodeTemplate,
  renderInspector,
  renderToolbarActions,
}: WorkflowEditorControllerProps<TNodeData, TEdgeData, TTemplateData, TAppSettings>) {
  const resolvedSettings = resolveWorkflowEditorSettings<TAppSettings>({
    compactControls: compactControlsProp,
    enableNestedWorkflows: enableNestedWorkflowsProp,
    maxNestedWorkflowDepth: maxNestedWorkflowDepthProp,
    maxVersions: maxVersionsProp,
    readOnly: readOnlyProp,
    settings,
    showDocumentPath: showDocumentPathProp,
    showDocumentStats: showDocumentStatsProp,
    showWorkbenchStats: showWorkbenchStatsProp,
  });
  const {
    compactControls,
    enableNestedWorkflows,
    maxNestedWorkflowDepth,
    maxVersions,
    readOnly,
    showWorkbenchStats,
  } = resolvedSettings.editor;
  const fallbackLibrary = useMemo(
    () => initialLibrary ?? createWorkflowEditorLibrary<TNodeData, TEdgeData>(),
    [initialLibrary],
  );
  const storageAdapter = useMemo(
    () => storage ?? createLocalStorageWorkflowEditorStorage<TNodeData, TEdgeData>(storageKey),
    [storage, storageKey],
  );
  const [library, setLibrary] =
    useState<WorkflowEditorLibrary<TNodeData, TEdgeData>>(fallbackLibrary);
  const [loaded, setLoaded] = useState(false);
  const [storageRecovery, setStorageRecovery] = useState<WorkflowEditorStorageRecovery | null>(
    null,
  );
  const [saveState, setSaveState] = useState<SaveState>("loading");
  const [importError, setImportError] = useState<string | null>(null);
  // A rejected import keeps the badge on "Save error" until it is dismissed or replaced, even when
  // a save that was already in flight completes afterwards (#87).
  const importErrorRef = useRef<string | null>(null);
  importErrorRef.current = importError;
  const lastSaveOutcomeRef = useRef<"saved" | "error">("saved");
  const [selection, setSelection] = useState<WorkflowEditorSelectionState>(
    emptyWorkflowEditorSelection,
  );
  const initialActiveEntry = activeWorkflowEditorEntry(fallbackLibrary);
  const [documentPath, setDocumentPath] = useState<WorkflowEditorDocumentPathItem[]>(() =>
    initialActiveEntry ? [{ documentId: initialActiveEntry.id }] : [],
  );
  const [historyByDocumentId, setHistoryByDocumentId] = useState<
    Record<string, WorkflowEditorHistoryState<TNodeData, TEdgeData>>
  >(() =>
    initialActiveEntry
      ? { [initialActiveEntry.id]: createWorkflowEditorHistory(initialActiveEntry.document) }
      : {},
  );
  const historySelection = useWorkflowEditorHistorySelection({
    setSelection,
    setHistoryByDocumentId,
  });
  const activeEntry = workflowEditorEntryForPath(library, documentPath);
  const [nameDraft, setNameDraft] = useState(activeEntry?.name ?? "Untitled Workflow");
  const [selectedVersionId, setSelectedVersionId] = useState(activeEntry?.versions[0]?.id ?? "");
  const rootDocument = useMemo(
    () => activeEntry?.document ?? createBlankWorkflowEditorDocument<TNodeData, TEdgeData>(),
    [activeEntry?.document],
  );
  // A nested level (#94, #257) shows an iteration body or a composition stored in the document.
  const {
    embeddedPath: iterationBodyPath,
    view: embeddedView,
    activeDocument,
  } = useWorkflowEditorEmbeddedView({
    rootDocument,
    documentPath,
    nodeTemplates: nodeTemplates as unknown as readonly WorkflowEditorNodeTemplate<unknown>[],
    setDocumentPath,
  });
  // Only iteration bodies are edited in place; a composition, or anything inside one, is
  // read-only, because its boundaries define the composed node's ports.
  const viewReadOnly = readOnly || (embeddedView ? !embeddedView.editable : false);
  const toRootDocument = (document: WorkflowEditorDocument<TNodeData, TEdgeData>) =>
    embeddedView?.editable
      ? setWorkflowEditorIterationBodyDocument(rootDocument, iterationBodyPath, document)
      : document;
  const history =
    (activeEntry ? historyByDocumentId[activeEntry.id] : undefined) ??
    createWorkflowEditorHistory(activeDocument);
  const documentProblems = useMemo(
    () =>
      validateWorkflowEditorDocument(activeDocument, {
        policy: workflowEditorValidationPolicies.import,
      }).filter((diagnostic) => diagnostic.severity === "warning"),
    [activeDocument],
  );
  const documentReferenceOptions = enableNestedWorkflows
    ? listWorkflowEditorDocumentReferenceOptions(library)
    : undefined;
  const canOpenNestedWorkflow =
    documentPath.filter((item) => !item.nodeId).length < Math.max(1, maxNestedWorkflowDepth);
  const normalizedSelection = normalizeWorkflowEditorSelection(activeDocument, selection);
  const selectedNodeId =
    normalizedSelection.primary?.type === "node"
      ? normalizedSelection.primary.id
      : (normalizedSelection.nodeIds[0] ?? null);
  const selectedEdgeId =
    normalizedSelection.primary?.type === "edge"
      ? normalizedSelection.primary.id
      : (normalizedSelection.edgeIds[0] ?? null);
  const documentPathEntries = documentPath.map((item) => ({
    documentId: item.documentId,
    entry: library.documents.find((candidate) => candidate.id === item.documentId) ?? null,
  }));
  const documentPathCrumbs = describeWorkflowEditorDocumentPath(library, documentPath, {
    nodeTemplates: nodeTemplates as unknown as readonly WorkflowEditorNodeTemplate<unknown>[],
    readOnly,
  });

  const updateLibrary = (nextLibrary: WorkflowEditorLibrary<TNodeData, TEdgeData>) => {
    setSaveState("dirty");
    setLibrary(nextLibrary);
  };
  /** Makes `path` the current level with `nextSelection`; the one entry point of navigation. */
  const activatePath = (
    path: WorkflowEditorDocumentPathItem[],
    nextSelection: WorkflowEditorSelectionState,
    sourceLibrary: WorkflowEditorLibrary<TNodeData, TEdgeData> = library,
  ) => {
    const entry = workflowEditorEntryForPath(sourceLibrary, path);
    if (!entry) {
      return;
    }
    setSelection(nextSelection);
    setDocumentPath(path);
    setHistoryByDocumentId((current) => ({
      ...current,
      [entry.id]: current[entry.id] ?? createWorkflowEditorHistory(entry.document),
    }));
    if (sourceLibrary !== library || library.activeDocumentId !== entry.id) {
      updateLibrary({ ...sourceLibrary, activeDocumentId: entry.id });
    }
  };
  const navigation = useWorkflowEditorDocumentNavigation<
    WorkflowEditorLibrary<TNodeData, TEdgeData>
  >({
    documentPath,
    selection: normalizedSelection,
    activate: activatePath,
  });
  const viewDocument = useWorkflowEditorLevelDocument(
    navigation,
    activeDocument,
    !!embeddedView || readOnly,
  );
  const bundleTransfer = useWorkflowEditorBundleTransfer({
    library,
    activeEntry,
    readOnly,
    onError,
    onApply: (nextLibrary, plan) => {
      setSelection(emptyWorkflowEditorSelection);
      setDocumentPath([{ documentId: plan.rootDocumentId }]);
      setHistoryByDocumentId((current) => {
        const next = { ...current };
        for (const item of plan.items) {
          const entry = nextLibrary.documents.find((d) => d.id === item.targetDocumentId);
          if (entry && item.action !== "reuse") {
            next[entry.id] = resetWorkflowEditorHistory(entry.document);
          }
        }
        return next;
      });
      updateLibrary(nextLibrary);
    },
  });

  const downloadStoredLibrary = () => {
    if (storageRecovery) {
      downloadWorkflowEditorStoredData(storageRecovery.raw);
    }
  };
  const discardStoredLibrary = () => {
    setStorageRecovery(null);
    setSaveState("dirty");
  };
  const restoreBackupLibrary = async () => {
    const backup = await storageAdapter.loadBackup?.();
    if (backup?.status !== "loaded") {
      onError?.(new Error("No readable backup of the workflow library is available"));
      return;
    }
    const nextEntry = activeWorkflowEditorEntry(backup.library);
    setLibrary(backup.library);
    setDocumentPath(nextEntry ? [{ documentId: nextEntry.id }] : []);
    setHistoryByDocumentId(
      nextEntry ? { [nextEntry.id]: createWorkflowEditorHistory(nextEntry.document) } : {},
    );
    setStorageRecovery(null);
    setSaveState("dirty");
  };

  useEffect(() => {
    let canceled = false;
    setLoaded(false);
    setSaveState("loading");
    loadWorkflowEditorLibrary(storageAdapter)
      .then((result) => {
        if (canceled) {
          return;
        }
        // Unreadable stored data is kept untouched; the editor opens its defaults in memory.
        if (result.status === "loaded" || result.status === "empty") {
          setStorageRecovery(null);
        } else {
          setStorageRecovery({ ...result, backupAvailable: false });
          onError?.(
            new Error(
              result.diagnostics[0]?.message ?? "Saved workflow library could not be loaded",
            ),
          );
          void storageAdapter
            .loadBackup?.()
            .then((backup) => {
              if (!canceled && backup.status === "loaded") {
                setStorageRecovery((current) =>
                  current ? { ...current, backupAvailable: true } : current,
                );
              }
            })
            .catch(() => {});
        }
        const nextLibrary = result.status === "loaded" ? result.library : fallbackLibrary;
        const nextEntry = activeWorkflowEditorEntry(nextLibrary);
        setLibrary(nextLibrary);
        setDocumentPath(nextEntry ? [{ documentId: nextEntry.id }] : []);
        setHistoryByDocumentId(
          nextEntry ? { [nextEntry.id]: createWorkflowEditorHistory(nextEntry.document) } : {},
        );
        setNameDraft(nextEntry?.name ?? "Untitled Workflow");
        setSelectedVersionId(nextEntry?.versions[0]?.id ?? "");
        setSaveState("saved");
      })
      .catch((error: unknown) => {
        if (canceled) {
          return;
        }
        onError?.(error instanceof Error ? error : new Error("Failed to load workflow library"));
        setLibrary(fallbackLibrary);
        const nextEntry = activeWorkflowEditorEntry(fallbackLibrary);
        setDocumentPath(nextEntry ? [{ documentId: nextEntry.id }] : []);
        setHistoryByDocumentId(
          nextEntry ? { [nextEntry.id]: createWorkflowEditorHistory(nextEntry.document) } : {},
        );
        setSaveState("error");
      })
      .finally(() => {
        if (!canceled) {
          setLoaded(true);
        }
      });
    return () => {
      canceled = true;
    };
  }, [fallbackLibrary, onError, storageAdapter]);

  useEffect(() => {
    // While a stored library awaits recovery, nothing overwrites it.
    if (!loaded || readOnly || storageRecovery) {
      return;
    }
    let canceled = false;
    setSaveState("saving");
    saveWorkflowEditorLibrary(storageAdapter, library)
      .then(() => {
        if (!canceled) {
          lastSaveOutcomeRef.current = "saved";
          setSaveState(importErrorRef.current ? "error" : "saved");
        }
      })
      .catch((error: unknown) => {
        if (!canceled) {
          lastSaveOutcomeRef.current = "error";
          setSaveState("error");
          onError?.(error instanceof Error ? error : new Error("Failed to save workflow library"));
        }
      });
    onLibraryChange?.(library);
    return () => {
      canceled = true;
    };
  }, [library, loaded, onError, onLibraryChange, readOnly, storageAdapter, storageRecovery]);

  useEffect(() => {
    setNameDraft(activeEntry?.name ?? "Untitled Workflow");
    setSelectedVersionId(activeEntry?.versions[0]?.id ?? "");
    // Returning to a level restores the selection it was left with (#257).
    setSelection(navigation.arrivalSelection() ?? emptyWorkflowEditorSelection);
    // navigation is recreated every render; the active entry decides when this runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEntry?.id]);

  useEffect(() => {
    onDocumentPathChange?.(documentPath);
  }, [documentPath, onDocumentPathChange]);

  useEffect(() => {
    onSelectionChange?.(selectionStateToSingleSelection(activeDocument, normalizedSelection));
  }, [activeDocument, normalizedSelection, onSelectionChange]);

  const updateActiveEntry = (
    updater: (
      entry: WorkflowEditorLibraryEntry<TNodeData, TEdgeData>,
    ) => WorkflowEditorLibraryEntry<TNodeData, TEdgeData>,
    options: { resetHistory?: boolean } = {},
  ) => {
    if (!activeEntry || readOnly) {
      return;
    }
    const nextEntry = updater(activeEntry);
    updateLibrary(upsertWorkflowEditorEntry(library, nextEntry, { activate: true }));
    if (options.resetHistory) {
      setHistoryByDocumentId((current) => ({
        ...current,
        [nextEntry.id]: resetWorkflowEditorHistory(nextEntry.document),
      }));
    }
  };
  /**
   * Commits the active view; `root` commits a whole document even in an iteration body view. A
   * `transient` frame of a gesture, such as a node drag, joins the gesture's one edit (#300).
   */
  const updateActiveDocument = (
    document: WorkflowEditorDocument<TNodeData, TEdgeData>,
    options: { root?: boolean; transient?: boolean } = {},
  ) => {
    // A read-only composition view never writes back into its document (#257).
    if (!activeEntry || readOnly || (viewReadOnly && !options.root)) {
      return;
    }
    const nextRoot = options.root ? document : toRootDocument(document);
    const nextView = embeddedView && !options.root ? document : nextRoot;
    const nextHistory = commitWorkflowEditorHistory(history, nextRoot, {
      selectionBefore: normalizedSelection,
      selectionAfter: historySelection.selectionAfterEdit(
        normalizeWorkflowEditorSelection(nextView, normalizedSelection),
      ),
      ...(options.transient ? { transient: true } : {}),
    });
    setHistoryByDocumentId((current) => ({ ...current, [activeEntry.id]: nextHistory }));
    // Only an added edit takes the selection set next in this update.
    if (nextHistory.past !== history.past) {
      historySelection.recordEdit(activeEntry.id);
    }
    setSelection((current) => normalizeWorkflowEditorSelection(nextView, current));
    updateActiveEntry((entry) => ({
      ...entry,
      updatedAt: new Date().toISOString(),
      document: nextHistory.present,
    }));
  };
  const commitRootDocument = (document: WorkflowEditorDocument<TNodeData, TEdgeData>) =>
    updateActiveDocument(document, { root: true });
  const versionComparison = useWorkflowEditorVersionComparison({
    activeEntry,
    activeDocument: rootDocument,
    selectedVersionId,
    readOnly,
    setSelection,
    commitDocument: commitRootDocument,
  });
  const selectDocument = (documentId: string) => {
    const entry = library.documents.find((candidate) => candidate.id === documentId);
    if (!entry) {
      return;
    }
    setSelection(emptyWorkflowEditorSelection);
    setDocumentPath([{ documentId: entry.id }]);
    setHistoryByDocumentId((current) => ({
      ...current,
      [entry.id]: current[entry.id] ?? createWorkflowEditorHistory(entry.document),
    }));
    updateLibrary({ ...library, activeDocumentId: entry.id });
  };
  const createDocument = () => {
    if (readOnly) {
      return;
    }
    const entry = createWorkflowEditorEntry<TNodeData, TEdgeData>({ name: "Untitled Workflow" });
    setDocumentPath([{ documentId: entry.id }]);
    setHistoryByDocumentId((current) => ({
      ...current,
      [entry.id]: createWorkflowEditorHistory(entry.document),
    }));
    updateLibrary(upsertWorkflowEditorEntry(library, entry, { activate: true }));
  };
  const renameDocument = () => {
    if (activeEntry && !readOnly) {
      updateLibrary(renameWorkflowEditorEntry(library, activeEntry.id, nameDraft));
    }
  };
  const duplicateDocument = () => {
    if (!activeEntry || readOnly) {
      return;
    }
    const nextLibrary = duplicateWorkflowEditorEntry(library, activeEntry.id);
    const nextEntry = activeWorkflowEditorEntry(nextLibrary);
    setDocumentPath(nextEntry ? [{ documentId: nextEntry.id }] : []);
    setHistoryByDocumentId((current) =>
      nextEntry
        ? { ...current, [nextEntry.id]: resetWorkflowEditorHistory(nextEntry.document) }
        : current,
    );
    updateLibrary(nextLibrary);
  };
  const deleteDocument = () => {
    if (!activeEntry || readOnly) {
      return;
    }
    const nextLibrary = removeWorkflowEditorEntry(library, activeEntry.id);
    const nextPath = reconcileWorkflowEditorDocumentPath(nextLibrary, documentPath);
    const nextEntry = workflowEditorEntryForPath(nextLibrary, nextPath);
    setDocumentPath(nextPath);
    setHistoryByDocumentId((current) => {
      const { [activeEntry.id]: _removed, ...remaining } = current;
      return nextEntry && !remaining[nextEntry.id]
        ? { ...remaining, [nextEntry.id]: resetWorkflowEditorHistory(nextEntry.document) }
        : remaining;
    });
    updateLibrary({
      ...nextLibrary,
      activeDocumentId: nextEntry?.id ?? nextLibrary.activeDocumentId,
    });
  };
  const saveVersion = () => {
    updateActiveEntry((entry) => {
      const nextEntry = createWorkflowEditorVersion(entry, { maxVersions });
      setSelectedVersionId(nextEntry.versions[0]?.id ?? "");
      return nextEntry;
    });
  };
  const restoreVersion = () => versionComparison.actions.requestRestoreVersion();
  const undo = () => {
    if (!activeEntry || readOnly) {
      return;
    }
    if (!canUndoWorkflowEditorHistory(history)) {
      return;
    }

    const nextHistory = undoWorkflowEditorHistory(history);
    setHistoryByDocumentId((current) => ({ ...current, [activeEntry.id]: nextHistory }));
    historySelection.restore(nextHistory);
    updateActiveEntry((entry) => ({
      ...entry,
      updatedAt: new Date().toISOString(),
      document: nextHistory.present,
    }));
  };
  const redo = () => {
    if (!activeEntry || readOnly) {
      return;
    }
    if (!canRedoWorkflowEditorHistory(history)) {
      return;
    }

    const nextHistory = redoWorkflowEditorHistory(history);
    setHistoryByDocumentId((current) => ({ ...current, [activeEntry.id]: nextHistory }));
    historySelection.restore(nextHistory);
    updateActiveEntry((entry) => ({
      ...entry,
      updatedAt: new Date().toISOString(),
      document: nextHistory.present,
    }));
  };
  const exportDocument = () => {
    if (!activeEntry) {
      return;
    }
    const file = buildWorkflowEditorDocumentFileFromEntry(activeEntry);
    downloadWorkflowEditorDocumentJson(
      activeEntry.document,
      `${safeFilename(activeEntry.name)}.json`,
      {
        documentId: file.documentId,
        documentName: file.documentName,
        documentVersion: file.documentVersion,
        exportedAt: file.exportedAt,
      },
    );
  };
  const importDocumentFromFile = async (file: File) => {
    if (readOnly) {
      return;
    }
    setImportError(null);
    try {
      const restored = await readWorkflowEditorDocumentFile<TNodeData, TEdgeData>(file);
      const entry = createWorkflowEditorEntry<TNodeData, TEdgeData>({
        name: restored.documentName ?? (file.name.replace(/\.json$/iu, "") || "Imported Workflow"),
        version: restored.documentVersion,
        updatedAt: restored.exportedAt,
        document: restored.document,
      });
      setDocumentPath([{ documentId: entry.id }]);
      setHistoryByDocumentId((current) => ({
        ...current,
        [entry.id]: resetWorkflowEditorHistory(entry.document),
      }));
      updateLibrary(upsertWorkflowEditorEntry(library, entry, { activate: true }));
    } catch (error) {
      const importFailure =
        error instanceof Error ? error : new Error("Failed to import workflow document");
      setSaveState("error");
      setImportError(importFailure.message);
      onError?.(importFailure);
    }
  };
  // Every nested level opens through `navigation` (#257), which remembers the level it leaves.
  const openWorkflowReference = (node: WorkflowEditorNode<TNodeData>) => {
    if (!enableNestedWorkflows || !canOpenNestedWorkflow) {
      return;
    }

    const targetEntry = resolveWorkflowEditorDocumentReference(library, node.workflowRef);
    if (!targetEntry) {
      return;
    }

    navigation.open({ documentId: targetEntry.id, referenceNodeId: node.id }, node.id);
  };

  const createWorkflowReference = (node: WorkflowEditorNode<TNodeData>) => {
    if (!activeEntry || viewReadOnly || !enableNestedWorkflows || !canOpenNestedWorkflow) {
      return;
    }

    const childEntry = createWorkflowEditorEntry<TNodeData, TEdgeData>({
      name: `${node.label} Workflow`,
    });
    const nextParentDocument = toRootDocument(
      updateWorkflowEditorNodeWorkflowReference(activeDocument, node.id, {
        documentId: childEntry.id,
      }),
    );
    const nextParentHistory = commitWorkflowEditorHistory(history, nextParentDocument, {
      selectionBefore: normalizedSelection,
    });
    const nextParentEntry = {
      ...activeEntry,
      updatedAt: new Date().toISOString(),
      document: nextParentHistory.present,
    };
    const nextLibrary = upsertWorkflowEditorEntry(
      upsertWorkflowEditorEntry(library, nextParentEntry),
      childEntry,
      { activate: true },
    );

    setHistoryByDocumentId((current) => ({ ...current, [activeEntry.id]: nextParentHistory }));
    navigation.open({ documentId: childEntry.id, referenceNodeId: node.id }, node.id, nextLibrary);
  };

  /** Opens an iteration body (#94) or a composition (#257, read-only) in its own view. */
  const openEmbeddedView = (node: WorkflowEditorNode<TNodeData>) => {
    if (!activeEntry || (!node.composition && !isWorkflowEditorIterationNode(node))) {
      return;
    }
    navigation.open({ documentId: activeEntry.id, nodeId: node.id }, node.id);
  };
  const openNestedLevel = (node: WorkflowEditorNode<TNodeData>) => {
    if (!isWorkflowEditorIterationNode(node) && node.workflowRef?.documentId) {
      openWorkflowReference(node);
    } else {
      openEmbeddedView(node);
    }
  };
  const workflowReferenceUnavailableReason =
    enableNestedWorkflows && !canOpenNestedWorkflow
      ? `Nested workflows open at most ${Math.max(1, maxNestedWorkflowDepth)} levels deep. Return to a parent level to open this reference.`
      : undefined;
  const iterationBodyNode = embeddedView?.kind === "iteration-body" ? embeddedView.node : undefined;
  const iterationBody = iterationBodyNode
    ? {
        node: iterationBodyNode as WorkflowEditorNode<Record<string, unknown>>,
        diagnostics: validateWorkflowEditorIterationNode(iterationBodyNode, {
          ...(typeDefinitions ? { typeDefinitions } : {}),
          ...(rootDocument.typeDeclarations !== undefined
            ? { typeDeclarations: rootDocument.typeDeclarations }
            : {}),
        }),
        ...(viewReadOnly
          ? {}
          : {
              onBoundariesChange: (boundaries: Partial<WorkflowEditorIterationBoundaries>) =>
                commitRootDocument(
                  updateWorkflowEditorIterationBoundaries(
                    rootDocument,
                    iterationBodyPath,
                    boundaries,
                  ),
                ),
            }),
      }
    : undefined;

  const documentTabs = useWorkflowEditorDocumentTabs({
    library,
    documentPath,
    activatePath: navigation.goTo,
    updateLibrary: (nextLibrary) => setLibrary(nextLibrary),
  });

  const selectDocumentPathItem = navigation.goToIndex;
  const workbench = useWorkflowWorkbenchController<TNodeData, TEdgeData, TTemplateData>({
    document: viewDocument,
    selectedNodeId,
    selectedEdgeId,
    selectedNodeIds: normalizedSelection.nodeIds,
    selectedEdgeIds: normalizedSelection.edgeIds,
    selectedGroupIds: normalizedSelection.groupIds,
    readOnly: viewReadOnly,
    nodeTemplates,
    typeDefinitions,
    portTypeColors: resolvedSettings.editor.portTypeColors,
    documentReferences: documentReferenceOptions,
    onOpenWorkflowReference: canOpenNestedWorkflow ? openWorkflowReference : undefined,
    onCreateWorkflowReference: canOpenNestedWorkflow ? createWorkflowReference : undefined,
    onOpenIterationBody: openEmbeddedView,
    onOpenComposition: openEmbeddedView,
    ...(documentPath.length > 1 ? { onOpenParent: navigation.openParent } : {}),
    onViewportChange: navigation.rememberViewport,
    ...(workflowReferenceUnavailableReason ? { workflowReferenceUnavailableReason } : {}),
    ...(iterationBody ? { iterationBody } : {}),
    onDocumentChange: updateActiveDocument,
    onSelectionChange,
    onSelectionStateChange: historySelection.setSelection,
    renderNodeTemplate,
    renderInspector,
    renderToolbarActions,
    showGraphStats: showWorkbenchStats,
    showShortcutHint: !compactControls,
  });

  const catalog = createWorkflowEditorCatalogController<
    TNodeData,
    TEdgeData,
    TTemplateData,
    TAppSettings
  >({
    settings: resolvedSettings,
    settingsFields,
    typeDefinitions,
    nodeTemplates,
    onSettingsChange,
    onTypeDefinitionsChange: withWorkflowEditorCatalogReprojection(
      onTypeDefinitionsChange,
      readOnly ? undefined : activeDocument,
      updateActiveDocument,
    ),
    onNodeTemplatesChange,
  });

  return {
    activeDocument,
    activeEntry,
    catalog,
    documentPath,
    documentPathEntries,
    documentPathCrumbs,
    documentReferenceOptions,
    documentProblems,
    history,
    importError,
    bundleImport: bundleTransfer.bundleImport,
    bundleError: bundleTransfer.bundleError,
    tabs: documentTabs.tabs,
    comparison: versionComparison.comparison,
    pendingRestore: versionComparison.pendingRestore,
    storageRecovery,
    library,
    nameDraft,
    readOnly,
    saveState,
    selectedVersionId,
    selection: normalizedSelection,
    settings: resolvedSettings,
    workbench,
    actions: {
      createDocument,
      createWorkflowReference,
      deleteDocument,
      dismissImportError: () => {
        setImportError(null);
        // Show the last persistence outcome again unless a save is still running.
        setSaveState((current) => (current === "error" ? lastSaveOutcomeRef.current : current));
      },
      ...bundleTransfer.actions,
      ...versionComparison.actions,
      ...documentTabs.actions,
      duplicateDocument,
      exportDocument,
      importDocumentFromFile,
      openWorkflowReference,
      redo,
      renameDocument,
      downloadStoredLibrary,
      discardStoredLibrary,
      restoreBackupLibrary,
      repairDocument: () =>
        updateActiveDocument(repairWorkflowEditorDocument(activeDocument).document),
      restoreVersion,
      saveVersion,
      selectDocument,
      selectDocumentPathItem,
      openNestedLevel,
      setNameDraft,
      setSelectedVersionId,
      setSelection: historySelection.setSelection,
      undo,
      updateActiveDocument,
    },
  } satisfies WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
}

export function WorkflowEditorSettingsPanel<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>({
  controller,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
}) {
  return (
    <section className="grid gap-4 rounded-md border border-border bg-card p-3 text-sm">
      <WorkflowEditorBuiltInSettingsPanel controller={controller} />
      <WorkflowEditorAppSettingsPanel controller={controller} />
    </section>
  );
}

export function WorkflowEditorBuiltInSettingsPanel<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>({
  controller,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
}) {
  const disabled = !controller.catalog.writable.settings;
  const editor = controller.catalog.settings.editor;

  return (
    <section className="grid gap-3" aria-label="Editor settings">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">Editor settings</h2>
        {!controller.catalog.writable.settings ? <Badge variant="outline">Read only</Badge> : null}
      </div>
      <WorkflowEditorBooleanSetting
        label="Compact controls"
        checked={editor.compactControls}
        disabled={disabled}
        onChange={(value) =>
          controller.catalog.actions.updateBuiltInSetting("compactControls", value)
        }
      />
      <WorkflowEditorBooleanSetting
        label="Enable nested workflows"
        checked={editor.enableNestedWorkflows}
        disabled={disabled}
        onChange={(value) =>
          controller.catalog.actions.updateBuiltInSetting("enableNestedWorkflows", value)
        }
      />
      <WorkflowEditorNumberSetting
        label="Max nested workflow depth"
        value={editor.maxNestedWorkflowDepth}
        min={1}
        step={1}
        disabled={disabled}
        onChange={(value) =>
          controller.catalog.actions.updateBuiltInSetting("maxNestedWorkflowDepth", value)
        }
      />
      <WorkflowEditorNumberSetting
        label="Max versions"
        value={editor.maxVersions}
        min={1}
        step={1}
        disabled={disabled}
        onChange={(value) => controller.catalog.actions.updateBuiltInSetting("maxVersions", value)}
      />
      <WorkflowEditorBooleanSetting
        label="Read only"
        checked={editor.readOnly}
        disabled={disabled}
        onChange={(value) => controller.catalog.actions.updateBuiltInSetting("readOnly", value)}
      />
      <WorkflowEditorBooleanSetting
        label="Show document path"
        checked={editor.showDocumentPath}
        disabled={disabled}
        onChange={(value) =>
          controller.catalog.actions.updateBuiltInSetting("showDocumentPath", value)
        }
      />
      <WorkflowEditorBooleanSetting
        label="Show document stats"
        checked={editor.showDocumentStats}
        disabled={disabled}
        onChange={(value) =>
          controller.catalog.actions.updateBuiltInSetting("showDocumentStats", value)
        }
      />
      <WorkflowEditorBooleanSetting
        label="Show workbench stats"
        checked={editor.showWorkbenchStats}
        disabled={disabled}
        onChange={(value) =>
          controller.catalog.actions.updateBuiltInSetting("showWorkbenchStats", value)
        }
      />
    </section>
  );
}

export function WorkflowEditorAppSettingsPanel<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>({
  controller,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
}) {
  if (controller.catalog.settingsFields.length === 0) {
    return null;
  }

  const disabled = !controller.catalog.writable.settings;
  const appSettings = controller.catalog.settings.app ?? ({} as TAppSettings);

  return (
    <section className="grid gap-3" aria-label="App settings">
      <h2 className="text-sm font-semibold">App settings</h2>
      {controller.catalog.settingsFields.map((field) => {
        const value = appSettings[field.key];
        return (
          <label key={field.key} className="grid gap-1.5">
            <span className="text-xs font-medium">{field.label}</span>
            {field.description ? (
              <span className="text-xs text-muted-foreground">{field.description}</span>
            ) : null}
            {field.kind === "boolean" ? (
              <input
                type="checkbox"
                className="size-4"
                checked={value === true}
                disabled={disabled}
                onChange={(event) =>
                  controller.catalog.actions.updateAppSetting(
                    field.key,
                    event.target.checked as TAppSettings[typeof field.key],
                  )
                }
              />
            ) : field.kind === "number" ? (
              <ExactNumberInput
                aria-label={field.label}
                value={typeof value === "number" ? value : null}
                min={field.min}
                max={field.max}
                step={field.step}
                disabled={disabled}
                onValueChange={(nextValue) => {
                  if (nextValue === null) return;
                  controller.catalog.actions.updateAppSetting(
                    field.key,
                    nextValue as TAppSettings[typeof field.key],
                  );
                }}
              />
            ) : field.kind === "select" ? (
              <select
                aria-label={field.label}
                className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                value={typeof value === "string" ? value : ""}
                disabled={disabled}
                onChange={(event) =>
                  controller.catalog.actions.updateAppSetting(
                    field.key,
                    event.target.value as TAppSettings[typeof field.key],
                  )
                }
              >
                {(field.options ?? []).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                aria-label={field.label}
                value={typeof value === "string" ? value : ""}
                disabled={disabled}
                onChange={(event) =>
                  controller.catalog.actions.updateAppSetting(
                    field.key,
                    event.target.value as TAppSettings[typeof field.key],
                  )
                }
              />
            )}
          </label>
        );
      })}
    </section>
  );
}

export function WorkflowEditorTypesPanel<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>({
  controller,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
}) {
  const [search, setSearch] = useState("");
  const [selectedName, setSelectedName] = useState<string | null>(
    controller.catalog.typeDefinitions[0]?.name ?? null,
  );
  const filtered = controller.catalog.typeDefinitions.filter((definition) =>
    definition.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const selected =
    controller.catalog.typeDefinitions.find((definition) => definition.name === selectedName) ??
    filtered[0] ??
    null;
  const updatePortTypeColors = (colors: Readonly<Record<string, string>>) => {
    controller.catalog.actions.updateBuiltInSetting("portTypeColors", colors);
  };

  return (
    <section className="grid gap-3 rounded-md border border-border bg-card p-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">Types</h2>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!controller.catalog.writable.typeDefinitions}
          onClick={controller.catalog.actions.createTypeDefinition}
        >
          Create
        </Button>
      </div>
      <NativeWorkflowTypes
        key={`${controller.activeEntry?.id}:${controller.activeDocument.typeDeclarations ?? ""}`}
        document={controller.activeDocument}
        definitions={controller.catalog.typeDefinitions}
        selectedNodeId={controller.selection.nodeIds[0]}
        readOnly={controller.readOnly}
        portTypeColors={controller.settings.editor.portTypeColors}
        onPortTypeColorsChange={
          controller.catalog.writable.settings ? updatePortTypeColors : undefined
        }
        onChange={controller.actions.updateActiveDocument}
      />
      <SearchField
        value={search}
        onValueChange={setSearch}
        placeholder="Search types"
        clearLabel="Clear type search"
        inputProps={{ "aria-label": "Search types" }}
      />
      <div className="grid gap-2">
        {filtered.map((definition) => (
          <Button
            key={definition.name}
            type="button"
            size="sm"
            variant={definition.name === selected?.name ? "secondary" : "ghost"}
            className="justify-start"
            onClick={() => setSelectedName(definition.name)}
          >
            {definition.name}
          </Button>
        ))}
      </div>
      {selected ? (
        <WorkflowEditorTypeDefinitionForm
          key={selected.name}
          controller={controller}
          definition={selected}
        />
      ) : (
        <div className="rounded-md border border-dashed p-3 text-muted-foreground">No types</div>
      )}
    </section>
  );
}

export function WorkflowEditorNodeTemplatesPanel<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>({
  controller,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
}) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(
    controller.catalog.nodeTemplates[0]?.id ?? null,
  );
  const categories = Array.from(
    new Set(controller.catalog.nodeTemplates.flatMap((template) => template.category ?? [])),
  ).filter(Boolean);
  const query = search.trim().toLowerCase();
  const filtered = controller.catalog.nodeTemplates.filter((template) => {
    const text = [
      template.id,
      template.label,
      template.kind,
      template.category,
      template.description,
    ]
      .filter((value): value is string => typeof value === "string")
      .join("\n")
      .toLowerCase();
    return (!query || text.includes(query)) && (!category || template.category === category);
  });
  const selected =
    controller.catalog.nodeTemplates.find((template) => template.id === selectedId) ??
    filtered[0] ??
    null;

  return (
    <section className="grid gap-3 rounded-md border border-border bg-card p-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">Node templates</h2>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!controller.catalog.writable.nodeTemplates}
          onClick={controller.catalog.actions.createNodeTemplate}
        >
          Create
        </Button>
      </div>
      <SearchField
        value={search}
        onValueChange={setSearch}
        placeholder="Search templates"
        clearLabel="Clear template search"
        inputProps={{ "aria-label": "Search templates" }}
      />
      <select
        aria-label="Template category"
        className="h-9 rounded-md border border-input bg-background px-2 text-sm"
        value={category}
        onChange={(event) => setCategory(event.target.value)}
      >
        <option value="">All categories</option>
        {categories.map((candidate) => (
          <option key={candidate} value={candidate}>
            {candidate}
          </option>
        ))}
      </select>
      <div className="grid gap-2">
        {filtered.map((template) => (
          <Button
            key={template.id}
            type="button"
            size="sm"
            variant={template.id === selected?.id ? "secondary" : "ghost"}
            className="justify-start"
            onClick={() => setSelectedId(template.id)}
          >
            {template.label}
            {controller.catalog.nodeTemplateRegistry.getEntry(template)?.valid === false ? (
              <Badge variant="outline" className="ml-auto text-destructive">
                Invalid
              </Badge>
            ) : null}
          </Button>
        ))}
      </div>
      {selected && controller.catalog.nodeTemplateRegistry.getEntry(selected)?.valid === false ? (
        <ul
          aria-label="Template problems"
          className="list-disc rounded-md border border-destructive/40 bg-destructive/5 py-1.5 pl-6 pr-2 text-xs text-destructive"
        >
          {controller.catalog.nodeTemplateRegistry
            .getEntry(selected)!
            .diagnostics.map((diagnostic) => (
              <li key={`${diagnostic.code}:${diagnostic.path}`}>{diagnostic.message}</li>
            ))}
        </ul>
      ) : null}
      {selected ? (
        <WorkflowEditorNodeTemplateForm
          key={selected.id}
          controller={controller}
          template={selected}
        />
      ) : (
        <div className="rounded-md border border-dashed p-3 text-muted-foreground">
          No node templates
        </div>
      )}
    </section>
  );
}

export function WorkflowEditorOverviewPanel<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>({
  controller,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
}) {
  return (
    <section className="grid gap-4 rounded-md border border-border bg-card p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{controller.activeDocument.nodes.length} nodes</Badge>
        <Badge variant="outline">{controller.activeDocument.edges.length} edges</Badge>
        <Badge variant="outline">{controller.catalog.typeDefinitions.length} types</Badge>
        <Badge variant="outline">{controller.catalog.nodeTemplates.length} templates</Badge>
      </div>
      <WorkflowEditorSettingsPanel controller={controller} />
      <WorkflowEditorTypesPanel controller={controller} />
      <WorkflowEditorNodeTemplatesPanel controller={controller} />
      {controller.workbench ? (
        <>
          <WorkflowEditorCurrentNodesPanel controller={controller.workbench} />
          <WorkflowEditorCurrentNodeTypesPanel controller={controller.workbench} />
          <WorkflowEditorComposedNodesPanel controller={controller.workbench} />
        </>
      ) : null}
    </section>
  );
}

function WorkflowEditorBooleanSetting({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3">
      <span>{label}</span>
      <input
        aria-label={label}
        type="checkbox"
        className="size-4"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

function WorkflowEditorNumberSetting({
  disabled,
  label,
  max,
  min,
  onChange,
  step,
  value,
}: {
  disabled?: boolean;
  label: string;
  max?: number;
  min?: number;
  onChange: (value: number) => void;
  step?: number;
  value: number;
}) {
  return (
    <label className="grid gap-1.5">
      <span className="text-xs font-medium">{label}</span>
      {/* Built-in numeric settings are whole-number counts. */}
      <ExactNumberInput
        aria-label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        integer
        disabled={disabled}
        onValueChange={(nextValue) => {
          if (nextValue !== null) onChange(nextValue);
        }}
      />
    </label>
  );
}

function WorkflowEditorTypeDefinitionForm<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
  TAppSettings extends Record<string, unknown>,
>({
  controller,
  definition,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
  definition: WorkflowEditorTypeDefinition;
}) {
  const [name, setName] = useState(definition.name);
  const [extendsDraft, setExtendsDraft] = useState((definition.extends ?? []).join(", "));
  const [typeDraft, setTypeDraft] = useState(workflowEditorPortTypeSource(definition.type));
  const [error, setError] = useState("");
  const disabled = !controller.catalog.writable.typeDefinitions;

  const commit = () => {
    const next: WorkflowEditorTypeDefinition = {
      name: name.trim(),
      type: { kind: "typescript", source: typeDraft },
      ...(extendsDraft.trim()
        ? {
            extends: extendsDraft
              .split(",")
              .map((value) => value.trim())
              .filter(Boolean),
          }
        : {}),
    };
    const validation = validateWorkflowEditorTypeDefinitionDraft(
      controller.catalog.typeDefinitions,
      definition.name,
      next,
    );
    if (validation) {
      setError(validation);
      return;
    }
    setError("");
    controller.catalog.actions.updateTypeDefinition(definition.name, next);
  };

  return (
    <div className="grid gap-3 rounded-md border border-border p-3">
      <Input
        aria-label="Type name"
        value={name}
        disabled={disabled}
        onChange={(event) => setName(event.target.value)}
      />
      <Input
        aria-label="Extended types"
        value={extendsDraft}
        disabled={disabled}
        placeholder="BaseType, OtherType"
        onChange={(event) => setExtendsDraft(event.target.value)}
      />
      <Textarea
        aria-label="TypeScript type"
        className="min-h-32 font-mono text-xs"
        value={typeDraft}
        disabled={disabled}
        onChange={(event) => setTypeDraft(event.target.value)}
      />
      {error ? <div className="text-xs text-destructive">{error}</div> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={commit}>
          Save
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => controller.catalog.actions.duplicateTypeDefinition(definition.name)}
        >
          Duplicate
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => controller.catalog.actions.deleteTypeDefinition(definition.name)}
        >
          Delete
        </Button>
      </div>
    </div>
  );
}

function WorkflowEditorNodeTemplateForm<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
  TAppSettings extends Record<string, unknown>,
>({
  controller,
  template,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
  template: WorkflowEditorNodeTemplate<TTemplateData>;
}) {
  const [id, setId] = useState(template.id);
  const [label, setLabel] = useState(template.label);
  const [kind, setKind] = useState(template.kind ?? "");
  const [category, setCategory] = useState(template.category ?? "");
  const [description, setDescription] = useState(template.description ?? "");
  const [tags, setTags] = useState((template.tags ?? []).join(", "));
  const [minimized, setMinimized] = useState(template.minimized === true);
  const [inputsDraft, setInputsDraft] = useState(
    formatWorkflowEditorJsonDraft(template.inputs ?? []),
  );
  const [outputsDraft, setOutputsDraft] = useState(
    formatWorkflowEditorJsonDraft(template.outputs ?? []),
  );
  const [dataDraft, setDataDraft] = useState(formatWorkflowEditorJsonDraft(template.data ?? null));
  const [compositionDraft, setCompositionDraft] = useState(
    formatWorkflowEditorJsonDraft(template.composition ?? null),
  );
  const [error, setError] = useState("");
  const disabled = !controller.catalog.writable.nodeTemplates;

  const commit = () => {
    const inputs = parseWorkflowEditorJsonDraft(inputsDraft, "inputs");
    const outputs = parseWorkflowEditorJsonDraft(outputsDraft, "outputs");
    const data = parseWorkflowEditorJsonDraft(dataDraft, "data");
    const composition = parseWorkflowEditorJsonDraft(compositionDraft, "composition");
    const invalid = [inputs, outputs, data, composition].find((result) => !result.ok);
    if (invalid && !invalid.ok) {
      setError(invalid.message);
      return;
    }
    if (!inputs.ok || !outputs.ok || !data.ok || !composition.ok) {
      return;
    }
    const next: WorkflowEditorNodeTemplate<TTemplateData> = {
      ...template,
      id: id.trim(),
      label: label.trim(),
      ...(kind.trim() ? { kind: kind.trim() } : { kind: undefined }),
      ...(category.trim() ? { category: category.trim() } : { category: undefined }),
      ...(description.trim() ? { description: description.trim() } : { description: undefined }),
      ...(tags.trim()
        ? {
            tags: tags
              .split(",")
              .map((value) => value.trim())
              .filter(Boolean),
          }
        : { tags: undefined }),
      minimized,
      inputs: inputs.value as WorkflowEditorNodeTemplate<TTemplateData>["inputs"],
      outputs: outputs.value as WorkflowEditorNodeTemplate<TTemplateData>["outputs"],
      data: data.value === null ? undefined : (data.value as TTemplateData),
      composition:
        composition.value === null
          ? undefined
          : (composition.value as WorkflowEditorNodeTemplate<TTemplateData>["composition"]),
    };
    const index = controller.catalog.nodeTemplates.indexOf(template);
    const candidates = controller.catalog.nodeTemplates.map((candidate, candidateIndex) =>
      candidateIndex === index ? next : candidate,
    );
    const registry = createWorkflowEditorNodeTemplateRegistry(candidates, {
      typeDefinitions: controller.catalog.typeDefinitions,
    });
    const validation =
      registry.getEntry(next)?.diagnostics[0]?.message ??
      registry.diagnostics.find(
        (diagnostic) =>
          diagnostic.code === "duplicate-template-id" && diagnostic.templateId === next.id,
      )?.message ??
      "";
    if (validation) {
      setError(validation);
      return;
    }
    setError("");
    controller.catalog.actions.updateNodeTemplate(template.id, next);
  };

  return (
    <div className="grid gap-3 rounded-md border border-border p-3">
      <Input
        aria-label="Template id"
        value={id}
        disabled={disabled}
        onChange={(event) => setId(event.target.value)}
      />
      <Input
        aria-label="Template label"
        value={label}
        disabled={disabled}
        onChange={(event) => setLabel(event.target.value)}
      />
      <Input
        aria-label="Template kind"
        value={kind}
        disabled={disabled}
        onChange={(event) => setKind(event.target.value)}
      />
      <Input
        aria-label="Template category"
        value={category}
        disabled={disabled}
        onChange={(event) => setCategory(event.target.value)}
      />
      <Input
        aria-label="Template description"
        value={description}
        disabled={disabled}
        onChange={(event) => setDescription(event.target.value)}
      />
      <Input
        aria-label="Template tags"
        value={tags}
        disabled={disabled}
        onChange={(event) => setTags(event.target.value)}
      />
      <WorkflowEditorBooleanSetting
        label="Template minimized"
        checked={minimized}
        disabled={disabled}
        onChange={setMinimized}
      />
      <WorkflowEditorJsonDraftArea
        label="Template inputs JSON"
        value={inputsDraft}
        disabled={disabled}
        onChange={setInputsDraft}
      />
      <WorkflowEditorJsonDraftArea
        label="Template outputs JSON"
        value={outputsDraft}
        disabled={disabled}
        onChange={setOutputsDraft}
      />
      <WorkflowEditorJsonDraftArea
        label="Template data JSON"
        value={dataDraft}
        disabled={disabled}
        onChange={setDataDraft}
      />
      <WorkflowEditorJsonDraftArea
        label="Template composition JSON"
        value={compositionDraft}
        disabled={disabled}
        onChange={setCompositionDraft}
      />
      {error ? <div className="text-xs text-destructive">{error}</div> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={commit}>
          Save
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => controller.catalog.actions.duplicateNodeTemplate(template.id)}
        >
          Duplicate
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => controller.catalog.actions.deleteNodeTemplate(template.id)}
        >
          Delete
        </Button>
        {controller.workbench ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={controller.workbench.readOnly}
            onClick={() => controller.workbench?.actions.addTemplateNode(template)}
          >
            Add to document
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function WorkflowEditorJsonDraftArea({
  disabled,
  label,
  onChange,
  value,
}: {
  disabled?: boolean;
  label: string;
  onChange: (value: string) => void;
  value: string;
}) {
  return (
    <label className="grid gap-1.5">
      <span className="text-xs font-medium">{label}</span>
      <Textarea
        aria-label={label}
        className="min-h-24 font-mono text-xs"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export function WorkflowEditorDefaultLayout({ children }: { children?: ReactNode }) {
  return <section className="grid gap-3">{children}</section>;
}

function workflowEditorEntryForPath<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(library: WorkflowEditorLibrary<TNodeData, TEdgeData>, path: WorkflowEditorDocumentPathItem[]) {
  const pathEntry = path.at(-1);
  if (pathEntry) {
    const entry = library.documents.find((candidate) => candidate.id === pathEntry.documentId);
    if (entry) {
      return entry;
    }
  }

  return activeWorkflowEditorEntry(library);
}

function reconcileWorkflowEditorDocumentPath<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(library: WorkflowEditorLibrary<TNodeData, TEdgeData>, path: WorkflowEditorDocumentPathItem[]) {
  const documentIds = new Set(library.documents.map((entry) => entry.id));
  const nextPath: WorkflowEditorDocumentPathItem[] = [];

  for (const item of path) {
    if (!documentIds.has(item.documentId)) {
      break;
    }

    nextPath.push(item);
  }

  if (nextPath.length > 0) {
    return nextPath;
  }

  const fallbackEntry = activeWorkflowEditorEntry(library) ?? library.documents[0];
  return fallbackEntry ? [{ documentId: fallbackEntry.id }] : [];
}

function formatSaveState(state: SaveState) {
  switch (state) {
    case "loading":
      return "Loading";
    case "dirty":
      return "Unsaved";
    case "saving":
      return "Saving";
    case "saved":
      return "Saved";
    case "error":
      return "Save error";
  }
}

function safeFilename(value: string) {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "workflow-document"
  );
}

function createWorkflowEditorUniqueCatalogId(existing: ReadonlySet<string>, base: string) {
  const cleanBase =
    base
      .trim()
      .replace(/\s+/g, "-")
      .replace(/[^a-zA-Z0-9._-]+/g, "") || "item";
  if (!existing.has(cleanBase)) {
    return cleanBase;
  }

  for (let index = 2; index < 10000; index += 1) {
    const candidate = `${cleanBase}-${index}`;
    if (!existing.has(candidate)) {
      return candidate;
    }
  }

  return `${cleanBase}-${Date.now()}`;
}

function formatWorkflowEditorJsonDraft(value: unknown) {
  return JSON.stringify(value, null, 2);
}

function parseWorkflowEditorJsonDraft(
  value: string,
  label: string,
): { ok: true; value: unknown } | { ok: false; message: string } {
  try {
    return { ok: true, value: JSON.parse(value) };
  } catch (error) {
    return {
      ok: false,
      message: `Invalid JSON in ${label}: ${
        error instanceof Error ? error.message : "Unable to parse value"
      }`,
    };
  }
}

function validateWorkflowEditorTypeDefinitionDraft(
  definitions: readonly WorkflowEditorTypeDefinition[],
  originalName: string,
  next: WorkflowEditorTypeDefinition,
) {
  if (!next.name) {
    return "Type name is required";
  }

  if (
    definitions.some(
      (definition) => definition.name !== originalName && definition.name === next.name,
    )
  ) {
    return `Duplicate type name: ${next.name}`;
  }

  const availableNames = new Set(definitions.map((definition) => definition.name));
  for (const extendedName of next.extends ?? []) {
    if (!availableNames.has(extendedName)) {
      return `Missing extended type: ${extendedName}`;
    }
  }

  const errors = createWorkflowEditorTypeResolver(
    definitions.map((definition) => (definition.name === originalName ? next : definition)),
  ).findResolutionErrors({ kind: "any" });
  return errors[0] ?? "";
}

function selectionStateToSingleSelection<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  selection: WorkflowEditorSelectionState,
): WorkflowWorkbenchSelection<TNodeData, TEdgeData> {
  const primary = selection.primary;

  if (primary?.type === "node") {
    const node = document.nodes.find((candidate) => candidate.id === primary.id);
    return node ? { type: "node", id: primary.id, node } : null;
  }

  if (primary?.type === "edge") {
    const edge = document.edges.find((candidate) => candidate.id === primary.id);
    return edge ? { type: "edge", id: primary.id, edge } : null;
  }

  const node = document.nodes.find((candidate) => candidate.id === selection.nodeIds[0]);
  if (node) {
    return { type: "node", id: node.id, node };
  }

  const edge = document.edges.find((candidate) => candidate.id === selection.edgeIds[0]);
  return edge ? { type: "edge", id: edge.id, edge } : null;
}
