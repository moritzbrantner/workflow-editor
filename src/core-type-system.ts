import {
  isWorkflowEditorMultiSourceInput,
  workflowEditorPortElementType,
} from "./core-cardinality";
import { createWorkflowEditorDocumentContext } from "./core-context";
import { resolveWorkflowEditorDocumentTypes } from "./core-node-behaviors";
import { findWorkflowEditorPortPayloadMismatch } from "./core-payload";
import { createWorkflowEditorTypeResolver } from "./core-type-resolver";
import type {
  WorkflowEditorDocument,
  WorkflowEditorPortType,
  WorkflowEditorTypeDefinition,
  WorkflowEditorTypeDiagnostic,
  WorkflowEditorTypeValidationOptions,
} from "./core-types";

export function analyzeWorkflowEditorPortTypes<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  options: WorkflowEditorTypeValidationOptions = {},
): WorkflowEditorTypeDiagnostic[] {
  document = resolveWorkflowEditorDocumentTypes(document, options);
  const diagnostics: WorkflowEditorTypeDiagnostic[] = [];
  const context = createWorkflowEditorDocumentContext(document);
  const typeResolver = createWorkflowEditorTypeResolver(
    options.typeDefinitions,
    options.typeDeclarations ?? document.typeDeclarations,
  );

  typeResolver.prepareChecks([
    { source: { kind: "any" } },
    ...document.edges.flatMap((edge) => {
      const source = context.getOutputPort(edge.sourceNodeId, edge.sourcePortId);
      const target = context.getInputPort(edge.targetNodeId, edge.targetPortId);
      const targetNode = context.nodeById.get(edge.targetNodeId);
      if (!source || !target || !targetNode) {
        return [];
      }
      return [
        {
          source: source.type,
          target: isWorkflowEditorMultiSourceInput(target, targetNode)
            ? workflowEditorPortElementType(target.type)
            : target.type,
        },
      ];
    }),
  ]);

  const declarationErrors = typeResolver.findResolutionErrors({ kind: "any" });
  if (declarationErrors.length) {
    return declarationErrors.map((message) => ({
      type: "missing-type-definition",
      sourceNodeId: "",
      sourcePortId: "",
      targetNodeId: "",
      targetPortId: "",
      message,
    }));
  }

  for (const edge of document.edges) {
    const sourceNode = context.nodeById.get(edge.sourceNodeId);
    const targetNode = context.nodeById.get(edge.targetNodeId);
    const sourcePort = context.getOutputPort(edge.sourceNodeId, edge.sourcePortId);
    const targetPort = context.getInputPort(edge.targetNodeId, edge.targetPortId);

    if (!sourceNode || !targetNode || !sourcePort || !targetPort) {
      continue;
    }

    const resolutionErrors = [
      ...typeResolver.findResolutionErrors(sourcePort.type),
      ...typeResolver.findResolutionErrors(targetPort.type),
    ];
    const uniqueResolutionErrors = [...new Set(resolutionErrors)];

    for (const error of uniqueResolutionErrors) {
      diagnostics.push({
        type: "missing-type-definition",
        edgeId: edge.id,
        sourceNodeId: edge.sourceNodeId,
        sourcePortId: edge.sourcePortId,
        targetNodeId: edge.targetNodeId,
        targetPortId: edge.targetPortId,
        message: error,
      });
    }

    // A multi-source input `T[]` receives each source as one element `T`.
    const targetType = isWorkflowEditorMultiSourceInput(targetPort, targetNode)
      ? workflowEditorPortElementType(targetPort.type)
      : targetPort.type;
    if (
      uniqueResolutionErrors.length === 0 &&
      !typeResolver.isAssignable(sourcePort.type, targetType)
    ) {
      diagnostics.push({
        type: "incompatible-port-type",
        edgeId: edge.id,
        sourceNodeId: edge.sourceNodeId,
        sourcePortId: edge.sourcePortId,
        targetNodeId: edge.targetNodeId,
        targetPortId: edge.targetPortId,
        message: `Output port ${edge.sourceNodeId}.${edge.sourcePortId} is not assignable to input port ${edge.targetNodeId}.${edge.targetPortId}: ${typeResolver.compatibilityErrors(sourcePort.type, targetType).join(" ")}`,
      });
      continue;
    }

    const payloadMismatch = findWorkflowEditorPortPayloadMismatch(sourcePort, targetPort);
    if (payloadMismatch) {
      diagnostics.push({
        type:
          payloadMismatch.reason === "payload-mode-mismatch"
            ? "incompatible-payload-mode"
            : "incompatible-media-type",
        edgeId: edge.id,
        sourceNodeId: edge.sourceNodeId,
        sourcePortId: edge.sourcePortId,
        targetNodeId: edge.targetNodeId,
        targetPortId: edge.targetPortId,
        message: `Connection ${edge.sourceNodeId}.${edge.sourcePortId} → ${edge.targetNodeId}.${edge.targetPortId}: ${payloadMismatch.message}`,
      });
    }
  }

  for (const node of document.nodes) {
    for (const direction of ["inputs", "outputs"] as const) {
      for (const port of node[direction] ?? []) {
        const connected = document.edges.some((edge) =>
          direction === "inputs"
            ? edge.targetNodeId === node.id && edge.targetPortId === port.id
            : edge.sourceNodeId === node.id && edge.sourcePortId === port.id,
        );
        if (connected) {
          continue;
        }
        for (const message of typeResolver.findResolutionErrors(port.type)) {
          diagnostics.push({
            type: "missing-type-definition",
            sourceNodeId: node.id,
            sourcePortId: port.id,
            targetNodeId: node.id,
            targetPortId: port.id,
            message,
          });
        }
      }
    }
  }
  return diagnostics;
}

export function isWorkflowEditorPortTypeAssignable(
  source: WorkflowEditorPortType,
  target: WorkflowEditorPortType,
  typeDefinitions: readonly WorkflowEditorTypeDefinition[] = [],
): boolean {
  return createWorkflowEditorTypeResolver(typeDefinitions).isAssignable(source, target);
}
