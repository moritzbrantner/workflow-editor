import { normalizeGraphEditorDocument } from "@moritzbrantner/graph-editor/core";
import { withWorkflowEditorPresentation } from "./core-annotations";
import { findWorkflowEditorExcessConnections } from "./core-cardinality";
import { isWorkflowEditorIterationNode } from "./core-iteration";
import {
  syncWorkflowEditorNodeBehaviors,
  synchronizeWorkflowEditorConstructorTypes,
} from "./core-node-behaviors";
import { normalizeWorkflowEditorTriggers } from "./core-triggers";
import { propagateWorkflowEditorTypes } from "./core-type-propagation";
import type {
  WorkflowEditorCompositionBoundary,
  WorkflowEditorDocument,
  WorkflowEditorDocumentDiagnostic,
  WorkflowEditorDocumentNormalizationOptions,
  WorkflowEditorDocumentNormalizationResult,
  WorkflowEditorEdge,
  WorkflowEditorGroup,
  WorkflowEditorNode,
  WorkflowEditorNodeComposition,
  WorkflowEditorPort,
  WorkflowEditorPortType,
} from "./core-types";
import {
  WorkflowEditorDocumentValidationError,
  validateWorkflowEditorDocument,
  workflowEditorTypeShapeDiagnostics,
} from "./core-validation";
import { normalizeWorkflowEditorWorkflowReference } from "./core-workflow-references";
import { isRecord } from "./is-record";

/**
 * Normalizes a document under a validation policy. Content the policy allows (for example a
 * dangling edge under `draft`) is kept and reported as warning diagnostics; any error-severity
 * diagnostic throws a `WorkflowEditorDocumentValidationError`. Normalization never repairs; use
 * `repairWorkflowEditorDocument` for an explicit repair.
 */
export function normalizeWorkflowEditorDocument<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  options: WorkflowEditorDocumentNormalizationOptions = {},
): WorkflowEditorDocumentNormalizationResult<TNodeData, TEdgeData> {
  const diagnostics = validateWorkflowEditorDocument(document, options);
  const errors = diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  if (errors.length > 0) {
    throw new WorkflowEditorDocumentValidationError(errors);
  }
  const normalized = normalizeWorkflowEditorDocumentContent(document);
  // Keep policy-allowed edges that the structural normalization cannot resolve, in document order.
  const normalizedEdgeById = new Map(normalized.edges.map((edge) => [edge.id, edge]));
  const edges = (Array.isArray(document.edges) ? document.edges : []).flatMap((edge) =>
    isRecord(edge) && typeof edge.id === "string"
      ? [normalizedEdgeById.get(edge.id) ?? (edge as WorkflowEditorEdge<TEdgeData>)]
      : [],
  );
  // Wire ties (#168) and notes (#306) are presentation metadata: ties are kept for every edge the
  // document keeps, notes always (an attachment whose node or group is gone is dropped).
  return {
    document: withWorkflowEditorPresentation({ ...normalized, edges }, document),
    diagnostics,
  };
}

/**
 * Explicitly repairs a document by removing dangling, self, unknown-port, cycle-closing and
 * excess (beyond a port's `max`, later ones in document order) edges.
 * Returns the repaired document and one strict diagnostic per removed edge. Never removes valid
 * edges or nodes and does not mutate its input.
 */
