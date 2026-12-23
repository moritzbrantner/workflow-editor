import {
  expandWorkflowEditorArrayConstructorConnection,
  isWorkflowEditorArrayConstructorNode,
  syncWorkflowEditorArrayConstructorNode,
  syncWorkflowEditorArrayConstructorNodes,
} from "./core-array-constructor";
import {
  createWorkflowEditorDocumentContext,
  type WorkflowEditorDocumentContext,
} from "./core-context";
import {
  syncWorkflowEditorIterationResultPort,
  workflowEditorIterationNodeKind,
} from "./core-iteration";
import { syncWorkflowEditorJsonPrimitiveNodes } from "./core-json-primitive";
import {
  createWorkflowEditorObjectConstructorSchemaFromInputs,
  expandWorkflowEditorObjectConstructorConnection,
  getWorkflowEditorObjectConstructorSchema,
  isWorkflowEditorObjectConstructorNode,
  readWorkflowEditorObjectConstructorProperties,
  syncWorkflowEditorObjectConstructorNode,
  syncWorkflowEditorObjectConstructorNodes,
} from "./core-object-constructor";
import {
  expandWorkflowEditorObjectDecompositionConnection,
  isWorkflowEditorObjectDecompositionNode,
  isWorkflowEditorObjectDecompositionObjectInput,
  syncWorkflowEditorObjectDecompositionNode,
  syncWorkflowEditorObjectDecompositionNodes,
} from "./core-object-decomposition";
import { propagateWorkflowEditorTypes } from "./core-type-propagation";
import { createWorkflowEditorTypeResolver } from "./core-type-resolver";
import type {
  WorkflowEditorConnectionInput,
  WorkflowEditorDocument,
  WorkflowEditorEdge,
  WorkflowEditorNode,
  WorkflowEditorPortType,
  WorkflowEditorTypeDefinition,
  WorkflowEditorTypeValidationOptions,
} from "./core-types";
import { isRecord } from "./is-record";

/** @internal Shared type projection for connection adapters; graph membership is unchanged. */
export function resolveWorkflowEditorDocumentTypes<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  options: WorkflowEditorTypeValidationOptions = {},
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  createWorkflowEditorTypeResolver(
    options.typeDefinitions,
    options.typeDeclarations ?? document.typeDeclarations,
  ).prepareChecks(
    document.nodes.flatMap((node) =>
      [...(node.inputs ?? []), ...(node.outputs ?? [])].map((port) => ({ source: port.type })),
    ),
  );
  return propagateWorkflowEditorTypes(document, (node) =>
    synchronizeWorkflowEditorConstructorTypes(
      node,
      options.typeDeclarations ?? document.typeDeclarations,
      options.typeDefinitions,
    ),
  );
}

export function synchronizeWorkflowEditorConstructorTypes<TNodeData>(
  node: WorkflowEditorNode<TNodeData>,
  declarations?: string,
  definitions?: readonly WorkflowEditorTypeDefinition[],
): WorkflowEditorNode<TNodeData> {
  if (isWorkflowEditorArrayConstructorNode(node)) {
    return syncWorkflowEditorArrayConstructorNode(node);
  }
  if (isWorkflowEditorObjectConstructorNode(node)) {
    const properties = readWorkflowEditorObjectConstructorProperties(node.data);
    return syncWorkflowEditorObjectConstructorNode({
      ...node,
      data: {
        ...(isRecord(node.data) ? node.data : {}),
        schema: createWorkflowEditorObjectConstructorSchemaFromInputs(
          node.inputs ?? [],
          properties,
          getWorkflowEditorObjectConstructorSchema(node),
          properties,
        ),
      } as TNodeData,
    });
  }
  if (isWorkflowEditorObjectDecompositionNode(node)) {
    const input = node.inputs?.find(isWorkflowEditorObjectDecompositionObjectInput);
    const resolved =
      input &&
      createWorkflowEditorTypeResolver(definitions, declarations).findResolutionErrors(input.type)
        .length === 0;
    return syncWorkflowEditorObjectDecompositionNode(
      resolved
        ? {
            ...node,
            outputs: node.outputs?.map((port) => ({
              ...port,
              type: (port.metadata?.workflowTypeInferenceBase ??
                port.type) as WorkflowEditorPortType,
            })),
          }
        : node,
      declarations,
      definitions,
    );
  }
  return node;
}

type WorkflowEditorNodeBehavior = {
  kind: string;
  syncNodes?<TNodeData = Record<string, unknown>, TEdgeData = Record<string, unknown>>(
    nodes: Array<WorkflowEditorNode<TNodeData>>,
    edges: Array<WorkflowEditorEdge<TEdgeData>>,
  ): Array<WorkflowEditorNode<TNodeData>>;
  expandConnection?<TNodeData = Record<string, unknown>, TEdgeData = Record<string, unknown>>(
    document: WorkflowEditorDocument<TNodeData, TEdgeData>,
    connection: WorkflowEditorConnectionInput,
    context: WorkflowEditorDocumentContext<TNodeData, TEdgeData>,
  ): {
    document: WorkflowEditorDocument<TNodeData, TEdgeData>;
    connection: WorkflowEditorConnectionInput;
  };
};

const workflowEditorNodeBehaviors = [
  {
    kind: "json.primitive",
    syncNodes: syncWorkflowEditorJsonPrimitiveNodes,
  },
  {
    kind: "json.array",
    syncNodes: syncWorkflowEditorArrayConstructorNodes,
    expandConnection: expandWorkflowEditorArrayConstructorConnection,
  },
  {
    kind: "json.object",
    syncNodes: syncWorkflowEditorObjectConstructorNodes,
    expandConnection: expandWorkflowEditorObjectConstructorConnection,
  },
  {
    kind: "json.object.decompose",
    syncNodes: syncWorkflowEditorObjectDecompositionNodes,
    expandConnection: expandWorkflowEditorObjectDecompositionConnection,
  },
  {
    kind: workflowEditorIterationNodeKind,
    syncNodes: (nodes) => nodes.map(syncWorkflowEditorIterationResultPort),
  },
] satisfies WorkflowEditorNodeBehavior[];

export function syncWorkflowEditorNodeBehaviors<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(nodes: Array<WorkflowEditorNode<TNodeData>>, edges: Array<WorkflowEditorEdge<TEdgeData>>) {
  return workflowEditorNodeBehaviors.reduce(
    (nextNodes, behavior) => behavior.syncNodes?.(nextNodes, edges) ?? nextNodes,
    nodes,
  );
}

export function expandWorkflowEditorConnectionWithBehaviors<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  connection: WorkflowEditorConnectionInput,
) {
  return workflowEditorNodeBehaviors.reduce(
    (state, behavior) =>
      behavior.expandConnection?.(
        state.document,
        state.connection,
        createWorkflowEditorDocumentContext(state.document),
      ) ?? state,
    { document, connection },
  );
}
