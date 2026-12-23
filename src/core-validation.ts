import {
  detectGraphEditorCycles,
  validateGraphEditorDocument,
  type GraphEditorDocument,
} from "@moritzbrantner/graph-editor/core";
import {
  findWorkflowEditorExcessConnections,
  isWorkflowEditorMultiSourceInput,
} from "./core-cardinality";
import { isWorkflowEditorPortPayloadLike } from "./core-payload";
import { isWorkflowEditorPortTypeLike } from "./core-port-type-shape";
import { createWorkflowEditorTypeResolver } from "./core-type-resolver";
import type {
  WorkflowEditorDiagnosticSeverity,
  WorkflowEditorDocument,
  WorkflowEditorDocumentDiagnostic,
  WorkflowEditorDocumentValidationOptions,
  WorkflowEditorEdge,
  WorkflowEditorNode,
  WorkflowEditorPortType,
  WorkflowEditorValidationPolicy,
} from "./core-types";
import { isRecord } from "./is-record";

export class WorkflowEditorDocumentValidationError extends Error {
  override name = "WorkflowEditorDocumentValidationError" as const;
  diagnostics: WorkflowEditorDocumentDiagnostic[];

  constructor(diagnostics: WorkflowEditorDocumentDiagnostic[]) {
    super(formatWorkflowEditorDocumentValidationMessage(diagnostics));
    this.diagnostics = diagnostics;
  }
}

type WorkflowEditorUnratedDocumentDiagnostic = Omit<WorkflowEditorDocumentDiagnostic, "severity">;

const strictWorkflowEditorValidationPolicy: WorkflowEditorValidationPolicy = Object.freeze({
  allowCycles: false,
  allowDanglingEdges: false,
  allowSelfEdges: false,
  allowExcessConnections: false,
  unknownPortBehavior: "error",
});

/** Named validation policy presets. `strict` is the default everywhere. */
export const workflowEditorValidationPolicies: Readonly<{
  strict: WorkflowEditorValidationPolicy;
  draft: WorkflowEditorValidationPolicy;
  import: WorkflowEditorValidationPolicy;
  execution: WorkflowEditorValidationPolicy;
}> = Object.freeze({
  strict: strictWorkflowEditorValidationPolicy,
  draft: Object.freeze({
    allowCycles: true,
    allowDanglingEdges: true,
    allowSelfEdges: true,
    allowExcessConnections: true,
    unknownPortBehavior: "warning",
  }),
  import: Object.freeze({
    allowCycles: false,
    allowDanglingEdges: true,
    allowSelfEdges: true,
    allowExcessConnections: true,
    unknownPortBehavior: "warning",
  }),
  execution: Object.freeze({ ...strictWorkflowEditorValidationPolicy }),
});

function rateWorkflowEditorDiagnostic(
  diagnostic: WorkflowEditorUnratedDocumentDiagnostic,
  policy: WorkflowEditorValidationPolicy,
): WorkflowEditorDocumentDiagnostic | null {
  const severity = (allowed: boolean): WorkflowEditorDiagnosticSeverity =>
    allowed ? "warning" : "error";
  switch (diagnostic.code) {
    case "missing-edge-node":
      return { ...diagnostic, severity: severity(policy.allowDanglingEdges) };
    case "self-edge":
      return { ...diagnostic, severity: severity(policy.allowSelfEdges) };
    case "cycle":
      return { ...diagnostic, severity: severity(policy.allowCycles) };
    case "port-cardinality-max":
      return { ...diagnostic, severity: severity(policy.allowExcessConnections) };
    case "missing-wire-tie-edge":
      // A tie member whose Connection is gone is stale presentation: normalization drops it.
      return { ...diagnostic, severity: "warning" };
    case "invalid-annotation":
    case "duplicate-annotation-id":
    case "missing-annotation-target":
      // Notes are presentation metadata (#306): normalization drops a malformed or repeated note
      // and a missing target's attachment, so a note never fails validation or compilation.
      return { ...diagnostic, severity: "warning" };
    case "missing-edge-port":
      return policy.unknownPortBehavior === "ignore"
        ? null
        : { ...diagnostic, severity: policy.unknownPortBehavior };
    default:
      return { ...diagnostic, severity: "error" };
  }
}

