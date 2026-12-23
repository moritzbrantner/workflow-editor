import {
  detectGraphEditorCycles,
  isGraphEditorDirectedAcyclicGraph,
  wouldCreateGraphEditorCycle,
} from "@moritzbrantner/graph-editor/core";
import {
  createWorkflowEditorDocumentContext,
  type WorkflowEditorDocumentContext,
} from "./core-context";
import type {
  WorkflowEditorConnectionInput,
  WorkflowEditorDocument,
  WorkflowEditorNode,
  WorkflowEditorPortType,
} from "./core-types";

export function detectWorkflowEditorCycles<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(document: WorkflowEditorDocument<TNodeData, TEdgeData>) {
  return detectGraphEditorCycles<TNodeData, TEdgeData, WorkflowEditorPortType>(document);
}

export function wouldCreateWorkflowEditorCycle<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  connection: WorkflowEditorConnectionInput,
  _context: WorkflowEditorDocumentContext<
    TNodeData,
    TEdgeData
  > = createWorkflowEditorDocumentContext(document),
) {
  return wouldCreateGraphEditorCycle<TNodeData, TEdgeData, WorkflowEditorPortType>(
    document,
    connection,
  );
}

export function isWorkflowEditorDirectedAcyclicGraph<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(document: WorkflowEditorDocument<TNodeData, TEdgeData>) {
  return isGraphEditorDirectedAcyclicGraph<TNodeData, TEdgeData, WorkflowEditorPortType>(document);
}

export function topologicallySortWorkflowEditorNodes<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(document: WorkflowEditorDocument<TNodeData, TEdgeData>) {
  const nodeLookup = new Map(document.nodes.map((node) => [node.id, node]));
  const inDegree = new Map(document.nodes.map((node) => [node.id, 0]));
  const context = createWorkflowEditorDocumentContext(document);

  for (const edge of document.edges) {
    if (inDegree.has(edge.targetNodeId)) {
      inDegree.set(edge.targetNodeId, (inDegree.get(edge.targetNodeId) ?? 0) + 1);
    }
  }

  const queue = document.nodes.filter((node) => inDegree.get(node.id) === 0).map((node) => node.id);
  const sorted: Array<WorkflowEditorNode<TNodeData>> = [];

  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const nodeId = queue[cursor]!;
    const node = nodeLookup.get(nodeId);

    if (node) {
      sorted.push(node);
    }

    for (const nextNodeId of context.adjacencyByNodeId.get(nodeId) ?? []) {
      const nextDegree = (inDegree.get(nextNodeId) ?? 0) - 1;
      inDegree.set(nextNodeId, nextDegree);

      if (nextDegree === 0) {
        queue.push(nextNodeId);
      }
    }
  }

  const sortedIds = new Set(sorted.map((node) => node.id));
  return [...sorted, ...document.nodes.filter((node) => !sortedIds.has(node.id))];
}
