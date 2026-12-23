import {
  validateGraphEditorConnection,
  type GraphEditorConnectionValidity,
} from "@moritzbrantner/graph-editor/core";
import {
  isWorkflowEditorArrayConstructorAddInput,
  isWorkflowEditorArrayConstructorNode,
} from "./core-array-constructor";
import {
  countWorkflowEditorPortConnections,
  describeWorkflowEditorCardinalityLimit,
  isWorkflowEditorMultiSourceInput,
  resolveWorkflowEditorPortMax,
  workflowEditorPortElementType,
} from "./core-cardinality";
import { createWorkflowEditorDocumentContext } from "./core-context";
import { createUniqueId } from "./core-ids";
import { addWorkflowEditorEdge } from "./core-mutations";
import {
  expandWorkflowEditorConnectionWithBehaviors,
  resolveWorkflowEditorDocumentTypes,
} from "./core-node-behaviors";
import {
  isWorkflowEditorObjectConstructorAddInput,
  isWorkflowEditorObjectConstructorNode,
} from "./core-object-constructor";
import { findWorkflowEditorPortPayloadMismatch } from "./core-payload";
import { createWorkflowEditorTypeResolver } from "./core-type-resolver";
import type {
  WorkflowEditorConnectionInput,
  WorkflowEditorConnectionValidationOptions,
  WorkflowEditorConnectionValidity,
  WorkflowEditorDocument,
  WorkflowEditorEdge,
  WorkflowEditorPort,
  WorkflowEditorPortType,
  WorkflowEditorTypeValidationOptions,
} from "./core-types";

export function validateWorkflowEditorConnection<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  connection: WorkflowEditorConnectionInput,
  options: WorkflowEditorConnectionValidationOptions = {},
): WorkflowEditorConnectionValidity {
  const { replacingEdgeId, ...typeOptions } = options;
  if (replacingEdgeId !== undefined) {
    document = { ...document, edges: document.edges.filter((edge) => edge.id !== replacingEdgeId) };
  }
  document = resolveWorkflowEditorDocumentTypes(document, typeOptions);
  const context = createWorkflowEditorDocumentContext(document);
  const sourceNode = context.nodeById.get(connection.sourceNodeId);
  const targetNode = context.nodeById.get(connection.targetNodeId);
  const sourcePort = sourceNode
    ? context.getOutputPort(connection.sourceNodeId, connection.sourcePortId)
    : undefined;
  const targetPort = targetNode
    ? context.getInputPort(connection.targetNodeId, connection.targetPortId)
    : undefined;
  const typeResolver = createWorkflowEditorTypeResolver(
    typeOptions.typeDefinitions,
    typeOptions.typeDeclarations ?? document.typeDeclarations,
  );
  const expandsToNewTargetPort =
    !!targetNode &&
    !!targetPort &&
    ((isWorkflowEditorArrayConstructorNode(targetNode) &&
      (isWorkflowEditorArrayConstructorAddInput(targetPort) ||
        !!context.getIncomingEdgeToPort(targetNode.id, targetPort.id))) ||
      (isWorkflowEditorObjectConstructorNode(targetNode) &&
        (isWorkflowEditorObjectConstructorAddInput(targetPort) ||
          !!context.getIncomingEdgeToPort(targetNode.id, targetPort.id))));
  const multiSourceTarget =
    !!targetNode && !!targetPort && isWorkflowEditorMultiSourceInput(targetPort, targetNode);

  const validity = validateGraphEditorConnection<TNodeData, TEdgeData, WorkflowEditorPortType>(
    document,
    connection,
    {
      allowCycles: false,
      // Cardinality is checked below with workflow-specific limits and messages.
      allowOccupiedInputs: true,
      arePortsCompatible(sourcePort, targetPort) {
        const sourceType = sourcePort.type as WorkflowEditorPortType;
        const declaredTargetType = targetPort.type as WorkflowEditorPortType;
        // A multi-source input `T[]` receives each source as one element `T`.
        const targetType = expandsToNewTargetPort
          ? ({ kind: "any" } as const)
          : multiSourceTarget
            ? workflowEditorPortElementType(declaredTargetType)
            : declaredTargetType;
        if (!typeResolver.isAssignable(sourceType, targetType)) {
          return {
            valid: false,
            reason: "type-mismatch",
            message: typeResolver.compatibilityErrors(sourceType, targetType).join(" "),
          };
        }
        // An expanding constructor receives the edge on a newly created input, which assembles a
        // complete JSON value and therefore has the default (buffered) delivery contract.
        const payloadMismatch = findWorkflowEditorPortPayloadMismatch(
          sourcePort as WorkflowEditorPort,
          expandsToNewTargetPort ? {} : (targetPort as WorkflowEditorPort),
        );
        // graph-editor passes the workflow-specific reason through to the validity result.
        return payloadMismatch
          ? ({ valid: false, ...payloadMismatch } as unknown as GraphEditorConnectionValidity)
          : true;
      },
    },
  );

  if (!validity.valid || !sourceNode || !targetNode || !sourcePort || !targetPort) {
    return validity as WorkflowEditorConnectionValidity;
  }

  const targetMax = resolveWorkflowEditorPortMax(targetPort, "input", targetNode);
  if (
    !expandsToNewTargetPort &&
    targetMax !== undefined &&
    countWorkflowEditorPortConnections(document.edges, targetNode.id, targetPort.id, "input") + 1 >
      targetMax
  ) {
    return {
      valid: false,
      reason: "target-cardinality",
      message: describeWorkflowEditorCardinalityLimit(
        targetPort,
        targetNode.id,
        "input",
        targetMax,
      ),
    };
  }
  const sourceMax = resolveWorkflowEditorPortMax(sourcePort, "output", sourceNode);
  if (
    sourceMax !== undefined &&
    countWorkflowEditorPortConnections(document.edges, sourceNode.id, sourcePort.id, "output") + 1 >
      sourceMax
  ) {
    return {
      valid: false,
      reason: "source-cardinality",
      message: describeWorkflowEditorCardinalityLimit(
        sourcePort,
        sourceNode.id,
        "output",
        sourceMax,
      ),
    };
  }

  return { valid: true };
}

export function connectWorkflowEditorNodes<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  connection: WorkflowEditorConnectionInput,
  options: WorkflowEditorTypeValidationOptions = {},
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  const validity = validateWorkflowEditorConnection(document, connection, options);

  if (!validity.valid) {
    return document;
  }

  const expandedConnection = expandWorkflowEditorConnectionWithBehaviors(
    resolveWorkflowEditorDocumentTypes(document, options),
    connection,
  );
  const edgeId = createWorkflowEditorEdgeId(
    expandedConnection.document,
    expandedConnection.connection,
  );

  return resolveWorkflowEditorDocumentTypes(
    addWorkflowEditorEdge(expandedConnection.document, {
      id: edgeId,
      ...expandedConnection.connection,
    } as WorkflowEditorEdge<TEdgeData>),
    options,
  );
}

function createWorkflowEditorEdgeId<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  connection: WorkflowEditorConnectionInput,
) {
  return createUniqueId(
    new Set(document.edges.map((edge) => edge.id)),
    `${connection.sourceNodeId}:${connection.sourcePortId}->${connection.targetNodeId}:${connection.targetPortId}`,
  );
}
