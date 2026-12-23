import {
  addWorkflowEditorArrayConstructorInputToNode,
  removeWorkflowEditorArrayConstructorInputFromNode,
} from "./core-array-constructor";
import { findWorkflowEditorNode, updateWorkflowEditorNode } from "./core-mutations";
import { normalizeWorkflowEditorDocument } from "./core-normalization";
import {
  addWorkflowEditorObjectConstructorInputToNode,
  isWorkflowEditorObjectConstructorNode,
  readWorkflowEditorObjectConstructorProperties,
  removeWorkflowEditorObjectConstructorInputFromNode,
  updateWorkflowEditorObjectConstructorExpressionEntriesInNode,
  updateWorkflowEditorObjectConstructorSchemaInNode,
} from "./core-object-constructor";
import {
  addWorkflowEditorObjectDecompositionOutputToNode,
  removeWorkflowEditorObjectDecompositionOutputFromNode,
} from "./core-object-decomposition";
import { parseWorkflowEditorObjectConstructorExpression } from "./core-object-expression";
import type {
  WorkflowEditorArrayConstructorInputOptions,
  WorkflowEditorDocument,
  WorkflowEditorNode,
  WorkflowEditorObjectConstructorInputOptions,
  WorkflowEditorObjectConstructorSchema,
  WorkflowEditorObjectDecompositionOutputOptions,
} from "./core-types";

export function addWorkflowEditorArrayConstructorInput<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  nodeId: string,
  options: WorkflowEditorArrayConstructorInputOptions = {},
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  const node = findWorkflowEditorNode(document, nodeId);

  if (!node) {
    return document;
  }

  const nextNode = addWorkflowEditorArrayConstructorInputToNode(node, options);

  return updateWorkflowEditorNode(document, nodeId, {
    inputs: nextNode.inputs,
    outputs: nextNode.outputs,
    data: nextNode.data,
  } as Partial<WorkflowEditorNode<TNodeData>>);
}

export function removeWorkflowEditorArrayConstructorInput<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  nodeId: string,
  portId: string,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  const node = findWorkflowEditorNode(document, nodeId);

  if (!node) {
    return document;
  }

  const nextNode = removeWorkflowEditorArrayConstructorInputFromNode(node, portId);

  return normalizeWorkflowEditorDocument({
    ...document,
    nodes: document.nodes.map((candidate) => (candidate.id === nodeId ? nextNode : candidate)),
    edges: document.edges.filter(
      (edge) => !(edge.targetNodeId === nodeId && edge.targetPortId === portId),
    ),
  }).document;
}

export function addWorkflowEditorObjectConstructorInput<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  nodeId: string,
  options: WorkflowEditorObjectConstructorInputOptions = {},
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  const node = findWorkflowEditorNode(document, nodeId);

  if (!node) {
    return document;
  }

  const nextNode = addWorkflowEditorObjectConstructorInputToNode(node, options);

  return updateWorkflowEditorNode(document, nodeId, {
    inputs: nextNode.inputs,
    outputs: nextNode.outputs,
    data: nextNode.data,
  } as Partial<WorkflowEditorNode<TNodeData>>);
}

export function updateWorkflowEditorObjectConstructorSchema<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  nodeId: string,
  schema: WorkflowEditorObjectConstructorSchema,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  const node = findWorkflowEditorNode(document, nodeId);

  if (!node || !isWorkflowEditorObjectConstructorNode(node)) {
    return document;
  }

  const nextNode = updateWorkflowEditorObjectConstructorSchemaInNode(node, schema);
  const nextInputIds = new Set((nextNode.inputs ?? []).map((input) => input.id));

  return normalizeWorkflowEditorDocument({
    ...document,
    nodes: document.nodes.map((candidate) => (candidate.id === nodeId ? nextNode : candidate)),
    edges: document.edges.filter(
      (edge) => edge.targetNodeId !== nodeId || nextInputIds.has(edge.targetPortId),
    ),
  }).document;
}

export function updateWorkflowEditorObjectConstructorExpression<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  nodeId: string,
  expression: string,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  const node = findWorkflowEditorNode(document, nodeId);

  if (!node || !isWorkflowEditorObjectConstructorNode(node)) {
    return document;
  }

  const entries = parseWorkflowEditorObjectConstructorExpression(expression);

  if (!entries) {
    return document;
  }

  const previousProperties = readWorkflowEditorObjectConstructorProperties(node.data);
  const nextNode = updateWorkflowEditorObjectConstructorExpressionEntriesInNode(node, entries);
  const nextProperties = readWorkflowEditorObjectConstructorProperties(nextNode.data);
  const nextInputIds = new Set((nextNode.inputs ?? []).map((input) => input.id));

  return normalizeWorkflowEditorDocument({
    ...document,
    nodes: document.nodes.map((candidate) => (candidate.id === nodeId ? nextNode : candidate)),
    edges: document.edges.filter((edge) => {
      if (edge.targetNodeId !== nodeId || !nextInputIds.has(edge.targetPortId)) {
        return edge.targetNodeId !== nodeId;
      }

      const previousProperty = previousProperties[edge.targetPortId];
      const nextProperty = nextProperties[edge.targetPortId];
      return previousProperty?.sourceExpression === nextProperty?.sourceExpression;
    }),
  }).document;
}

export function removeWorkflowEditorObjectConstructorInput<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  nodeId: string,
  portId: string,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  const node = findWorkflowEditorNode(document, nodeId);

  if (!node) {
    return document;
  }

  const nextNode = removeWorkflowEditorObjectConstructorInputFromNode(node, portId);

  return normalizeWorkflowEditorDocument({
    ...document,
    nodes: document.nodes.map((candidate) => (candidate.id === nodeId ? nextNode : candidate)),
    edges: document.edges.filter(
      (edge) => !(edge.targetNodeId === nodeId && edge.targetPortId === portId),
    ),
  }).document;
}

export function addWorkflowEditorObjectDecompositionOutput<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  nodeId: string,
  options: WorkflowEditorObjectDecompositionOutputOptions = {},
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  const node = findWorkflowEditorNode(document, nodeId);

  if (!node) {
    return document;
  }

  const nextNode = addWorkflowEditorObjectDecompositionOutputToNode(node, options);

  return updateWorkflowEditorNode(document, nodeId, {
    inputs: nextNode.inputs,
    outputs: nextNode.outputs,
    data: nextNode.data,
  } as Partial<WorkflowEditorNode<TNodeData>>);
}

export function removeWorkflowEditorObjectDecompositionOutput<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  nodeId: string,
  portId: string,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  const node = findWorkflowEditorNode(document, nodeId);

  if (!node) {
    return document;
  }

  const nextNode = removeWorkflowEditorObjectDecompositionOutputFromNode(node, portId);

  return normalizeWorkflowEditorDocument({
    ...document,
    nodes: document.nodes.map((candidate) => (candidate.id === nodeId ? nextNode : candidate)),
    edges: document.edges.filter(
      (edge) => !(edge.sourceNodeId === nodeId && edge.sourcePortId === portId),
    ),
  }).document;
}