function workflowEditorCardinalityDiagnostics(
  value: unknown,
): WorkflowEditorUnratedDocumentDiagnostic[] {
  if (!isRecord(value) || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) {
    return [];
  }
  const nodes = value.nodes.filter(
    (node): node is WorkflowEditorNode => isRecord(node) && typeof node.id === "string",
  );
  const edges = value.edges.filter(
    (edge): edge is WorkflowEditorEdge =>
      isRecord(edge) &&
      typeof edge.id === "string" &&
      typeof edge.sourceNodeId === "string" &&
      typeof edge.targetNodeId === "string",
  );
  const diagnostics: WorkflowEditorUnratedDocumentDiagnostic[] = [];
  let resolver: ReturnType<typeof createWorkflowEditorTypeResolver> | undefined;
  const isArrayType = (type: WorkflowEditorPortType): boolean => {
    switch (type?.kind) {
      case "array":
      case "ref":
        // Host type definitions are not visible here; references are checked on connection.
        return true;
      case "union":
      case "intersection":
        return type.types.length > 0 && type.types.every(isArrayType);
      case "typescript":
        resolver ??= createWorkflowEditorTypeResolver(
          undefined,
          typeof value.typeDeclarations === "string" ? value.typeDeclarations : undefined,
        );
        return (
          !resolver.isAssignable({ kind: "unknown" }, type) &&
          resolver.isAssignable(type, { kind: "typescript", source: "readonly unknown[]" }) &&
          !resolver.isAssignable(type, { kind: "never" })
        );
      default:
        return false;
    }
  };
  nodes.forEach((node, nodeIndex) => {
    (Array.isArray(node.inputs) ? node.inputs : []).forEach((port, portIndex) => {
      if (
        isRecord(port) &&
        isWorkflowEditorMultiSourceInput(port, node) &&
        !isArrayType(port.type)
      ) {
        diagnostics.push({
          code: "invalid-port-cardinality",
          message: `Input ${port.label ?? port.id} (${node.id}.${port.id}) accepts several connections, so its type must be an array T[].`,
          path: `$.nodes[${nodeIndex}].inputs[${portIndex}].cardinality`,
          nodeId: node.id,
        });
      }
    });
  });
  for (const excess of findWorkflowEditorExcessConnections({ nodes, edges })) {
    const edge = edges[excess.edgeIndex]!;
    diagnostics.push({
      code: "port-cardinality-max",
      message: excess.message,
      path: `$.edges[${value.edges.indexOf(edge)}]`,
      nodeId: excess.nodeId,
      edgeId: excess.edgeId,
      sourceNodeId: edge.sourceNodeId,
      targetNodeId: edge.targetNodeId,
    });
  }
  return diagnostics;
}

/** Returns every diagnostic with its policy severity; never throws. */
export function validateWorkflowEditorDocument(
  value: unknown,
  options: WorkflowEditorDocumentValidationOptions = {},
): WorkflowEditorDocumentDiagnostic[] {
  const policy = options.policy ?? strictWorkflowEditorValidationPolicy;
  // Workflow ports without a label stay valid (they display their id), as before graph-editor
  // required port labels.
  const graphDiagnostics = validateGraphEditorDocument(withDefaultPortLabels(value), {
    allowCycles: true,
  }) as WorkflowEditorUnratedDocumentDiagnostic[];
  const cycleDiagnostics: WorkflowEditorUnratedDocumentDiagnostic[] = [];
  if (isRecord(value) && Array.isArray(value.nodes) && Array.isArray(value.edges)) {
    const nodeIds = new Set(
      value.nodes.flatMap((node) =>
        isRecord(node) && typeof node.id === "string" ? [node.id] : [],
      ),
    );
    // Self and dangling edges have their own rules; they never count as cycles.
    const edges = value.edges.filter(
      (edge) =>
        isRecord(edge) &&
        typeof edge.sourceNodeId === "string" &&
        typeof edge.targetNodeId === "string" &&
        edge.sourceNodeId !== edge.targetNodeId &&
        nodeIds.has(edge.sourceNodeId) &&
        nodeIds.has(edge.targetNodeId),
    );
    for (const cycle of detectGraphEditorCycles({
      nodes: value.nodes,
      edges,
    } as unknown as GraphEditorDocument)) {
      cycleDiagnostics.push({
        code: "cycle",
        message: `Workflow graph contains a cycle: ${cycle.join(" -> ")}`,
        path: "$.edges",
        nodeId: cycle[0],
      });
    }
  }
  return [
    ...graphDiagnostics,
    ...cycleDiagnostics,
    ...workflowEditorTypeShapeDiagnostics(value),
    ...workflowEditorCardinalityDiagnostics(value),
  ]
    .map((diagnostic) => rateWorkflowEditorDiagnostic(diagnostic, policy))
    .filter((diagnostic): diagnostic is WorkflowEditorDocumentDiagnostic => diagnostic !== null);
}