export function repairWorkflowEditorDocument<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
): WorkflowEditorDocumentNormalizationResult<TNodeData, TEdgeData> {
  const structural = normalizeWorkflowEditorDocumentContent(document);
  const excess = findWorkflowEditorExcessConnections(structural);
  const excessById = new Map(excess.map((connection) => [connection.edgeId, connection]));
  const repaired =
    excess.length === 0
      ? structural
      : withWorkflowEditorPresentation({
          ...structural,
          edges: structural.edges.filter((edge) => !excessById.has(edge.id)),
        });
  const keptEdgeIds = new Set(repaired.edges.map((edge) => edge.id));
  const strictDiagnostics = validateWorkflowEditorDocument(document);
  const diagnostics: WorkflowEditorDocumentDiagnostic[] = [];
  (Array.isArray(document.edges) ? document.edges : []).forEach((edge, index) => {
    if (!isRecord(edge) || typeof edge.id !== "string" || keptEdgeIds.has(edge.id)) {
      return;
    }
    const edgeId = edge.id;
    const described = strictDiagnostics.filter((diagnostic) => diagnostic.edgeId === edgeId);
    const excessConnection = excessById.get(edgeId);
    diagnostics.push(
      ...(described.length > 0
        ? described
        : excessConnection
          ? [
              {
                code: "port-cardinality-max" as const,
                severity: "error" as const,
                message: excessConnection.message,
                path: `$.edges[${index}]`,
                nodeId: excessConnection.nodeId,
                edgeId,
              },
            ]
          : [
              {
                code: "cycle" as const,
                severity: "error" as const,
                message: `Removed workflow edge ${edgeId} because it closes a cycle`,
                path: `$.edges[${index}]`,
                edgeId,
                sourceNodeId: typeof edge.sourceNodeId === "string" ? edge.sourceNodeId : undefined,
                targetNodeId: typeof edge.targetNodeId === "string" ? edge.targetNodeId : undefined,
              },
            ]),
    );
  });
  return { document: repaired, diagnostics };
}

/** Structural normalization; drops edges it cannot resolve (callers decide whether to keep them). */
function normalizeWorkflowEditorDocumentContent<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  const typeShapeDiagnostics = workflowEditorTypeShapeDiagnostics(document);
  if (typeShapeDiagnostics.length) {
    throw new WorkflowEditorDocumentValidationError(
      typeShapeDiagnostics.map((diagnostic) => ({ ...diagnostic, severity: "error" as const })),
    );
  }
  const graphNormalized = normalizeGraphEditorDocument<
    TNodeData,
    TEdgeData,
    WorkflowEditorPortType
  >(document, { mode: "repair", allowCycles: true }) as WorkflowEditorDocument<
    TNodeData,
    TEdgeData
  >;

  let nodes = Array.isArray(graphNormalized.nodes)
    ? graphNormalized.nodes.flatMap((node) =>
        isRecord(node) ? [normalizeWorkflowEditorNode(node as WorkflowEditorNode<TNodeData>)] : [],
      )
    : [];
  const nodeIds = new Set(nodes.map((node) => node.id));
  let edges = Array.isArray(graphNormalized.edges)
    ? (normalizeWorkflowEditorDagEdges(
        graphNormalized.edges.flatMap((edge) =>
          isRecord(edge) ? [edge as WorkflowEditorEdge] : [],
        ),
        nodeIds,
      ) as Array<WorkflowEditorEdge<TEdgeData>>)
    : [];
  nodes = syncWorkflowEditorNodeBehaviors(nodes, edges);
  edges = normalizeWorkflowEditorDagEdges(edges, nodeIds, nodes);
  nodes = syncWorkflowEditorNodeBehaviors(nodes, edges);
  const groups = normalizeWorkflowEditorGroups(
    Array.isArray(document.groups) ? document.groups : [],
    new Set(nodes.map((node) => node.id)),
  );
  const { groups: _groups, ...documentWithoutGroups } = graphNormalized;

  const normalized = propagateWorkflowEditorTypes(
    {
      ...documentWithoutGroups,
      ...(document.typeDeclarations === undefined
        ? {}
        : { typeDeclarations: document.typeDeclarations }),
      ...(normalizeWorkflowEditorTriggers(document.triggers)?.length
        ? { triggers: normalizeWorkflowEditorTriggers(document.triggers) }
        : {}),
      nodes,
      edges,
      ...(groups.length > 0 ? { groups } : {}),
      viewport: document.viewport
        ? {
            x: Number.isFinite(document.viewport.x) ? document.viewport.x : 0,
            y: Number.isFinite(document.viewport.y) ? document.viewport.y : 0,
            zoom: clampZoom(document.viewport.zoom),
          }
        : undefined,
    },
    (node) => synchronizeWorkflowEditorConstructorTypes(node, document.typeDeclarations),
  );
  return withWorkflowEditorPresentation(normalized, document);
}

