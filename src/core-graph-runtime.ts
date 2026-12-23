import type { GraphEditorOperation } from "@moritzbrantner/graph-editor/operations";
import {
  applyGraphEditorOperation,
  createGraphEditorRuntime,
  type GraphEditorRuntimeOptions,
  type GraphEditorRuntimeState,
} from "@moritzbrantner/graph-editor/runtime";
import type { WorkflowEditorPortType } from "./core-types";

export type WorkflowGraphOperation<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
  TPortType = WorkflowEditorPortType,
> = GraphEditorOperation<TNodeData, TEdgeData, TPortType>;

export type WorkflowGraphRuntimeState<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
  TPortType = WorkflowEditorPortType,
> = GraphEditorRuntimeState<TNodeData, TEdgeData, TPortType>;

export function createWorkflowGraphRuntime<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
  TPortType = WorkflowEditorPortType,
>(
  options: GraphEditorRuntimeOptions<TNodeData, TEdgeData, TPortType>,
): WorkflowGraphRuntimeState<TNodeData, TEdgeData, TPortType> {
  return createGraphEditorRuntime(options);
}

export function applyWorkflowGraphOperation<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
  TPortType = WorkflowEditorPortType,
>(
  state: WorkflowGraphRuntimeState<TNodeData, TEdgeData, TPortType>,
  operation: WorkflowGraphOperation<TNodeData, TEdgeData, TPortType>,
  options: Parameters<typeof applyGraphEditorOperation>[2] = {},
): WorkflowGraphRuntimeState<TNodeData, TEdgeData, TPortType> {
  return applyGraphEditorOperation(state, operation, options);
}
