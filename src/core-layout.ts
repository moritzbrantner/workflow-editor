import { layoutGraphEditorDocument } from "@moritzbrantner/graph-editor/layout";

import { normalizeWorkflowEditorDocument } from "./core-normalization";
import type {
  WorkflowEditorDocument,
  WorkflowEditorNode,
  WorkflowEditorPortType,
} from "./core-types";
import { workflowEditorValidationPolicies } from "./core-validation";
import { getWorkflowEditorLayoutNodeSize } from "./core-node-metrics";
import { followWorkflowEditorAttachmentsToNodes } from "./core-annotations";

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
      // Wire ties (#168) and attached notes (#306) keep their place relative to their nodes.
      followWorkflowEditorAttachmentsToNodes(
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
