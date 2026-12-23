import {
  createUniqueWorkflowEditorSourceIdentifier,
  normalizeWorkflowEditorSourceIdentifier,
} from "./core-source-identifiers";
import type { WorkflowEditorEdge, WorkflowEditorNode } from "./core-types";
import { isRecord } from "./is-record";

export function getWorkflowEditorJsonPrimitiveSourceName<TData>(
  node: WorkflowEditorNode<TData>,
): string | undefined {
  if (!isWorkflowEditorJsonPrimitiveNode(node)) {
    return undefined;
  }

  const sourceName = isRecord(node.data) ? node.data.sourceName : undefined;
  return normalizeWorkflowEditorSourceIdentifier(
    sourceName,
    getWorkflowEditorJsonPrimitiveSourceNameBase(node),
  );
}

function isWorkflowEditorJsonPrimitiveNode<TData>(
  node: WorkflowEditorNode<TData>,
): node is WorkflowEditorNode<TData> & {
  kind: "json.string" | "json.number" | "json.boolean" | "json.null";
} {
  return (
    node.kind === "json.string" ||
    node.kind === "json.number" ||
    node.kind === "json.boolean" ||
    node.kind === "json.null"
  );
}

function getWorkflowEditorJsonPrimitiveSourceNameBase<TData>(node: WorkflowEditorNode<TData>) {
  switch (node.kind) {
    case "json.string":
      return "stringValue";
    case "json.number":
      return "numberValue";
    case "json.boolean":
      return "booleanValue";
    case "json.null":
      return "nullValue";
    default:
      return "jsonValue";
  }
}

export function syncWorkflowEditorJsonPrimitiveNodes<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(nodes: Array<WorkflowEditorNode<TNodeData>>, _edges: Array<WorkflowEditorEdge<TEdgeData>>) {
  const usedSourceNames = new Set<string>();

  return nodes.map((node) => {
    if (!isWorkflowEditorJsonPrimitiveNode(node)) {
      return node;
    }

    const data: Record<string, unknown> = isRecord(node.data) ? node.data : {};
    const sourceName = createUniqueWorkflowEditorSourceIdentifier(
      data.sourceName,
      getWorkflowEditorJsonPrimitiveSourceNameBase(node),
      usedSourceNames,
    );
    usedSourceNames.add(sourceName);

    return {
      ...node,
      data: {
        ...data,
        sourceName,
      } as TNodeData,
    };
  });
}
