import { connectWorkflowEditorNodes, validateWorkflowEditorConnection } from "./core-connections";
import type {
  WorkflowEditorConnectionInput,
  WorkflowEditorConnectionValidity,
  WorkflowEditorDocument,
  WorkflowEditorEdge,
  WorkflowEditorNode,
  WorkflowEditorNodeTemplate,
  WorkflowEditorTypeValidationOptions,
} from "./core-types";

/**
 * Options shared by every connection bridge function (#256). A bridge is one node placed between
 * an output and an input: the output feeds one of the node's inputs and one of its outputs feeds
 * the input. Inserting a node into an existing connection and inserting an explicit conversion for
 * a refused connection are both bridges; the first replaces the connection it splits.
 */
export type WorkflowEditorConnectionBridgeOptions = WorkflowEditorTypeValidationOptions & {
  /** The existing edge the bridge replaces, when a node is inserted into a connection. */
  replacingEdgeId?: string;
};

/** The pair of ports through which a node bridges a connection. */
export type WorkflowEditorConnectionBridgePorts = {
  /** The bridge node's input that receives the connection's source. */
  inputPortId: string;
  /** The bridge node's output that feeds the connection's target. */
  outputPortId: string;
};

/** The legal port pairs of one node, and the first refusal when it has none. */
export type WorkflowEditorConnectionBridgePortMatch = {
  ports: WorkflowEditorConnectionBridgePorts[];
  /** Why the node cannot bridge: the canonical validation result of the first refused leg. */
  rejection?: WorkflowEditorConnectionValidity;
};

/** One template that can bridge a connection, through one explicit port pair. */
export type WorkflowEditorConnectionBridgeCandidate<TTemplateData = Record<string, unknown>> =
  WorkflowEditorConnectionBridgePorts & {
    template: WorkflowEditorNodeTemplate<TTemplateData>;
  };

/** The node a bridge inserts (a new node, or one already in the document) and its ports. */
export type WorkflowEditorConnectionBridge<TNodeData = Record<string, unknown>> =
  WorkflowEditorConnectionBridgePorts & {
    node: WorkflowEditorNode<TNodeData>;
  };

/** The result of a committed bridge: the next document and the ids it created. */
export type WorkflowEditorConnectionBridgeResult<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
> = {
  document: WorkflowEditorDocument<TNodeData, TEdgeData>;
  nodeId: string;
  /** The upstream (source to bridge) and downstream (bridge to target) edge ids. */
  edgeIds: [string, string];
};

/**
 * Lists the port pairs through which `node` can bridge `connection`. Both legs are checked with
 * `validateWorkflowEditorConnection`, the same validator a dragged connection uses, so types,
 * payload modes, cardinality (occupied inputs), cycles and constructor ports decide exactly as
 * they do on the canvas. The downstream leg is checked after the upstream one is applied, so
 * types that the first connection propagates are honoured. `node` may already be in the document
 * (an existing node) or be a new instance that is not yet added. Several pairs are an ambiguous
 * mapping: callers offer the choice instead of guessing.
 */
export function findWorkflowEditorConnectionBridgePorts<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  connection: WorkflowEditorConnectionInput,
  node: WorkflowEditorNode<TNodeData>,
  options: WorkflowEditorConnectionBridgeOptions = {},
): WorkflowEditorConnectionBridgePortMatch {
  const { replacingEdgeId, ...typeOptions } = options;
  if (node.id === connection.sourceNodeId || node.id === connection.targetNodeId) {
    return { ports: [], rejection: { valid: false, reason: "cycle" } };
  }

  const withNode = withWorkflowEditorBridgeNode(document, node, replacingEdgeId);
  const ports: WorkflowEditorConnectionBridgePorts[] = [];
  let rejection: WorkflowEditorConnectionValidity | undefined;

  for (const input of node.inputs ?? []) {
    const upstream = getWorkflowEditorBridgeUpstream(connection, node.id, input.id);
    const upstreamValidity = validateWorkflowEditorConnection(withNode, upstream, typeOptions);
    if (!upstreamValidity.valid) {
      rejection ??= upstreamValidity;
      continue;
    }
    const afterUpstream = connectWorkflowEditorNodes(withNode, upstream, typeOptions);
    const bridged = afterUpstream.nodes.find((candidate) => candidate.id === node.id);

    for (const output of bridged?.outputs ?? []) {
      const downstreamValidity = validateWorkflowEditorConnection(
        afterUpstream,
        getWorkflowEditorBridgeDownstream(connection, node.id, output.id),
        typeOptions,
      );
      if (downstreamValidity.valid) {
        ports.push({ inputPortId: input.id, outputPortId: output.id });
      } else {
        rejection ??= downstreamValidity;
      }
    }
  }

  if (ports.length > 0) {
    return { ports };
  }
  return {
    ports,
    rejection: rejection ?? {
      valid: false,
      reason: "missing-port",
      message: `${node.label} has no input and output pair that fits this connection.`,
    },
  };
}

/**
 * Lists every template that can bridge `connection`, one candidate per legal port pair, in
 * template and port order. `createNode` instantiates a template the way the editor would; the
 * instance is only probed and never added. Pass only templates the registry accepts; nothing here
 * invents conversions: a template qualifies only through its own declared ports.
 */
