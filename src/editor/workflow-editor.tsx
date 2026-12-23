import { formatEditorShortcutLabel } from "@moenarch/editor-core/hotkeys";
import {
  Badge,
  Button,
  EditorToolbarButton,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  WorkbenchToolbar,
  cn,
} from "@moritzbrantner/ui";
import { BracesIcon, ChevronDownIcon, Redo2Icon, Undo2Icon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import {
  defaultWorkflowEditorNodeTemplates,
  isWorkflowEditorIterationNode,
  listWorkflowEditorLinkedInstances,
  normalizeWorkflowEditorSelection,
  repairWorkflowEditorDocument,
  setWorkflowEditorIterationBodyDocument,
  updateWorkflowEditorIterationBoundaries,
  updateWorkflowEditorNodeWorkflowReference,
  validateWorkflowEditorDocument,
  validateWorkflowEditorIterationNode,
  workflowEditorValidationPolicies,
  type WorkflowEditorDocument,
  type WorkflowEditorIterationBoundaries,
  type WorkflowEditorNode,
  type WorkflowEditorNodeTemplate,
  type WorkflowEditorSelectionState,
} from "../core";
import {
  canRedoWorkflowEditorHistory,
  canUndoWorkflowEditorHistory,
  commitWorkflowEditorHistory,
  createWorkflowEditorHistory,
  redoWorkflowEditorHistory,
  resetWorkflowEditorHistory,
  undoWorkflowEditorHistory,
  type WorkflowEditorHistoryState,
} from "../history";
import {
  activeWorkflowEditorEntry,
  buildWorkflowEditorDocumentFileFromEntry,
  createBlankWorkflowEditorDocument,
  createLocalStorageWorkflowEditorStorage,
  createWorkflowEditorEntry,
  createWorkflowEditorLibrary,
  createWorkflowEditorVersion,
  defaultWorkflowEditorStorageKey,
  downloadWorkflowEditorDocumentJson,
  downloadWorkflowEditorStoredData,
  duplicateWorkflowEditorEntry,
  listWorkflowEditorDocumentReferenceOptions,
  loadWorkflowEditorLibrary,
  readWorkflowEditorDocumentFile,
  removeWorkflowEditorEntry,
  renameWorkflowEditorEntry,
  resolveWorkflowEditorDocumentReference,
  saveWorkflowEditorLibrary,
  upsertWorkflowEditorEntry,
  type WorkflowEditorLibrary,
  type WorkflowEditorLibraryEntry,
} from "../persistence";
import {
  WorkflowWorkbench,
  defaultWorkflowWorkbenchHotkeys,
  useWorkflowWorkbenchController,
  type WorkflowWorkbenchPaletteItem,
} from "../react";
import {
  WorkflowEditorBundleTransferButtons,
  WorkflowEditorBundleTransferStatus,
  useWorkflowEditorBundleTransfer,
} from "./bundle-transfer";
import {
  createWorkflowEditorCatalogController,
  withWorkflowEditorCatalogReprojection,
} from "./catalog-controller";
import {
  WorkflowEditorDocumentProblems,
  WorkflowEditorImportErrorAlert,
  WorkflowEditorStorageRecoveryAlert,
} from "./chrome";
import {
  describeWorkflowEditorDocumentPath,
  useWorkflowEditorDocumentNavigation,
  useWorkflowEditorEmbeddedView,
  useWorkflowEditorLevelDocument,
  type WorkflowEditorDocumentPathItem,
} from "./document-navigation";
import { WorkflowEditorDocumentTabs, useWorkflowEditorDocumentTabs } from "./document-tabs";
import type {
  WorkflowEditorController,
  WorkflowEditorProps,
  WorkflowEditorStorageRecovery,
} from "./editor-types";
import { useWorkflowEditorHistorySelection } from "./history-selection";
import {
  emptyWorkflowEditorSelection,
  reconcileWorkflowEditorDocumentPath,
  safeFilename,
  selectionStateToSingleSelection,
  workflowEditorEntryForPath,
  type SaveState,
} from "./library-session";
import { NativeWorkflowTypes } from "./native-types";
import { resolveWorkflowEditorSettings } from "./settings";
import {
  WorkflowEditorCompareVersionsButton,
  WorkflowEditorVersionComparison,
  useWorkflowEditorVersionComparison,
} from "./version-compare";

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

export function WorkflowEditorDefaultLayout({ children }: { children?: ReactNode }) {
  return <section className="grid gap-3">{children}</section>;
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
