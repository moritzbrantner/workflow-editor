import {
  applyGraphEditorWireTieChange,
  followGraphEditorWireTiesToNodes,
  normalizeGraphEditorWireTies,
  type GraphEditorSelectionState,
  type GraphEditorWireTie,
  type GraphEditorWireTieChange,
} from "@moritzbrantner/graph-editor/core";
import {
  createGraphEditorWireTieOperation,
  type GraphEditorOperation,
} from "@moritzbrantner/graph-editor/operations";

import type { WorkflowEditorDocument, WorkflowEditorPortType } from "./core-types";

/**
 * Wire ties (#168) are graph-editor presentation metadata on a Workflow Document: a tie routes
 * existing Connections through one movable point and never changes an edge, a typed port or the
 * compiled workflow. These helpers keep the typed document's `wireTies` canonical with the
 * graph-editor rules; the gestures, routing and geometry stay in graph-editor.
 */
export type WorkflowEditorWireTie = GraphEditorWireTie;
/** One tie edit: `create`, `extend`, `move`, `remove` or `untie` (graph-editor's change). */
export type WorkflowEditorWireTieChange = GraphEditorWireTieChange;

/**
 * The document with `wireTies` normalized against its own edges: members whose Connection is gone
 * are dropped, empty ties disappear and the key is omitted when no tie remains. `source` supplies
 * the ties to keep (defaults to the document's own). Workflow mutations also apply it before
 * calling graph-editor's strict mutations, which reject a member whose Connection was removed.
 */
export function withWorkflowEditorWireTies<TDocument extends { edges: unknown[] }>(
  document: TDocument,
  source: unknown = (document as { wireTies?: unknown }).wireTies,
): TDocument {
  const edgeIds = new Set(
    document.edges.flatMap((edge) =>
      typeof edge === "object" && edge !== null && typeof (edge as { id?: unknown }).id === "string"
        ? [(edge as { id: string }).id]
        : [],
    ),
  );
  const wireTies = normalizeGraphEditorWireTies(source, edgeIds);
  const { wireTies: _previous, ...rest } = document as TDocument & { wireTies?: unknown };
  return (wireTies.length > 0 ? { ...rest, wireTies } : rest) as TDocument;
}

/** Applies one tie change to a Workflow Document; edges, nodes and ports stay untouched. */
export function changeWorkflowEditorWireTies<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  change: WorkflowEditorWireTieChange,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  const wireTies = applyGraphEditorWireTieChange(
    document.wireTies,
    change,
    new Set(document.edges.map((edge) => edge.id)),
  );
  if (wireTies === document.wireTies) {
    return document;
  }
  return withWorkflowEditorWireTies(document, wireTies);
}

/**
 * The `graph.wire-tie` operation for a Workflow Document: one undoable, replayable step per
 * completed tie gesture, key press or command. It keeps graph-editor's id, label and change
 * metadata but applies the change without graph-editor's strict document normalization, which
 * does not know workflow port conventions.
 */
export function createWorkflowEditorWireTieOperation<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  change: WorkflowEditorWireTieChange,
  options: {
    selectionBefore?: GraphEditorSelectionState;
    selectionAfter?: GraphEditorSelectionState;
  } = {},
): GraphEditorOperation<TNodeData, TEdgeData, WorkflowEditorPortType> {
  return {
    ...createGraphEditorWireTieOperation<TNodeData, TEdgeData, WorkflowEditorPortType>(
      change,
      options,
    ),
    apply: (document) =>
      changeWorkflowEditorWireTies(
        document as WorkflowEditorDocument<TNodeData, TEdgeData>,
        change,
      ) as typeof document,
  };
}

/**
 * Moves ties with the nodes they bundle. `rigid` (drags, nudges, group moves) translates a tie
 * only when every endpoint of every member moved by the same offset; `average` (arrange) uses the
 * members' mean offset. Returns `next` itself when no tie moves.
 */
export function followWorkflowEditorWireTiesToNodes<
  TDocument extends WorkflowEditorDocument<unknown, unknown>,
>(previous: Pick<TDocument, "nodes">, next: TDocument, mode: "rigid" | "average" = "rigid") {
  const wireTies = followGraphEditorWireTiesToNodes(
    next.wireTies,
    next.edges,
    previous.nodes,
    next.nodes,
    mode,
  );
  return wireTies === next.wireTies ? next : { ...next, wireTies };
}
