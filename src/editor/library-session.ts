import { useEffect, useMemo, useRef, useState } from "react";
import {
  defaultWorkflowEditorNodeTemplates,
  isWorkflowEditorIterationNode,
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
  useWorkflowWorkbenchController,
  type WorkflowWorkbenchControllerProps,
  type WorkflowWorkbenchPaletteItem,
} from "../react";
import { selectionStateToSingleSelection } from "../react-selection";
import { useWorkflowEditorBundleTransfer } from "./bundle-transfer";
import {
  createWorkflowEditorCatalogController,
  withWorkflowEditorCatalogReprojection,
} from "./catalog-controller";
import {
  describeWorkflowEditorDocumentPath,
  useWorkflowEditorDocumentNavigation,
  useWorkflowEditorEmbeddedView,
  useWorkflowEditorLevelDocument,
  type WorkflowEditorDocumentPathItem,
} from "./document-navigation";
import { useWorkflowEditorDocumentTabs } from "./document-tabs";
import type {
  WorkflowEditorController,
  WorkflowEditorControllerProps,
  WorkflowEditorSaveState,
  WorkflowEditorStorageRecovery,
} from "./editor-types";
import { useWorkflowEditorHistorySelection } from "./history-selection";
import { resolveWorkflowEditorSettings } from "./settings";
import { useWorkflowEditorVersionComparison } from "./version-compare";

const emptyWorkflowEditorSelection: WorkflowEditorSelectionState = {
  nodeIds: [],
  edgeIds: [],
};

/**
 * The open workflow library: storage, document path, history, selection and every document command.
 * `WorkflowEditor` and `useWorkflowEditorController` both run on it. Besides the public
 * `controller` it returns what only the rendered editor needs.
 */
export function useWorkflowEditorSession<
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
  const [saveState, setSaveState] = useState<WorkflowEditorSaveState>("loading");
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
  // `normalizedSelection` is a new object each render; hosts hear about changed content only.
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
  // The headless workbench controller and the rendered workbench take the same input.
  const workbenchProps = {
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
  } satisfies WorkflowWorkbenchControllerProps<TNodeData, TEdgeData, TTemplateData>;
  const workbench = useWorkflowWorkbenchController<TNodeData, TEdgeData, TTemplateData>(
    workbenchProps,
  );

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

  const controller = {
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

  return { controller, navigationKey: navigation.key, updateActiveEntry, workbenchProps };
}

export function useWorkflowEditorController<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>(input: WorkflowEditorControllerProps<TNodeData, TEdgeData, TTemplateData, TAppSettings>) {
  return useWorkflowEditorSession(input).controller;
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

function safeFilename(value: string) {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "workflow-document"
  );
}
