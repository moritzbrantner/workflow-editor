import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  applyGraphEditorOperation,
  createGraphEditorRuntime,
  resetGraphEditorRuntime,
  setGraphEditorRuntimeSelection,
  type GraphEditorRuntimeState,
} from "@moritzbrantner/graph-editor/runtime";
import type { GraphEditorOperation } from "@moritzbrantner/graph-editor/operations";

import {
  createWorkflowEditorDocumentContext,
  normalizeWorkflowEditorSelection,
  repairWorkflowEditorDocument,
  resolveWorkflowEditorLinkedNodes,
  type WorkflowEditorDocument,
  type WorkflowEditorNodeTemplate,
  type WorkflowEditorPortType,
  type WorkflowEditorSelectionState,
} from "../core";
import { selectionStateToSingleSelection } from "../react-selection";
import {
  areWorkflowWorkbenchDocumentsEqual,
  areWorkflowWorkbenchSelectionsEqual,
  createWorkflowWorkbenchDocumentOperation,
  emptyWorkflowEditorSelection,
} from "./workbench-model";
import type { WorkflowWorkbenchProps } from "./workbench-types";

type WorkflowWorkbenchGraphOperation<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
> = GraphEditorOperation<TNodeData, TEdgeData, WorkflowEditorPortType>;

function isRecordedGraphOperation(operation: {
  metadata?: { graphEditor?: { history?: boolean } };
}) {
  return operation.metadata?.graphEditor?.history !== false;
}

/** The operation, recorded in history or not. */
function withGraphOperationHistory<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
>(
  operation: WorkflowWorkbenchGraphOperation<TNodeData, TEdgeData>,
  history: boolean,
): WorkflowWorkbenchGraphOperation<TNodeData, TEdgeData> {
  return isRecordedGraphOperation(operation) === history
    ? operation
    : {
        ...operation,
        metadata: {
          ...operation.metadata,
          graphEditor: { ...operation.metadata?.graphEditor, history },
        },
      };
}

/**
 * The graph runtime only holds resolvable edges. Edges the document keeps under its validation
 * policy (dangling, self and unknown-port edges) are hidden from the canvas and re-attached to every
 * emitted document, so editing never silently drops them; removing them is an explicit repair.
 */
function useWorkflowWorkbenchEditableDocument<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
>(sourceDocument: WorkflowEditorDocument<TNodeData, TEdgeData>) {
  return useMemo(() => {
    const editable = repairWorkflowEditorDocument(sourceDocument).document;
    const editableEdgeIds = new Set(editable.edges.map((edge) => edge.id));
    const retainedEdges = sourceDocument.edges.filter((edge) => !editableEdgeIds.has(edge.id));
    if (retainedEdges.length === 0) {
      return {
        document: sourceDocument,
        // The canvas document is the source itself, so its repair is the one just computed.
        runtimeDocument: editable,
        emitDocument: (next: WorkflowEditorDocument<TNodeData, TEdgeData>) => next,
      };
    }
    return {
      document: editable,
      runtimeDocument: repairWorkflowEditorDocument(editable).document,
      emitDocument: (next: WorkflowEditorDocument<TNodeData, TEdgeData>) => {
        const nextEdgeIds = new Set(next.edges.map((edge) => edge.id));
        const missing = retainedEdges.filter((edge) => !nextEdgeIds.has(edge.id));
        return missing.length === 0 ? next : { ...next, edges: [...next.edges, ...missing] };
      },
    };
  }, [sourceDocument]);
}

/**
 * Document, selection and graph runtime shared by `WorkflowWorkbench` and
 * `useWorkflowWorkbenchController`: the host owns the document, the runtime holds operation history.
 */
