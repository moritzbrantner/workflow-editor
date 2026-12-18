import { isWorkflowEditorIterationNode } from "./core-iteration";
import { getWorkflowEditorIterationBodyDocument } from "./core-iteration-body";
import { resolveWorkflowEditorLinkedTemplate } from "./core-linked-templates";
import type {
  WorkflowEditorDocument,
  WorkflowEditorNode,
  WorkflowEditorNodeComposition,
  WorkflowEditorNodeTemplate,
} from "./core-types";

/**
 * Nested navigation (#257). A node can lead to one nested level:
 *
 * - an iteration node's **body** (#94), embedded in the document and edited in place;
 * - a composed node's **composition** (#95, #141), embedded and shown read-only, because its
 *   boundaries define the node's ports (restore or detach the node to edit it);
 * - a **workflow reference** (#97), a separate library document shared by every node that
 *   references it.
 */
export type WorkflowEditorNestedTarget =
  | { kind: "iteration-body"; nodeId: string }
  | {
      kind: "composition";
      nodeId: string;
      /** Set for a linked instance of a shared template: the catalog owns its composition. */
      linked?: { templateId: string; revision: number };
    }
  | {
      kind: "workflow-reference";
      nodeId: string;
      documentId: string;
      /** The referenced document is not in the library (deleted, renamed id, not imported). */
      missing: boolean;
    };

/**
 * The nested level `node` opens, or `undefined` for an ordinary node. `documentIds` lists the
 * library's documents; without it a workflow reference is never reported missing.
 */
export function getWorkflowEditorNestedTarget<TNodeData>(
  node: WorkflowEditorNode<TNodeData>,
  options: { documentIds?: Iterable<string> } = {},
): WorkflowEditorNestedTarget | undefined {
  if (isWorkflowEditorIterationNode(node)) {
    return { kind: "iteration-body", nodeId: node.id };
  }
  const documentId = node.workflowRef?.documentId;
  if (documentId) {
    const ids = options.documentIds ? new Set(options.documentIds) : undefined;
    return {
      kind: "workflow-reference",
      nodeId: node.id,
      documentId,
      missing: ids ? !ids.has(documentId) : false,
    };
  }
  if (node.composition) {
    return {
      kind: "composition",
      nodeId: node.id,
      ...(node.templateRef ? { linked: { ...node.templateRef } } : {}),
    };
  }
  return undefined;
}

/** A view of a subgraph embedded in a document: an iteration body or a composition. */
export type WorkflowEditorEmbeddedView<TNodeData, TEdgeData> = {
  kind: "iteration-body" | "composition";
  /** The node whose subgraph is shown (the last node of the path). */
  node: WorkflowEditorNode<TNodeData>;
  /** Every node of the path, outermost first. */
  chain: Array<WorkflowEditorNode<TNodeData>>;
  /** The subgraph as a document, with the owning document's type declarations. */
  document: WorkflowEditorDocument<TNodeData, TEdgeData>;
  /**
   * Whether edits can be written back: only a chain of iteration bodies is edited in place.
   * A composition, or anything inside one, is read-only.
   */
  editable: boolean;
  /** The nearest linked shared template on the path, which owns the subgraph. */
  linked?: { templateId: string; revision: number };
};

/**
 * Resolves the subgraph a chain of node ids addresses inside `document` (`["outer", "inner"]` is
 * the subgraph of `inner`, which lives in the subgraph of `outer`). Each step may be an iteration
 * node or a composed node. A linked composed node shows its catalog revision's composition when
 * `nodeTemplates` resolves it, so the view matches what compiles. `undefined` when the path no
 * longer resolves.
 */
export function resolveWorkflowEditorEmbeddedView<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  path: readonly string[],
  options: { nodeTemplates?: readonly WorkflowEditorNodeTemplate<unknown>[] } = {},
): WorkflowEditorEmbeddedView<TNodeData, TEdgeData> | undefined {
  if (path.length === 0) return undefined;
  const chain: Array<WorkflowEditorNode<TNodeData>> = [];
  let nodes: ReadonlyArray<WorkflowEditorNode<TNodeData>> = document.nodes;
  let composition: WorkflowEditorNodeComposition<TNodeData> | undefined;
  let editable = true;
  let linked: WorkflowEditorEmbeddedView<TNodeData, TEdgeData>["linked"];
  for (const nodeId of path) {
    const node = nodes.find((candidate) => candidate.id === nodeId);
    if (!node || (!node.composition && !isWorkflowEditorIterationNode(node))) return undefined;
    chain.push(node);
    if (!isWorkflowEditorIterationNode(node)) editable = false;
    composition = node.composition;
    if (node.templateRef) {
      linked = { ...node.templateRef };
      const resolved =
        options.nodeTemplates &&
        resolveWorkflowEditorLinkedTemplate(node.templateRef, options.nodeTemplates);
      if (resolved?.template.composition) {
        composition = resolved.template.composition as WorkflowEditorNodeComposition<TNodeData>;
        linked = { templateId: node.templateRef.templateId, revision: resolved.revision };
      }
    }
    nodes = composition?.nodes ?? [];
  }
  const node = chain.at(-1)!;
  const kind = isWorkflowEditorIterationNode(node) ? "iteration-body" : "composition";
  const viewDocument =
    editable && !linked
      ? getWorkflowEditorIterationBodyDocument(document, path)
      : {
          nodes: composition?.nodes ?? [],
          edges: (composition?.edges ?? []) as WorkflowEditorDocument<
            TNodeData,
            TEdgeData
          >["edges"],
          ...(document.typeDeclarations !== undefined
            ? { typeDeclarations: document.typeDeclarations }
            : {}),
        };
  if (!viewDocument) return undefined;
  return {
    kind,
    node,
    chain,
    document: viewDocument,
    editable: editable && !linked,
    ...(linked ? { linked } : {}),
  };
}
