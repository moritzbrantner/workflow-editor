import {
  addGraphEditorEdge,
  addGraphEditorNode,
  createGraphEditorGraphIndex,
  duplicateGraphEditorNode,
  moveGraphEditorGroup,
  moveGraphEditorNode,
  removeGraphEditorEdge,
  ungroupGraphEditorGroup,
  updateGraphEditorGroup,
  updateGraphEditorNode,
} from "@moritzbrantner/graph-editor/core";
import {
  followWorkflowEditorAttachmentsToNodes,
  withWorkflowEditorPresentation,
} from "./core-annotations";
import { createWorkflowEditorDocumentContext } from "./core-context";
import { createUniqueId, safeWorkflowEditorId } from "./core-ids";
import { normalizeWorkflowEditorDocument } from "./core-normalization";
import type {
  WorkflowEditorDocument,
  WorkflowEditorEdge,
  WorkflowEditorGroup,
  WorkflowEditorNode,
  WorkflowEditorPortType,
  WorkflowEditorWorkflowReference,
} from "./core-types";
import { normalizeWorkflowEditorWorkflowReference } from "./core-workflow-references";
import type { WorkflowEditorGraphIndex } from "./graph-index";

export type WorkflowEditorDuplicateNodeOptions = {
  offsetX?: number;
  offsetY?: number;
  createId?: (nodeId: string, existingIds: ReadonlySet<string>) => string;
};

export type WorkflowEditorCreateGroupOptions<TData = Record<string, unknown>> = {
  id?: string;
  label?: string;
  minimized?: boolean;
  data?: TData;
  createId?: (baseId: string, existingIds: ReadonlySet<string>) => string;
};

export function createWorkflowEditorGraphIndex<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
): WorkflowEditorGraphIndex<TNodeData, TEdgeData> {
  return createGraphEditorGraphIndex<TNodeData, TEdgeData, WorkflowEditorPortType>(document);
}

export function findWorkflowEditorNode<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(document: WorkflowEditorDocument<TNodeData, TEdgeData>, nodeId: string) {
  return createWorkflowEditorDocumentContext(document).nodeById.get(nodeId);
}

export function findWorkflowEditorEdge<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(document: WorkflowEditorDocument<TNodeData, TEdgeData>, edgeId: string) {
  return createWorkflowEditorDocumentContext(document).edgeById.get(edgeId);
}

export function findWorkflowEditorGroup<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(document: WorkflowEditorDocument<TNodeData, TEdgeData>, groupId: string) {
  return document.groups?.find((group) => group.id === groupId);
}

export function getWorkflowEditorNodeGroupId<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(document: WorkflowEditorDocument<TNodeData, TEdgeData>, nodeId: string) {
  return document.groups?.find((group) => group.nodeIds.includes(nodeId))?.id;
}

export function getWorkflowEditorGroupBounds<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(document: WorkflowEditorDocument<TNodeData, TEdgeData>, groupId: string) {
  const group = findWorkflowEditorGroup(document, groupId);

  if (!group) {
    return null;
  }

  const nodeIds = new Set(group.nodeIds);
  const nodes = document.nodes.filter((node) => nodeIds.has(node.id));

  if (nodes.length === 0) {
    return null;
  }

  const minX = Math.min(...nodes.map((node) => node.x));
  const minY = Math.min(...nodes.map((node) => node.y));
  const maxX = Math.max(...nodes.map((node) => node.x));
  const maxY = Math.max(...nodes.map((node) => node.y));

  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

export function createWorkflowEditorGroup<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
  TGroupData extends Record<string, unknown> = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  nodeIds: readonly string[],
  options: WorkflowEditorCreateGroupOptions<TGroupData> = {},
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  const requestedNodeIds = new Set(nodeIds);
  const groupedNodeIds = document.nodes
    .filter((node) => requestedNodeIds.has(node.id))
    .map((node) => node.id);

  if (groupedNodeIds.length < 2) {
    return document;
  }

  const groupedNodeIdSet = new Set(groupedNodeIds);
  const groups = (document.groups ?? [])
    .map((group) =>
      Object.assign({}, group, {
        nodeIds: group.nodeIds.filter((nodeId) => !groupedNodeIdSet.has(nodeId)),
      }),
    )
    .filter((group) => group.nodeIds.length >= 2);
  const existingIds = new Set(groups.map((group) => group.id));
  const defaultLabel = createWorkflowEditorDefaultGroupLabel(document);
  const baseId = safeWorkflowEditorId(options.id ?? options.label ?? defaultLabel);
  const id =
    options.id ?? options.createId?.(baseId, existingIds) ?? createUniqueId(existingIds, baseId);

  return normalizeWorkflowEditorDocument({
    ...document,
    groups: [
      ...groups,
      {
        id,
        label: options.label?.trim() || defaultLabel,
        nodeIds: groupedNodeIds,
        minimized: options.minimized === true ? true : undefined,
        data: options.data,
      },
    ],
  }).document;
}