/** Throws a `WorkflowEditorDocumentValidationError` when any error-severity diagnostic exists. */
export function assertWorkflowEditorDocument<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  value: unknown,
  options: WorkflowEditorDocumentValidationOptions = {},
): asserts value is WorkflowEditorDocument<TNodeData, TEdgeData> {
  const errors = validateWorkflowEditorDocument(value, options).filter(
    (diagnostic) => diagnostic.severity === "error",
  );

  if (errors.length > 0) {
    throw new WorkflowEditorDocumentValidationError(errors);
  }
}

export function workflowEditorTypeShapeDiagnostics(
  value: unknown,
): WorkflowEditorUnratedDocumentDiagnostic[] {
  if (!isRecord(value)) {
    return [];
  }
  const diagnostics: WorkflowEditorUnratedDocumentDiagnostic[] = [];
  if (value.typeDeclarations !== undefined && typeof value.typeDeclarations !== "string") {
    diagnostics.push({
      code: "invalid-type-declarations",
      path: "typeDeclarations",
      message: "Workflow TypeScript declarations must be a string.",
    });
  }
  if (!Array.isArray(value.nodes)) {
    return diagnostics;
  }
  for (const node of value.nodes) {
    if (!isRecord(node)) {
      continue;
    }
    for (const direction of ["inputs", "outputs"] as const) {
      const ports = node[direction];
      if (!Array.isArray(ports)) {
        continue;
      }
      for (const port of ports) {
        if (isRecord(port) && !isWorkflowEditorPortTypeLike(port.type)) {
          diagnostics.push({
            code: "invalid-port-type",
            path: `nodes.${String(node.id)}.${direction}.${String(port.id)}.type`,
            message: `Unsupported workflow port type at ${String(node.id)}.${String(port.id)}. Use a supported legacy record or { kind: "typescript", source: "..." }.`,
          });
        }
        if (
          isRecord(port) &&
          port.payload !== undefined &&
          !isWorkflowEditorPortPayloadLike(port.payload)
        ) {
          diagnostics.push({
            code: "invalid-port-payload",
            path: `nodes.${String(node.id)}.${direction}.${String(port.id)}.payload`,
            message: `Invalid workflow port payload at ${String(node.id)}.${String(port.id)}. Use { mode: "buffered" | "streamed", mediaType?: string }.`,
          });
        }
      }
    }
    if (node.composition) {
      diagnostics.push(...workflowEditorTypeShapeDiagnostics(node.composition));
    }
  }
  return diagnostics;
}

function formatWorkflowEditorDocumentValidationMessage(
  diagnostics: WorkflowEditorDocumentDiagnostic[],
) {
  if (diagnostics.length === 0) {
    return "Workflow document is invalid";
  }

  const [first] = diagnostics;
  return diagnostics.length === 1
    ? first!.message
    : `${first!.message} and ${diagnostics.length - 1} more validation issue${
        diagnostics.length === 2 ? "" : "s"
      }`;
}

/** A view of `value` whose ports without a string label use their id, for graph validation. */
function withDefaultPortLabels(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value.nodes)) {
    return value;
  }
  const withLabels = (ports: unknown) =>
    Array.isArray(ports)
      ? ports.map((port) =>
          isRecord(port) && typeof port.label !== "string" && typeof port.id === "string"
            ? { ...port, label: port.id }
            : port,
        )
      : ports;
  return {
    ...value,
    nodes: value.nodes.map((node) =>
      isRecord(node)
        ? { ...node, inputs: withLabels(node.inputs), outputs: withLabels(node.outputs) }
        : node,
    ),
  };
}
