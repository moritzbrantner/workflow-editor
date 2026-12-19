import {
  applyGraphEditorAnnotationChange,
  followGraphEditorAnnotationsToNodes,
  normalizeGraphEditorAnnotations,
  type GraphEditorAnnotation,
  type GraphEditorAnnotationChange,
  type GraphEditorAnnotationTarget,
  type GraphEditorSelectionState,
} from "@moritzbrantner/graph-editor/core";
import {
  createGraphEditorAnnotationOperation,
  type GraphEditorOperation,
} from "@moritzbrantner/graph-editor/operations";

import type { WorkflowEditorDocument, WorkflowEditorPortType } from "./core-types";
import { followWorkflowEditorWireTiesToNodes, withWorkflowEditorWireTies } from "./core-wire-ties";

/**
 * Canvas notes (#306, graph-editor #218) are graph-editor presentation metadata on a Workflow
 * Document, like wire ties: plain-text boxes in `document.annotations`, optionally attached to a
 * node or group. A note never changes a node, a Connection, a typed port, validation or the
 * compiled workflow. These helpers keep the typed document's `annotations` canonical with the
 * graph-editor rules; drawing, editing gestures and search stay in graph-editor's `GraphCanvas`.
 */
export type WorkflowEditorAnnotation = GraphEditorAnnotation;
/** The node or group a note is attached to. */
export type WorkflowEditorAnnotationTarget = GraphEditorAnnotationTarget;
/** One note edit: `create`, `edit`, `move`, `resize`, `attach` or `remove` (graph-editor's change). */
export type WorkflowEditorAnnotationChange = GraphEditorAnnotationChange;

/** The parts of a document that presentation metadata (wire ties and notes) is checked against. */
export type WorkflowEditorPresentationDocument = {
  nodes: unknown[];
  edges: unknown[];
  groups?: unknown[];
  wireTies?: unknown;
  annotations?: unknown;
};

function ids(values: readonly unknown[] | undefined) {
  return new Set(
    (values ?? []).flatMap((value) =>
      typeof value === "object" &&
      value !== null &&
      typeof (value as { id?: unknown }).id === "string"
        ? [(value as { id: string }).id]
        : [],
    ),
  );
}

/**
 * The document with `annotations` normalized against its own nodes and groups: malformed or
 * repeated notes are dropped, sizes are clamped, an attachment whose node or group is gone is
 * removed while the note and its text stay, and the key is omitted when no note remains.
 * `source` supplies the notes to keep (defaults to the document's own).
 */
export function withWorkflowEditorAnnotations<TDocument extends WorkflowEditorPresentationDocument>(
  document: TDocument,
  source: unknown = document.annotations,
): TDocument {
  const annotations = normalizeGraphEditorAnnotations(source, {
    nodeIds: ids(document.nodes),
    groupIds: ids(document.groups),
  });
  const { annotations: _previous, ...rest } = document;
  return (annotations.length > 0 ? { ...rest, annotations } : rest) as TDocument;
}

/**
 * Canonical presentation metadata (wire ties and notes) for the document's own nodes, edges and
 * groups, taken from `source` (defaults to the document). Workflow normalization ends with it, and
 * workflow mutations apply it before graph-editor's strict mutations, which reject a tie member
 * whose Connection or a note target that was removed.
 */
export function withWorkflowEditorPresentation<
  TDocument extends WorkflowEditorPresentationDocument,
>(
  document: TDocument,
  source: Pick<WorkflowEditorPresentationDocument, "wireTies" | "annotations"> = document,
): TDocument {
  return withWorkflowEditorAnnotations(
    withWorkflowEditorWireTies(document, source.wireTies),
    source.annotations,
  );
}

/** Applies one note change to a Workflow Document; nodes, edges, groups and ports stay untouched. */
export function changeWorkflowEditorAnnotations<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  change: WorkflowEditorAnnotationChange,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  const annotations = applyGraphEditorAnnotationChange(document.annotations, change, {
    nodeIds: ids(document.nodes),
    groupIds: ids(document.groups),
  });
  if (annotations === document.annotations) {
    return document;
  }
  return withWorkflowEditorAnnotations(document, annotations);
}

/**
 * The `graph.annotation` operation for a Workflow Document: one undoable, replayable step per
 * completed note gesture, key press or command. It keeps graph-editor's id, label and change
 * metadata but applies the change without graph-editor's strict document normalization, which
 * does not know workflow port conventions.
 */
export function createWorkflowEditorAnnotationOperation<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  change: WorkflowEditorAnnotationChange,
  options: {
    selectionBefore?: GraphEditorSelectionState;
    selectionAfter?: GraphEditorSelectionState;
  } = {},
): GraphEditorOperation<TNodeData, TEdgeData, WorkflowEditorPortType> {
  return {
    ...createGraphEditorAnnotationOperation<TNodeData, TEdgeData, WorkflowEditorPortType>(
      change,
      options,
    ),
    apply: (document) =>
      changeWorkflowEditorAnnotations(
        document as WorkflowEditorDocument<TNodeData, TEdgeData>,
        change,
      ) as typeof document,
  };
}

/**
 * Moves what hangs on nodes after they moved: wire ties (#168) and attached notes (#306). `rigid`
 * (drags, nudges, align, group moves) moves a tie or a group's note only when its whole bundle or
 * group moved by one offset; `average` (arrange) uses the mean offset. A note on a node always
 * follows that node; free-standing notes never move. Returns `next` itself when nothing follows.
 */
export function followWorkflowEditorAttachmentsToNodes<
  TDocument extends WorkflowEditorDocument<unknown, unknown>,
>(previous: Pick<TDocument, "nodes">, next: TDocument, mode: "rigid" | "average" = "rigid") {
  const tied = followWorkflowEditorWireTiesToNodes(previous, next, mode);
  const annotations = followGraphEditorAnnotationsToNodes(
    tied.annotations,
    tied.groups,
    previous.nodes,
    tied.nodes,
    mode,
  );
  return annotations === tied.annotations ? tied : { ...tied, annotations };
}