export function findWorkflowEditorConnectionBridges<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
  TTemplateData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  connection: WorkflowEditorConnectionInput,
  templates: ReadonlyArray<WorkflowEditorNodeTemplate<TTemplateData>>,
  options: WorkflowEditorConnectionBridgeOptions & {
    createNode: (
      template: WorkflowEditorNodeTemplate<TTemplateData>,
      document: WorkflowEditorDocument<TNodeData, TEdgeData>,
    ) => WorkflowEditorNode<TNodeData>;
  },
): Array<WorkflowEditorConnectionBridgeCandidate<TTemplateData>> {
  const { createNode, ...bridgeOptions } = options;
  return templates.flatMap((template) => {
    // Only templates with both an input and an output can sit inside a connection.
    if (!template.inputs?.length || !template.outputs?.length) {
      return [];
    }
    const node = createNode(template, document);
    return findWorkflowEditorConnectionBridgePorts(
      document,
      connection,
      node,
      bridgeOptions,
    ).ports.map(({ inputPortId, outputPortId }) => ({ template, inputPortId, outputPortId }));
  });
}

/**
 * Places `bridge.node` between the connection's endpoints as one document change: the node is
 * added when it is new, the replaced edge (if any) is removed, and the two legs are connected
 * through the chosen ports. Returns `null`, leaving the caller's document untouched, when either
 * leg is refused by the canonical validation. A replaced edge's own `data`, `metadata`, `type` and
 * `color` move to the downstream edge, which keeps the original target input, so nothing the edge
 * carried is lost.
 */
export function bridgeWorkflowEditorConnection<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  connection: WorkflowEditorConnectionInput,
  bridge: WorkflowEditorConnectionBridge<TNodeData>,
  options: WorkflowEditorConnectionBridgeOptions = {},
): WorkflowEditorConnectionBridgeResult<TNodeData, TEdgeData> | null {
  const { replacingEdgeId, ...typeOptions } = options;
  const { node } = bridge;
  if (node.id === connection.sourceNodeId || node.id === connection.targetNodeId) {
    return null;
  }
  const replaced =
    replacingEdgeId === undefined
      ? undefined
      : document.edges.find((edge) => edge.id === replacingEdgeId);
  if (replacingEdgeId !== undefined && !replaced) {
    return null;
  }

  const withNode = withWorkflowEditorBridgeNode(document, node, replacingEdgeId);
  const upstream = getWorkflowEditorBridgeUpstream(connection, node.id, bridge.inputPortId);
  const afterUpstream = connectWorkflowEditorNodes(withNode, upstream, typeOptions);
  if (afterUpstream === withNode) {
    return null;
  }
  const downstream = getWorkflowEditorBridgeDownstream(connection, node.id, bridge.outputPortId);
  const bridged = connectWorkflowEditorNodes(afterUpstream, downstream, typeOptions);
  if (bridged === afterUpstream) {
    return null;
  }

  const upstreamEdge = findAddedEdge(withNode.edges, afterUpstream.edges);
  const downstreamEdge = findAddedEdge(afterUpstream.edges, bridged.edges);
  if (!upstreamEdge || !downstreamEdge) {
    return null;
  }
  const carried = replaced ? pickWorkflowEditorEdgeAttributes(replaced) : {};

  return {
    document: Object.keys(carried).length
      ? {
          ...bridged,
          edges: bridged.edges.map((edge) =>
            edge.id === downstreamEdge.id ? { ...edge, ...carried } : edge,
          ),
        }
      : bridged,
    nodeId: node.id,
    edgeIds: [upstreamEdge.id, downstreamEdge.id],
  };
}

function withWorkflowEditorBridgeNode<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  node: WorkflowEditorNode<TNodeData>,
  replacingEdgeId: string | undefined,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  const exists = document.nodes.some((candidate) => candidate.id === node.id);
  return {
    ...document,
    nodes: exists ? document.nodes : [...document.nodes, node],
    edges:
      replacingEdgeId === undefined
        ? document.edges
        : document.edges.filter((edge) => edge.id !== replacingEdgeId),
  };
}

function getWorkflowEditorBridgeUpstream(
  connection: WorkflowEditorConnectionInput,
  nodeId: string,
  inputPortId: string,
): WorkflowEditorConnectionInput {
  return {
    sourceNodeId: connection.sourceNodeId,
    sourcePortId: connection.sourcePortId,
    targetNodeId: nodeId,
    targetPortId: inputPortId,
  };
}

function getWorkflowEditorBridgeDownstream(
  connection: WorkflowEditorConnectionInput,
  nodeId: string,
  outputPortId: string,
): WorkflowEditorConnectionInput {
  return {
    sourceNodeId: nodeId,
    sourcePortId: outputPortId,
    targetNodeId: connection.targetNodeId,
    targetPortId: connection.targetPortId,
  };
}

function findAddedEdge<TEdgeData>(
  before: ReadonlyArray<WorkflowEditorEdge<TEdgeData>>,
  after: ReadonlyArray<WorkflowEditorEdge<TEdgeData>>,
) {
  const ids = new Set(before.map((edge) => edge.id));
  return after.find((edge) => !ids.has(edge.id));
}

function pickWorkflowEditorEdgeAttributes<TEdgeData>(edge: WorkflowEditorEdge<TEdgeData>) {
  return {
    ...(edge.data !== undefined ? { data: edge.data } : {}),
    ...(edge.metadata !== undefined ? { metadata: edge.metadata } : {}),
    ...(edge.type !== undefined ? { type: edge.type } : {}),
    ...(edge.color !== undefined ? { color: edge.color } : {}),
  } satisfies Partial<WorkflowEditorEdge<TEdgeData>>;
}
