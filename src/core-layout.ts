import { layoutGraphEditorDocument } from "@moritzbrantner/graph-editor/layout";

import {
  normalizeWorkflowEditorDocument,
  workflowEditorValidationPolicies,
  type WorkflowEditorDocument,
  type WorkflowEditorNode,
  type WorkflowEditorPortType,
} from "./core";
import { getWorkflowEditorLayoutNodeSize } from "./core-node-metrics";
import { followWorkflowEditorWireTiesToNodes } from "./core-wire-ties";

export type WorkflowEditorLayoutDirection = "right" | "down";

export type WorkflowEditorLayoutOptions<
  TNodeData = Record<string, unknown>,
  _TEdgeData = Record<string, unknown>,
> = {
  nodeIds?: readonly string[];
  direction?: WorkflowEditorLayoutDirection;
  nodeWidth?: number | ((node: WorkflowEditorNode<TNodeData>) => number);
  nodeHeight?: number | ((node: WorkflowEditorNode<TNodeData>) => number);
  rankSeparation?: number;
  nodeSeparation?: number;
  edgeSeparation?: number;
  marginX?: number;
  marginY?: number;
};

export type WorkflowEditorLayoutResult<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
> = {
  document: WorkflowEditorDocument<TNodeData, TEdgeData>;
  changedNodeIds: string[];
  cycles: string[][];
};

export function layoutWorkflowEditorDocument<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  options: WorkflowEditorLayoutOptions<TNodeData, TEdgeData> = {},
): WorkflowEditorLayoutResult<TNodeData, TEdgeData> {
  const result = layoutGraphEditorDocument<TNodeData, TEdgeData, WorkflowEditorPortType>(document, {
    ...options,
    nodeWidth: (node) =>
      resolveWorkflowEditorLayoutDimension(
        options.nodeWidth,
        node as WorkflowEditorNode<TNodeData>,
        "width",
      ),
    nodeHeight: (node) =>
      resolveWorkflowEditorLayoutDimension(
        options.nodeHeight,
        node as WorkflowEditorNode<TNodeData>,
        "height",
      ),
  });

  return {
    ...result,
    document: normalizeWorkflowEditorDocument(
      // Wire ties keep their place relative to the bundle they gather (#168).
      followWorkflowEditorWireTiesToNodes(
        document,
        result.document as WorkflowEditorDocument<TNodeData, TEdgeData>,
        "average",
      ),
      { policy: workflowEditorValidationPolicies.draft },
    ).document,
  };
}

function resolveWorkflowEditorLayoutDimension<TNodeData = Record<string, unknown>>(
  value: number | ((node: WorkflowEditorNode<TNodeData>) => number) | undefined,
  node: WorkflowEditorNode<TNodeData>,
  dimension: "height" | "width",
) {
  return typeof value === "function"
    ? value(node)
    : (value ?? getWorkflowEditorLayoutNodeSize(node)[dimension]);
}