function normalizePorts(ports: WorkflowEditorPort[] | undefined) {
  return (
    ports?.map((port) => ({
      ...port,
      label: typeof port.label === "string" ? port.label : port.id,
    })) ?? []
  );
}

export function normalizeWorkflowEditorCategoryPath(categoryPath: unknown) {
  if (!Array.isArray(categoryPath)) {
    return undefined;
  }

  const normalized = categoryPath.flatMap((part) => {
    if (typeof part !== "string") {
      return [];
    }

    const segment = part.trim();
    return segment ? [segment] : [];
  });

  return normalized.length > 0 ? normalized : undefined;
}

function normalizeWorkflowEditorGroups<TData = Record<string, unknown>>(
  groups: Array<WorkflowEditorGroup<TData>>,
  nodeIds: ReadonlySet<string>,
): Array<WorkflowEditorGroup<TData>> {
  const seenGroupIds = new Set<string>();
  const seenNodeIds = new Set<string>();
  const normalized: Array<WorkflowEditorGroup<TData>> = [];

  for (const group of groups) {
    if (!isRecord(group)) {
      continue;
    }

    const id = typeof group.id === "string" && group.id.trim() ? group.id : "";
    const label = typeof group.label === "string" && group.label.trim() ? group.label : id;

    if (!id || seenGroupIds.has(id) || !Array.isArray(group.nodeIds)) {
      continue;
    }

    const groupNodeIds: string[] = [];
    const seenInGroup = new Set<string>();
    for (const nodeId of group.nodeIds) {
      if (
        typeof nodeId !== "string" ||
        !nodeIds.has(nodeId) ||
        seenInGroup.has(nodeId) ||
        seenNodeIds.has(nodeId)
      ) {
        continue;
      }

      seenInGroup.add(nodeId);
      seenNodeIds.add(nodeId);
      groupNodeIds.push(nodeId);
    }

    if (groupNodeIds.length < 2) {
      continue;
    }

    seenGroupIds.add(id);
    normalized.push({
      ...group,
      id,
      label,
      nodeIds: groupNodeIds,
      minimized: group.minimized === true ? true : undefined,
    });
  }

  return normalized;
}

export function normalizeWorkflowEditorNode<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
): WorkflowEditorNode<TNodeData> {
  const id = typeof node.id === "string" && node.id.trim() ? node.id : "node";

  return {
    ...node,
    id,
    label: typeof node.label === "string" ? node.label : id,
    categoryPath: normalizeWorkflowEditorCategoryPath(node.categoryPath),
    x: Number.isFinite(node.x) ? node.x : 0,
    y: Number.isFinite(node.y) ? node.y : 0,
    inputs: normalizePorts(node.inputs),
    outputs: normalizePorts(node.outputs),
    workflowRef: normalizeWorkflowEditorWorkflowReference(node.workflowRef),
    templateRef:
      typeof node.templateRef?.templateId === "string" &&
      node.templateRef.templateId.trim() !== "" &&
      Number.isInteger(node.templateRef.revision) &&
      node.templateRef.revision > 0
        ? { templateId: node.templateRef.templateId, revision: node.templateRef.revision }
        : undefined,
    persistence: node.persistence === "on-completion" ? "on-completion" : undefined,
    composition: node.composition
      ? normalizeWorkflowEditorNodeComposition(
          node.composition,
          // A loop body is executable control flow: reject a cyclic body instead of repairing it.
          isWorkflowEditorIterationNode(node) ? "strict" : "repair",
        )
      : undefined,
  };
}

export function normalizeWorkflowEditorNodeComposition<TNodeData = Record<string, unknown>>(
  composition: WorkflowEditorNodeComposition<TNodeData>,
  mode: "strict" | "repair" = "repair",
): WorkflowEditorNodeComposition<TNodeData> {
  const body = { nodes: composition.nodes, edges: composition.edges };
  const normalizedDocument =
    mode === "strict"
      ? normalizeWorkflowEditorDocument(body).document
      : repairWorkflowEditorDocument(body).document;
  const nodeIds = new Set(normalizedDocument.nodes.map((node) => node.id));

  return {
    nodes: normalizedDocument.nodes,
    edges: normalizedDocument.edges,
    inputBoundaries: normalizeCompositionBoundaries(composition.inputBoundaries, nodeIds),
    outputBoundaries: normalizeCompositionBoundaries(composition.outputBoundaries, nodeIds),
  };
}

