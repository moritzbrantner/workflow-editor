import type {
  WorkflowEditorDocument,
  WorkflowEditorNode,
  WorkflowEditorWorkflowReference,
} from "./core-types";

/** Keeps the document id and a valid finite `maxDepth`; returns `undefined` without a target. */
export function normalizeWorkflowEditorWorkflowReference(
  reference: WorkflowEditorWorkflowReference | null | undefined,
): WorkflowEditorWorkflowReference | undefined {
  if (!reference?.documentId) {
    return undefined;
  }

  return isWorkflowEditorReferenceDepth(reference.maxDepth)
    ? { documentId: reference.documentId, maxDepth: reference.maxDepth }
    : { documentId: reference.documentId };
}

/** Whether `value` is a valid reference depth bound: a positive safe integer. */
export function isWorkflowEditorReferenceDepth(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function getWorkflowEditorReferencedDocumentIds<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(document: WorkflowEditorDocument<TNodeData, TEdgeData>) {
  const documentIds = new Set<string>();

  for (const node of document.nodes) {
    if (hasWorkflowEditorWorkflowReference(node)) {
      documentIds.add(node.workflowRef.documentId);
    }
  }

  return [...documentIds];
}

export function hasWorkflowEditorWorkflowReference<TData = Record<string, unknown>>(
  node: WorkflowEditorNode<TData>,
): node is WorkflowEditorNode<TData> & { workflowRef: WorkflowEditorWorkflowReference } {
  return typeof node.workflowRef?.documentId === "string" && node.workflowRef.documentId !== "";
}
