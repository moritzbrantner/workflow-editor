import { useRef, useState } from "react";
import {
  createGraphEditorAnnotation,
  getGraphEditorGroupBounds,
  getGraphEditorGroupCollapseProjection,
  type GraphEditorBounds,
  type GraphEditorDocument,
} from "@moritzbrantner/graph-editor/core";
import type { GraphEditorOperation } from "@moritzbrantner/graph-editor/operations";
import type { GraphCanvasViewportControl } from "@moritzbrantner/graph-editor/react";

import {
  createWorkflowEditorAnnotationOperation,
  type WorkflowEditorAnnotation,
  type WorkflowEditorAnnotationChange,
  type WorkflowEditorDocument,
  type WorkflowEditorNode,
  type WorkflowEditorPortType,
  type WorkflowEditorSelectionState,
} from "../core";
import type { WorkflowEditorNodeLayoutDrafts } from "../core-node-layout";
import { getWorkflowEditorRenderedNodeSize } from "../react-snap";

/**
 * Where each group's frame (or collapsed card) is drawn, from the same projection GraphCanvas
 * draws them with (graph-editor #162): member bounds plus the shared frame padding, and a
 * collapsed group's card at the frame's top-left corner.
 */
export function getWorkflowEditorGroupFrameBounds<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  drafts: WorkflowEditorNodeLayoutDrafts = {},
): Map<string, GraphEditorBounds> {
  // Both projections hand back the document's own nodes.
  const getNodeBounds = (node: { id: string }) => {
    const workflowNode = node as WorkflowEditorNode<unknown>;
    return {
      x: workflowNode.x,
      y: workflowNode.y,
      ...getWorkflowEditorRenderedNodeSize(workflowNode, drafts),
    };
  };
  const graphDocument = document as unknown as GraphEditorDocument<TNodeData, TEdgeData>;
  const bounds = new Map(
    getGraphEditorGroupBounds(graphDocument, getNodeBounds).map(
      (group) => [group.groupId, group.bounds] as const,
    ),
  );
  if ((document.groups ?? []).some((group) => group.minimized === true)) {
    for (const card of getGraphEditorGroupCollapseProjection(graphDocument, { getNodeBounds })
      .groups) {
      bounds.set(card.groupId, card.bounds);
    }
  }
  return bounds;
}

/**
 * A new note for the Add note command (#306), with graph-editor's one placement rule: beside the
 * primary selected node or group (measured with the workflow's node geometry, a collapsed group by
 * its card), else in the middle of `visibleBounds`. Attached to that node or group.
 */
export function planWorkflowEditorNote<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  selection: WorkflowEditorSelectionState,
  options: {
    visibleBounds?: GraphEditorBounds | null;
    drafts?: WorkflowEditorNodeLayoutDrafts;
    text?: string;
  } = {},
): WorkflowEditorAnnotation {
  const primary = selection.primary;
  let placement: Pick<
    NonNullable<Parameters<typeof createGraphEditorAnnotation>[1]>,
    "target" | "targetBounds"
  > = {};
  if (primary?.type === "node") {
    const node = document.nodes.find((candidate) => candidate.id === primary.id);
    if (node) {
      placement = {
        target: { type: "node", id: node.id },
        targetBounds: {
          x: node.x,
          y: node.y,
          ...getWorkflowEditorRenderedNodeSize(node, options.drafts),
        },
      };
    }
  } else if (primary?.type === "group") {
    const bounds = getWorkflowEditorGroupFrameBounds(document, options.drafts).get(primary.id);
    if (bounds) {
      placement = { target: { type: "group", id: primary.id }, targetBounds: bounds };
    }
  }
  return createGraphEditorAnnotation(document.annotations, {
    ...placement,
    ...(options.visibleBounds ? { visibleBounds: options.visibleBounds } : {}),
    ...(options.text === undefined ? {} : { text: options.text }),
  });
}

/** The visible graph area of a viewport without a mounted canvas (a nominal 960 by 640 surface). */
function getWorkflowEditorFallbackVisibleBounds(
  viewport: WorkflowEditorDocument<unknown, unknown>["viewport"],
): GraphEditorBounds {
  const zoom = Math.max(viewport?.zoom ?? 1, 0.1);
  return {
    x: -(viewport?.x ?? 0) / zoom,
    y: -(viewport?.y ?? 0) / zoom,
    width: 960 / zoom,
    height: 640 / zoom,
  };
}

type WorkflowWorkbenchAnnotationsRuntime<TNodeData, TEdgeData> = {
  dispatchGraphOperation: (
    operation: GraphEditorOperation<TNodeData, TEdgeData, WorkflowEditorPortType>,
    options?: { emitSelection?: boolean },
  ) => void;
  getLatestDocument: () => WorkflowEditorDocument<TNodeData, TEdgeData>;
  latestSelectionRef: { readonly current: WorkflowEditorSelectionState };
};