export function useWorkflowWorkbenchRuntime<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
>({
  sourceDocument,
  linkedTemplates,
  selectedNodeId,
  selectedEdgeId,
  selectedNodeIds,
  selectedEdgeIds,
  selectedGroupIds,
  onDocumentChange,
  onSelectionChange,
  onSelectionStateChange,
}: Pick<
  WorkflowWorkbenchProps<TNodeData, TEdgeData, never>,
  | "selectedNodeId"
  | "selectedEdgeId"
  | "selectedNodeIds"
  | "selectedEdgeIds"
  | "selectedGroupIds"
  | "onDocumentChange"
  | "onSelectionChange"
  | "onSelectionStateChange"
> & {
  sourceDocument: WorkflowEditorDocument<TNodeData, TEdgeData>;
  linkedTemplates: readonly WorkflowEditorNodeTemplate<TNodeData>[];
}) {
  const {
    document,
    runtimeDocument: normalizedRuntimeDocument,
    emitDocument: withRetainedWorkflowEdges,
  } = useWorkflowWorkbenchEditableDocument(sourceDocument);
  const [internalSelection, setInternalSelection] = useState<WorkflowEditorSelectionState>(
    emptyWorkflowEditorSelection,
  );
  const externalSelectionProvided =
    selectedNodeIds !== undefined ||
    selectedEdgeIds !== undefined ||
    selectedGroupIds !== undefined ||
    selectedNodeId !== undefined ||
    selectedEdgeId !== undefined;
  const rawSelection = useMemo<WorkflowEditorSelectionState>(() => {
    if (
      selectedNodeIds !== undefined ||
      selectedEdgeIds !== undefined ||
      selectedGroupIds !== undefined
    ) {
      const nodeIds = [...(selectedNodeIds ?? [])];
      const edgeIds = [...(selectedEdgeIds ?? [])];
      const groupIds = [...(selectedGroupIds ?? [])];
      const primary =
        groupIds.length > 0
          ? ({ type: "group", id: groupIds.at(-1)! } as const)
          : nodeIds.length > 0
            ? ({ type: "node", id: nodeIds.at(-1)! } as const)
            : edgeIds.length > 0
              ? ({ type: "edge", id: edgeIds.at(-1)! } as const)
              : undefined;

      return {
        nodeIds,
        edgeIds,
        ...(groupIds.length > 0 ? { groupIds } : {}),
        ...(primary ? { primary } : {}),
      };
    }

    if (selectedNodeId) {
      return {
        nodeIds: [selectedNodeId],
        edgeIds: [],
        primary: { type: "node", id: selectedNodeId },
      };
    }

    if (selectedEdgeId) {
      return {
        nodeIds: [],
        edgeIds: [selectedEdgeId],
        primary: { type: "edge", id: selectedEdgeId },
      };
    }

    return externalSelectionProvided ? emptyWorkflowEditorSelection : internalSelection;
  }, [
    externalSelectionProvided,
    internalSelection,
    selectedEdgeId,
    selectedEdgeIds,
    selectedGroupIds,
    selectedNodeId,
    selectedNodeIds,
  ]);
  const selection = useMemo(
    () => normalizeWorkflowEditorSelection(document, rawSelection),
    [document, rawSelection],
  );
  const [graphRuntime, setGraphRuntime] = useState<
    GraphEditorRuntimeState<TNodeData, TEdgeData, WorkflowEditorPortType>
  >(() =>
    createGraphEditorRuntime<TNodeData, TEdgeData, WorkflowEditorPortType>({
      initialDocument: normalizedRuntimeDocument,
      initialSelection: selection,
    }),
  );
  const lastEmittedDocumentRef = useRef<WorkflowEditorDocument<TNodeData, TEdgeData> | null>(null);
  const latestSelectionRef = useRef<WorkflowEditorSelectionState>(selection);
  const documentContext = useMemo(() => createWorkflowEditorDocumentContext(document), [document]);
  // Changes made earlier in the same event and not rendered yet (#302). One event can report
  // several changes, such as GraphCanvas removing a node through onNodesChange and then its
  // connections through onEdgesChange. Each builds on the previous one instead of the rendered
  // document and runtime history, so none writes back stale state or drops an earlier entry.
  const pendingEventRef = useRef<{
    document: WorkflowEditorDocument<TNodeData, TEdgeData>;
    runtime: GraphEditorRuntimeState<TNodeData, TEdgeData, WorkflowEditorPortType>;
  } | null>(null);
  useLayoutEffect(() => {
    pendingEventRef.current = null;
  });
  // The runtime document an open node drag started from (#300), until the drag ends.
  const dragStartRef = useRef<WorkflowEditorDocument<TNodeData, TEdgeData> | null>(null);
  const toWorkflowDocument = (
    state: GraphEditorRuntimeState<TNodeData, TEdgeData, WorkflowEditorPortType>,
  ) => state.document as WorkflowEditorDocument<TNodeData, TEdgeData>;
  /** The document with the changes this event has made so far. */
  const getLatestDocument = () => pendingEventRef.current?.document ?? document;

  const emitGraphRuntimeSelection = (
    nextSelection: WorkflowEditorSelectionState,
    selectionDocument: WorkflowEditorDocument<TNodeData, TEdgeData> = getLatestDocument(),
    options: { syncRuntime?: boolean } = {},
  ) => {
    const normalizedSelection = normalizeWorkflowEditorSelection(selectionDocument, nextSelection);
    latestSelectionRef.current = normalizedSelection;

    if (!externalSelectionProvided) {
      setInternalSelection(normalizedSelection);
    }

    const pending = pendingEventRef.current;
    if (pending && options.syncRuntime !== false) {
      pending.runtime = setGraphEditorRuntimeSelection(pending.runtime, normalizedSelection);
    }
    if (options.syncRuntime !== false) {
      setGraphRuntime((current) =>
        areWorkflowWorkbenchSelectionsEqual(current.selection, normalizedSelection)
          ? current
          : setGraphEditorRuntimeSelection(current, normalizedSelection),
      );
    }

    onSelectionStateChange?.(normalizedSelection);
    onSelectionChange?.(selectionStateToSingleSelection(selectionDocument, normalizedSelection));
  };

  /**
   * Emits a document. While a node drag is open, every change is a transient frame of it, so a
   * host that owns history folds it into the drag's one step (#300).
   */
  const emitGraphRuntimeDocument = (nextDocument: WorkflowEditorDocument<TNodeData, TEdgeData>) => {
    const emittedDocument = withRetainedWorkflowEdges(nextDocument);
    lastEmittedDocumentRef.current = emittedDocument;
    if (dragStartRef.current !== null) {
      onDocumentChange?.(emittedDocument, { transient: true });
    } else {
      onDocumentChange?.(emittedDocument);
    }
  };

  /**
   * Applies an operation. A node drag is one undo step (#300), as in graph-editor's workbench:
   * `drag: "move"` frames change the document without history; the drag's end, or the first
   * recorded operation while it is open (such as a drop that splits a connection), records the
   * whole drag as one step from the document it started from. A drag that ends where it started
   * records nothing.
   */
  const dispatchGraphOperation = (
    operation: WorkflowWorkbenchGraphOperation<TNodeData, TEdgeData>,
    options?: {
      merge?: boolean;
      emitDocument?: boolean;
      emitSelection?: boolean;
      drag?: "move" | "end";
    },
  ) => {
    const pending = pendingEventRef.current;
    const baseDocument = pending?.document ?? document;
    const currentRuntime = pending?.runtime ?? graphRuntime;
    if (options?.drag === "move") {
      dragStartRef.current ??= toWorkflowDocument(currentRuntime);
    }
    const dragStart = dragStartRef.current;
    const endsDrag =
      dragStart !== null &&
      (options?.drag === "end" ||
        (options?.drag === undefined && isRecordedGraphOperation(operation)));
    let nextRuntime: GraphEditorRuntimeState<TNodeData, TEdgeData, WorkflowEditorPortType>;
    if (endsDrag) {
      dragStartRef.current = null;
      // Back to where the drag started, keeping the history before it, then one step to its end.
      const startRuntime = resetGraphEditorRuntime(currentRuntime, dragStart, {
        selection: currentRuntime.selection,
        preserveOperationHistory: true,
      });
      nextRuntime = applyGraphEditorOperation(
        startRuntime,
        withGraphOperationHistory(operation, true),
      );
      if (areWorkflowWorkbenchDocumentsEqual(toWorkflowDocument(nextRuntime), dragStart)) {
        nextRuntime = applyGraphEditorOperation(
          startRuntime,
          withGraphOperationHistory(operation, false),
        );
      }
    } else {
      nextRuntime = applyGraphEditorOperation(
        currentRuntime,
        options?.drag === "move" ? withGraphOperationHistory(operation, false) : operation,
        { merge: options?.merge },
      );
      // The end of a drag that never opened, such as a click on a node, changes nothing.
      if (
        options?.drag === "end" &&
        areWorkflowWorkbenchDocumentsEqual(
          toWorkflowDocument(nextRuntime),
          toWorkflowDocument(currentRuntime),
        )
      ) {
        return;
      }
    }
    setGraphRuntime(nextRuntime);

    const nextDocument = nextRuntime.document as WorkflowEditorDocument<TNodeData, TEdgeData>;
    pendingEventRef.current = { document: nextDocument, runtime: nextRuntime };
    if (
      options?.emitDocument !== false &&
      // A drag's end is always reported, so a host that owns history closes the drag too.
      (endsDrag || !areWorkflowWorkbenchDocumentsEqual(nextDocument, baseDocument))
    ) {
      emitGraphRuntimeDocument(nextDocument);
    }

    if (options?.emitSelection !== false) {
      emitGraphRuntimeSelection(nextRuntime.selection, nextDocument, { syncRuntime: false });
    }
  };

  /**
   * Commits a document, or an update of the latest one. Pass a function whenever the change can
   * follow another change in the same event (#302), so it never writes back what that change removed.
   */
  const commitDocument = (
    next:
      | WorkflowEditorDocument<TNodeData, TEdgeData>
      | ((
          latest: WorkflowEditorDocument<TNodeData, TEdgeData>,
        ) => WorkflowEditorDocument<TNodeData, TEdgeData>),
    options: {
      selectionAfter?: WorkflowEditorSelectionState | null;
      history?: boolean;
      /** A frame (`move`) or the end of a node drag, recorded as one step (#300). */
      drag?: "move" | "end";
    } = {},
  ) => {
    dispatchGraphOperation(
      createWorkflowWorkbenchDocumentOperation(
        typeof next === "function" ? next(getLatestDocument()) : next,
        options.selectionAfter,
        options.history ?? true,
      ),
      {
        emitSelection: options.selectionAfter !== undefined,
        ...(options.drag ? { drag: options.drag } : {}),
      },
    );
  };

  useEffect(() => {
    if (lastEmittedDocumentRef.current === sourceDocument) {
      lastEmittedDocumentRef.current = null;
      return;
    }

    setGraphRuntime((current) =>
      resetGraphEditorRuntime(current, normalizedRuntimeDocument, { selection }),
    );
  }, [sourceDocument, normalizedRuntimeDocument]);

  useEffect(() => {
    latestSelectionRef.current = selection;
    setGraphRuntime((current) =>
      areWorkflowWorkbenchSelectionsEqual(current.selection, selection)
        ? current
        : setGraphEditorRuntimeSelection(current, selection),
    );
  }, [selection]);

  const emitSelectionState = (
    nextSelection: WorkflowEditorSelectionState,
    selectionDocument: WorkflowEditorDocument<TNodeData, TEdgeData> = getLatestDocument(),
  ) => {
    emitGraphRuntimeSelection(nextSelection, selectionDocument);
  };

  // Linked shared templates follow the catalog (#65): compatible revisions apply when published.
  useEffect(() => {
    if (!document.nodes.some((node) => node.templateRef)) return;
    const resolved = resolveWorkflowEditorLinkedNodes(document, linkedTemplates);
    if (resolved.document !== document) {
      commitDocument(resolved.document, { history: false });
    }
    // Resolution is idempotent, so re-running on its own result settles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [document, linkedTemplates]);

  // Work that resumes after an await, such as a paste waiting for the clipboard permission prompt,
  // must not continue with the document, runtime and host callbacks of the render that started it.
  const latestRef = useRef({
    commitDocument,
    dispatchGraphOperation,
    emitSelectionState,
    getLatestDocument,
  });
  useLayoutEffect(() => {
    latestRef.current = {
      commitDocument,
      dispatchGraphOperation,
      emitSelectionState,
      getLatestDocument,
    };
  });

  return {
    /** The functions of the latest render, for work that resumes after an await. */
    getLatestActions: () => latestRef.current,
    commitDocument,
    dispatchGraphOperation,
    document,
    documentContext,
    emitGraphRuntimeDocument,
    emitGraphRuntimeSelection,
    emitSelectionState,
    externalSelectionProvided,
    getLatestDocument,
    graphRuntime,
    latestSelectionRef,
    selection,
    setGraphRuntime,
    setInternalSelection,
  };
}
