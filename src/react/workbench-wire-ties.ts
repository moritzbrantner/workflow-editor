import { useState } from "react";
import {
  getGraphEditorWireTieByEdgeId,
  planGraphEditorWireTieForEdges,
} from "@moritzbrantner/graph-editor/core";
import type { GraphEditorOperation } from "@moritzbrantner/graph-editor/operations";
import { planGraphCanvasWireTieFromEndpoints } from "@moritzbrantner/graph-editor/react";

import {
  createWorkflowEditorWireTieOperation,
  type WorkflowEditorDocument,
  type WorkflowEditorPortType,
  type WorkflowEditorSelectionState,
  type WorkflowEditorWireTie,
  type WorkflowEditorWireTieChange,
} from "../core";
import { getWorkflowEditorPortCenter } from "../react-snap";

/**
 * The change that ties the given Connections from a command: placed at the mean midpoint of their
 * ports (the canvas geometry model), or extending the one tie that already holds some of them.
 */
export function planWorkflowEditorWireTieForEdges<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  edgeIds: readonly string[],
): WorkflowEditorWireTieChange | null {
  const nodeById = new Map(document.nodes.map((node) => [node.id, node] as const));
  const selected = new Set(edgeIds);
  const plan = planGraphCanvasWireTieFromEndpoints(
    document.edges.flatMap((edge) => {
      if (!selected.has(edge.id)) return [];
      const sourceNode = nodeById.get(edge.sourceNodeId);
      const targetNode = nodeById.get(edge.targetNodeId);
      const source = sourceNode
        ? getWorkflowEditorPortCenter(sourceNode, "output", edge.sourcePortId)
        : null;
      const target = targetNode
        ? getWorkflowEditorPortCenter(targetNode, "input", edge.targetPortId)
        : null;
      return source && target ? [{ id: edge.id, source, target }] : [];
    }),
  );
  return plan
    ? planGraphEditorWireTieForEdges(document.wireTies, plan.edgeIds, plan.position)
    : null;
}

/** The tie holding a Connection, if any. */
export function getWorkflowEditorWireTieForEdge(
  document: Pick<WorkflowEditorDocument<unknown, unknown>, "wireTies">,
  edgeId: string,
): WorkflowEditorWireTie | undefined {
  return getGraphEditorWireTieByEdgeId(document.wireTies).get(edgeId);
}

/**
 * Wire-tie state and commands shared by `WorkflowWorkbench` and `useWorkflowWorkbenchController`
 * (#168). Gestures, routing and hit geometry stay in graph-editor's `GraphCanvas`; this only
 * turns each completed tie change into one `graph.wire-tie` operation on the typed document.
 * Iteration body views keep no document-level layout, so ties are off there (`enabled: false`).
 */
export function useWorkflowWorkbenchWireTies<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
>({
  document,
  dispatchGraphOperation,
  enabled,
  readOnly,
  selection,
}: {
  document: WorkflowEditorDocument<TNodeData, TEdgeData>;
  dispatchGraphOperation: (
    operation: GraphEditorOperation<TNodeData, TEdgeData, WorkflowEditorPortType>,
    options?: { emitSelection?: boolean },
  ) => void;
  enabled: boolean;
  readOnly: boolean;
  selection: WorkflowEditorSelectionState;
}) {
  const [requestedMode, setRequestedMode] = useState(false);
  const editable = enabled && !readOnly;
  const wireTieMode = editable && requestedMode;
  const tieByEdgeId = getGraphEditorWireTieByEdgeId(document.wireTies);

  const commitWireTieChange = (change: WorkflowEditorWireTieChange) => {
    if (!editable) return;
    dispatchGraphOperation(
      createWorkflowEditorWireTieOperation<TNodeData, TEdgeData>(change, {
        selectionBefore: selection,
        selectionAfter: selection,
      }),
      { emitSelection: false },
    );
  };

  const canTieSelection = editable && selection.edgeIds.length > 0;
  const canUntieSelection = editable && selection.edgeIds.some((edgeId) => tieByEdgeId.has(edgeId));

  const tieSelection = () => {
    if (!canTieSelection) return;
    const change = planWorkflowEditorWireTieForEdges(document, selection.edgeIds);
    if (change) commitWireTieChange(change);
  };

  const untieSelection = () => {
    if (!canUntieSelection) return;
    commitWireTieChange({ type: "untie", edgeIds: [...selection.edgeIds] });
  };

  const setWireTieMode = (next: boolean) => setRequestedMode(next);

  return {
    /** Whether this workbench offers ties at all (false in iteration body views). */
    enabled,
    editable,
    wireTieMode,
    setWireTieMode,
    canTieSelection,
    canUntieSelection,
    commitWireTieChange,
    tieSelection,
    untieSelection,
    /** graph-editor's `tie-edges`/`untie-edges` commands, for the graph controller's command list. */
    commands: enabled
      ? [
          {
            id: "tie-edges",
            label: "Tie connections",
            disabled: !canTieSelection,
            run: tieSelection,
          },
          {
            id: "untie-edges",
            label: "Untie connections",
            disabled: !canUntieSelection,
            run: untieSelection,
          },
        ]
      : [],
    /** The `wireTies` section of `WorkflowWorkbenchController`. */
    controller: {
      enabled,
      mode: wireTieMode,
      setMode: setWireTieMode,
      canTieSelection,
      canUntieSelection,
      tieSelection,
      untieSelection,
    },
    /** `GraphCanvas` props: ties render whenever enabled; edits only when editable. */
    canvasProps: enabled
      ? {
          wireTies: document.wireTies,
          ...(editable
            ? {
                onWireTiesChange: (
                  _wireTies: WorkflowEditorWireTie[],
                  change: WorkflowEditorWireTieChange,
                ) => commitWireTieChange(change),
                wireTieMode,
                onWireTieModeChange: setWireTieMode,
              }
            : {}),
        }
      : {},
  };
}

export type WorkflowWorkbenchWireTies = ReturnType<typeof useWorkflowWorkbenchWireTies>;