/**
 * Canvas notes shared by `WorkflowWorkbench` and `useWorkflowWorkbenchController` (#306).
 * graph-editor's `GraphCanvas` draws the notes and owns their gestures (add, edit, move, resize,
 * attach, delete, find); this only turns each completed change into one `graph.annotation`
 * operation on the typed document, so it is one undo step, and offers the `add-note` command.
 * Iteration body views keep no document-level presentation, so notes are off there
 * (`enabled: false`).
 */
export function useWorkflowWorkbenchAnnotations<TNodeData, TEdgeData>({
  runtime,
  document,
  enabled,
  readOnly,
  viewportControlRef,
  layoutDrafts,
}: {
  runtime: WorkflowWorkbenchAnnotationsRuntime<TNodeData, TEdgeData>;
  document: WorkflowEditorDocument<TNodeData, TEdgeData>;
  enabled: boolean;
  readOnly: boolean;
  /** The canvas's viewport control: a new note is placed in the part of the graph in view. */
  viewportControlRef?: { readonly current: GraphCanvasViewportControl | null };
  /** Unsaved inline edits that change node sizes, so a note lands beside what is drawn. */
  layoutDrafts?: WorkflowEditorNodeLayoutDrafts;
}) {
  const { dispatchGraphOperation, getLatestDocument, latestSelectionRef } = runtime;
  const [editingAnnotationId, setEditingAnnotationIdState] = useState<string | null>(null);
  const latestEditingRef = useRef(editingAnnotationId);
  latestEditingRef.current = editingAnnotationId;
  const editable = enabled && !readOnly;

  const setEditingAnnotationId = (annotationId: string | null) => {
    if (latestEditingRef.current === annotationId) return;
    latestEditingRef.current = annotationId;
    setEditingAnnotationIdState(annotationId);
  };

  const changeAnnotations = (change: WorkflowEditorAnnotationChange) => {
    if (!editable) return;
    const selection = latestSelectionRef.current;
    dispatchGraphOperation(
      createWorkflowEditorAnnotationOperation<TNodeData, TEdgeData>(change, {
        selectionBefore: selection,
        selectionAfter: selection,
      }),
      { emitSelection: false },
    );
  };

  const addNote = () => {
    if (!editable) return;
    const latest = getLatestDocument();
    const annotation = planWorkflowEditorNote(latest, latestSelectionRef.current, {
      visibleBounds:
        viewportControlRef?.current?.getVisibleBounds?.() ??
        getWorkflowEditorFallbackVisibleBounds(latest.viewport),
      drafts: layoutDrafts,
    });
    changeAnnotations({ type: "create", annotation });
    setEditingAnnotationId(annotation.id);
  };

  const commands = enabled
    ? [{ id: "add-note", label: "Add note", disabled: !editable, run: addNote }]
    : [];

  /** Runs `add-note`; false when `commandId` is not a note command. */
  const runCommand = (commandId: string) => {
    if (commandId !== "add-note" || !enabled) return false;
    addNote();
    return true;
  };

  // A note whose editor is open but which an undo, a deletion or a reload removed closes.
  const openEditor =
    editingAnnotationId &&
    (document.annotations ?? []).some((annotation) => annotation.id === editingAnnotationId)
      ? editingAnnotationId
      : null;

  return {
    /** Whether this workbench offers notes at all (false in iteration body views). */
    enabled,
    editable,
    commands,
    runCommand,
    /** The `view` fields of graph-editor's `GraphWorkbenchController`. */
    view: {
      annotationsEnabled: enabled,
      editingAnnotationId: openEditor,
      setEditingAnnotationId,
    },
    /** The `actions` fields of graph-editor's `GraphWorkbenchController`. */
    actions: { addNote, changeAnnotations },
    /** The `annotations` section of `WorkflowWorkbenchController`. */
    controller: {
      enabled,
      editable,
      addNote,
      changeAnnotations,
      editingAnnotationId: openEditor,
      setEditingAnnotationId,
    },
    /** `GraphCanvas` props: notes render whenever enabled; edits only when editable. */
    canvasProps: enabled
      ? {
          enableAnnotations: true,
          annotations: document.annotations,
          editingAnnotationId: openEditor,
          onEditingAnnotationIdChange: setEditingAnnotationId,
          ...(editable
            ? {
                onAnnotationsChange: (
                  _annotations: WorkflowEditorAnnotation[],
                  change: WorkflowEditorAnnotationChange,
                ) => changeAnnotations(change),
              }
            : {}),
        }
      : { enableAnnotations: false },
  };
}

export type WorkflowWorkbenchAnnotations = ReturnType<typeof useWorkflowWorkbenchAnnotations>;