function normalizeCompositionBoundaries(
  boundaries: WorkflowEditorCompositionBoundary[],
  nodeIds: ReadonlySet<string>,
) {
  const seen = new Set<string>();
  const normalized: WorkflowEditorCompositionBoundary[] = [];

  for (const boundary of boundaries) {
    if (!nodeIds.has(boundary.nodeId) || !boundary.wrapperPortId || !boundary.portId) {
      continue;
    }

    const key = `${boundary.wrapperPortId}:${boundary.nodeId}:${boundary.portId}`;
    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    normalized.push({ ...boundary });
  }

  return normalized;
}

function createWorkflowEditorPortLookup(nodes: readonly WorkflowEditorNode<unknown>[]) {
  const inputPortIdsByNodeId = new Map<string, Set<string>>();
  const outputPortIdsByNodeId = new Map<string, Set<string>>();

  for (const node of nodes) {
    const inputs = Array.isArray(node.inputs) ? node.inputs : [];
    const outputs = Array.isArray(node.outputs) ? node.outputs : [];

    inputPortIdsByNodeId.set(
      node.id,
      new Set(
        inputs.flatMap((input) =>
          isRecord(input) && typeof input.id === "string" ? [input.id] : [],
        ),
      ),
    );
    outputPortIdsByNodeId.set(
      node.id,
      new Set(
        outputs.flatMap((output) =>
          isRecord(output) && typeof output.id === "string" ? [output.id] : [],
        ),
      ),
    );
  }

  return {
    inputPortIdsByNodeId,
    outputPortIdsByNodeId,
  };
}

function clampZoom(zoom: number) {
  if (!Number.isFinite(zoom)) {
    return 1;
  }

  return Math.min(Math.max(zoom, 0.1), 4);
}

function normalizeWorkflowEditorDagEdges<TData = Record<string, unknown>>(
  edges: Array<WorkflowEditorEdge<TData>>,
  nodeIds: ReadonlySet<string>,
  nodes?: ReadonlyArray<WorkflowEditorNode<unknown>>,
) {
  const acceptedEdges: Array<WorkflowEditorEdge<TData>> = [];
  const adjacency = new Map<string, string[]>();
  const portLookup = nodes ? createWorkflowEditorPortLookup(nodes) : null;

  for (const edge of edges) {
    if (!nodeIds.has(edge.sourceNodeId) || !nodeIds.has(edge.targetNodeId)) {
      continue;
    }

    if (
      portLookup &&
      (!portLookup.outputPortIdsByNodeId.get(edge.sourceNodeId)?.has(edge.sourcePortId) ||
        !portLookup.inputPortIdsByNodeId.get(edge.targetNodeId)?.has(edge.targetPortId))
    ) {
      continue;
    }

    if (edge.sourceNodeId === edge.targetNodeId) {
      continue;
    }

    if (canReachWorkflowEditorNodeInAdjacency(adjacency, edge.targetNodeId, edge.sourceNodeId)) {
      continue;
    }

    acceptedEdges.push(edge);
    const targets = adjacency.get(edge.sourceNodeId) ?? [];
    targets.push(edge.targetNodeId);
    adjacency.set(edge.sourceNodeId, targets);
  }

  return acceptedEdges;
}

function canReachWorkflowEditorNodeInAdjacency(
  adjacency: ReadonlyMap<string, readonly string[]>,
  startNodeId: string,
  targetNodeId: string,
) {
  const queue = [startNodeId];
  const visited = new Set<string>();

  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const nodeId = queue[cursor]!;

    if (nodeId === targetNodeId) {
      return true;
    }

    if (visited.has(nodeId)) {
      continue;
    }

    visited.add(nodeId);

    for (const nextNodeId of adjacency.get(nodeId) ?? []) {
      queue.push(nextNodeId);
    }
  }

  return false;
}
