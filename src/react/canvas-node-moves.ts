import { useRef } from "react";
import {
  followWorkflowEditorAttachmentsToNodes,
  normalizeWorkflowEditorDocument,
  type WorkflowEditorTypeDefinition,
} from "../core";
import {
  snapWorkflowEditorNodePositionToCompatiblePort,
  snapWorkflowEditorNodeToCompatiblePort,
} from "../react-snap";
import { keepDesignPresentation } from "./workbench-model";
import type { useWorkflowWorkbenchRuntime } from "./workbench-runtime";
import type { WorkflowBuilderNodeData } from "./workflow-builder";
import { fromUiWorkflowBuilderNodes } from "./workflow-builder-adapters";

/** Node drags and nudges GraphCanvas reports: following attachments, port snapping, undo steps. */
export function useWorkflowCanvasNodeMoves<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
>({
  runtime: { commitDocument, documentContext, getLatestDocument },
  typeDefinitions,
}: {
  runtime: ReturnType<typeof useWorkflowWorkbenchRuntime<TNodeData, TEdgeData>>;
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
}) {
  // Nodes a drag snapped to a compatible port; its end connects them (#300).
  const pendingNodeSnapRef = useRef<ReadonlySet<string> | null>(null);
  /** The drag now ends as an ordinary move, without connecting the snapped node. */
  const cancelNodeSnap = () => {
    pendingNodeSnapRef.current = null;
  };

  /**
   * The latest document with the nodes GraphCanvas reports, built on the changes this event
   * already made (#302): GraphCanvas reports from the rendered graph, which still holds what an
   * earlier change removed. A single moved node snaps its position to a compatible port, and is
   * remembered so the drag's end can connect it.
   */
  const withCanvasNodes = (changedNodes: readonly WorkflowBuilderNodeData[]) => {
    const current = getLatestDocument();
    const currentNodeById = new Map(current.nodes.map((node) => [node.id, node]));
    const nodes = changedNodes.filter(
      (node) => currentNodeById.has(node.id) || !documentContext.nodeById.has(node.id),
    );
    const nodeIds = new Set(nodes.map((node) => node.id));
    const movedNodeIds = nodes
      .filter((node) => {
        const currentNode = currentNodeById.get(node.id);
        return currentNode && (currentNode.x !== node.x || currentNode.y !== node.y);
      })
      .map((node) => node.id);
    // A tie whose whole bundle moves together (a group or multi-node drag or nudge) moves with
    // it (#168); a note follows the node, or the whole group, it is attached to (#306).
    const nextDocument = normalizeWorkflowEditorDocument(
      followWorkflowEditorAttachmentsToNodes(current, {
        ...current,
        nodes: keepDesignPresentation(
          fromUiWorkflowBuilderNodes([...nodes], current.nodes),
          documentContext.nodeById,
        ),
        edges: current.edges.filter(
          (edge) => nodeIds.has(edge.sourceNodeId) && nodeIds.has(edge.targetNodeId),
        ),
      }),
    ).document;
    // Snapping each member separately distorts a group or multi-selection.
    if (movedNodeIds.length > 1) {
      pendingNodeSnapRef.current = null;
    }
    if (movedNodeIds.length !== 1) {
      return { document: nextDocument, moved: movedNodeIds.length > 0 };
    }
    const movedNodeId = movedNodeIds[0]!;
    pendingNodeSnapRef.current = new Set([...(pendingNodeSnapRef.current ?? []), movedNodeId]);
    return {
      document: snapWorkflowEditorNodePositionToCompatiblePort(nextDocument, movedNodeId, {
        typeDefinitions,
      }),
      moved: true,
    };
  };

  /**
   * The end of a node drag or nudge: its final positions, connected to a port its single node
   * snapped to, are one undo step with the frames before them (#300). A release that never moved
   * a node records nothing.
   */
  const commitCanvasNodesEnd = (changedNodes: readonly WorkflowBuilderNodeData[]) => {
    const { document: movedDocument, moved } = withCanvasNodes(changedNodes);
    const snapNodeIds = pendingNodeSnapRef.current ?? [];
    pendingNodeSnapRef.current = null;
    commitDocument(
      [...snapNodeIds].reduce(
        (next, nodeId) => snapWorkflowEditorNodeToCompatiblePort(next, nodeId, { typeDefinitions }),
        moved ? movedDocument : getLatestDocument(),
      ),
      { drag: "end" },
    );
  };

  return { cancelNodeSnap, commitCanvasNodesEnd, withCanvasNodes };
}