export function updateWorkflowEditorGroup<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  groupId: string,
  patch: Partial<WorkflowEditorGroup>,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  return normalizeWorkflowEditorDocument(
    updateGraphEditorGroup<TNodeData, TEdgeData, WorkflowEditorPortType>(
      withWorkflowEditorPresentation(document),
      groupId,
      patch,
    ) as WorkflowEditorDocument<TNodeData, TEdgeData>,
  ).document;
}

export function ungroupWorkflowEditorGroup<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  groupId: string,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  return normalizeWorkflowEditorDocument(
    ungroupGraphEditorGroup<TNodeData, TEdgeData, WorkflowEditorPortType>(
      withWorkflowEditorPresentation(document),
      groupId,
    ) as WorkflowEditorDocument<TNodeData, TEdgeData>,
  ).document;
}

export function moveWorkflowEditorGroup<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  groupId: string,
  delta: { x: number; y: number },
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  return normalizeWorkflowEditorDocument(
    moveGraphEditorGroup<TNodeData, TEdgeData, WorkflowEditorPortType>(
      withWorkflowEditorPresentation(document),
      groupId,
      delta,
    ) as WorkflowEditorDocument<TNodeData, TEdgeData>,
  ).document;
}

export function addWorkflowEditorNode<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  node: WorkflowEditorNode<TNodeData>,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  return normalizeWorkflowEditorDocument(
    addGraphEditorNode<TNodeData, TEdgeData, WorkflowEditorPortType>(
      withWorkflowEditorPresentation(document),
      node,
    ) as WorkflowEditorDocument<TNodeData, TEdgeData>,
  ).document;
}

export function updateWorkflowEditorNode<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  nodeId: string,
  patch: Partial<WorkflowEditorNode<TNodeData>>,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  return normalizeWorkflowEditorDocument(
    updateGraphEditorNode<TNodeData, TEdgeData, WorkflowEditorPortType>(
      withWorkflowEditorPresentation(document),
      nodeId,
      patch,
    ) as WorkflowEditorDocument<TNodeData, TEdgeData>,
  ).document;
}

export function updateWorkflowEditorNodeWorkflowReference<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  nodeId: string,
  reference: WorkflowEditorWorkflowReference | null,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  return updateWorkflowEditorNode(document, nodeId, {
    workflowRef: normalizeWorkflowEditorWorkflowReference(reference),
  } as Partial<WorkflowEditorNode<TNodeData>>);
}

export function moveWorkflowEditorNode<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  nodeId: string,
  position: { x: number; y: number },
) {
  // Notes attached to the node move with it (#306); a tie moves only with its whole bundle.
  return normalizeWorkflowEditorDocument(
    followWorkflowEditorAttachmentsToNodes(
      document,
      moveGraphEditorNode<TNodeData, TEdgeData, WorkflowEditorPortType>(
        withWorkflowEditorPresentation(document),
        nodeId,
        position,
      ) as WorkflowEditorDocument<TNodeData, TEdgeData>,
    ),
  ).document;
}

export function removeWorkflowEditorNode<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  nodeId: string,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  return normalizeWorkflowEditorDocument({
    ...document,
    nodes: document.nodes.filter((node) => node.id !== nodeId),
    edges: document.edges.filter(
      (edge) => edge.sourceNodeId !== nodeId && edge.targetNodeId !== nodeId,
    ),
    groups: (document.groups ?? [])
      .map((group) =>
        Object.assign({}, group, {
          nodeIds: group.nodeIds.filter((currentNodeId) => currentNodeId !== nodeId),
        }),
      )
      .filter((group) => group.nodeIds.length >= 2),
  }).document;
}

export function addWorkflowEditorEdge<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  edge: WorkflowEditorEdge<TEdgeData>,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  return normalizeWorkflowEditorDocument(
    addGraphEditorEdge<TNodeData, TEdgeData, WorkflowEditorPortType>(
      withWorkflowEditorPresentation(document),
      edge,
    ) as WorkflowEditorDocument<TNodeData, TEdgeData>,
  ).document;
}

export function removeWorkflowEditorEdge<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  edgeId: string,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  return normalizeWorkflowEditorDocument(
    removeGraphEditorEdge<TNodeData, TEdgeData, WorkflowEditorPortType>(
      withWorkflowEditorPresentation(document),
      edgeId,
    ) as WorkflowEditorDocument<TNodeData, TEdgeData>,
  ).document;
}

export function duplicateWorkflowEditorNode<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  nodeId: string,
  options: WorkflowEditorDuplicateNodeOptions = {},
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  return normalizeWorkflowEditorDocument(
    duplicateGraphEditorNode<TNodeData, TEdgeData, WorkflowEditorPortType>(
      withWorkflowEditorPresentation(document),
      nodeId,
      options,
    ) as WorkflowEditorDocument<TNodeData, TEdgeData>,
  ).document;
}

function createWorkflowEditorDefaultGroupLabel<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(document: WorkflowEditorDocument<TNodeData, TEdgeData>) {
  const existingLabels = new Set((document.groups ?? []).map((group) => group.label));
  let index = 1;
  let label = `Group ${index}`;

  while (existingLabels.has(label)) {
    index += 1;
    label = `Group ${index}`;
  }

  return label;
}
