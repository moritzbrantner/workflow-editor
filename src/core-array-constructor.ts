import {
  createWorkflowEditorDocumentContext,
  type WorkflowEditorDocumentContext,
} from "./core-context";
import { createUniqueId } from "./core-ids";
import {
  isGenericWorkflowEditorPortKey,
  normalizeObjectPropertyKey,
  workflowEditorPortIdBase,
} from "./core-source-identifiers";
import type {
  WorkflowEditorArrayConstructorInputOptions,
  WorkflowEditorArrayConstructorItem,
  WorkflowEditorConnectionInput,
  WorkflowEditorDocument,
  WorkflowEditorEdge,
  WorkflowEditorNode,
  WorkflowEditorPort,
  WorkflowEditorPortType,
} from "./core-types";
import { isRecord } from "./is-record";

export function isWorkflowEditorArrayConstructorNode<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
) {
  return node.kind === "json.array";
}

export function getWorkflowEditorArrayConstructorInputs<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
) {
  if (!isWorkflowEditorArrayConstructorNode(node)) {
    return [];
  }

  return (node.inputs ?? []).filter((input) => !isWorkflowEditorArrayConstructorAddInput(input));
}

export function addWorkflowEditorArrayConstructorInputToNode<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
  options: WorkflowEditorArrayConstructorInputOptions = {},
): WorkflowEditorNode<TNodeData> {
  if (!isWorkflowEditorArrayConstructorNode(node)) {
    return node;
  }

  const syncedNode = syncWorkflowEditorArrayConstructorNode(node);
  const inputs = syncedNode.inputs ?? [];
  const usedPortIds = new Set(inputs.map((input) => input.id));
  const portId = createUniqueId(usedPortIds, workflowEditorPortIdBase(options.portId, "item"));
  const port = createWorkflowEditorArrayConstructorPort(portId, options);
  const addInput = inputs.find(isWorkflowEditorArrayConstructorAddInput);
  const itemInputs = inputs.filter((input) => !isWorkflowEditorArrayConstructorAddInput(input));

  return syncWorkflowEditorArrayConstructorNode({
    ...syncedNode,
    inputs: [...itemInputs, port, addInput ?? createWorkflowEditorArrayConstructorAddPort()],
  });
}

export function removeWorkflowEditorArrayConstructorInputFromNode<
  TNodeData = Record<string, unknown>,
>(node: WorkflowEditorNode<TNodeData>, portId: string): WorkflowEditorNode<TNodeData> {
  if (!isWorkflowEditorArrayConstructorNode(node)) {
    return node;
  }

  const syncedNode = syncWorkflowEditorArrayConstructorNode(node);

  if (
    (syncedNode.inputs ?? []).some(
      (input) => input.id === portId && isWorkflowEditorArrayConstructorAddInput(input),
    )
  ) {
    return syncedNode;
  }

  const items = readWorkflowEditorArrayConstructorItems(syncedNode.data);
  const { [portId]: _removedItem, ...nextItems } = items;
  const inputs = (syncedNode.inputs ?? []).filter((input) => input.id !== portId);

  return syncWorkflowEditorArrayConstructorNode({
    ...syncedNode,
    inputs,
    data: {
      ...(isRecord(syncedNode.data) ? syncedNode.data : {}),
      items: nextItems,
    } as TNodeData,
  });
}

export function formatWorkflowEditorArrayConstructorExpression<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
) {
  if (!isWorkflowEditorArrayConstructorNode(node)) {
    return "[]";
  }

  const items = readWorkflowEditorArrayConstructorItems(node.data);
  const entries = getWorkflowEditorArrayConstructorInputs(node).map((input) => {
    const item = items[input.id];
    return `  ${item?.sourceExpression || input.badge || input.id}`;
  });

  if (entries.length === 0) {
    return "[]";
  }

  return `[\n${entries.join(",\n")}\n]`;
}

export function expandWorkflowEditorArrayConstructorConnection<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  connection: WorkflowEditorConnectionInput,
  context: WorkflowEditorDocumentContext<
    TNodeData,
    TEdgeData
  > = createWorkflowEditorDocumentContext(document),
): {
  document: WorkflowEditorDocument<TNodeData, TEdgeData>;
  connection: WorkflowEditorConnectionInput;
} {
  const sourceNode = context.nodeById.get(connection.sourceNodeId);
  const targetNode = context.nodeById.get(connection.targetNodeId);
  const sourcePort = context.getOutputPort(connection.sourceNodeId, connection.sourcePortId);
  const targetPort = context.getInputPort(connection.targetNodeId, connection.targetPortId);

  if (!sourceNode || !targetNode || !sourcePort || !targetPort) {
    return { document, connection };
  }

  if (!isWorkflowEditorArrayConstructorNode(targetNode)) {
    return { document, connection };
  }

  const targetPortOccupied = !!context.getIncomingEdgeToPort(targetNode.id, targetPort.id);
  const shouldCreatePort =
    isWorkflowEditorArrayConstructorAddInput(targetPort) || targetPortOccupied;
  const source = createWorkflowEditorArrayConstructorSource(sourceNode, sourcePort);

  if (!shouldCreatePort) {
    const nextTargetNode = syncWorkflowEditorArrayConstructorNode({
      ...targetNode,
      inputs: (targetNode.inputs ?? []).map((input) =>
        input.id === targetPort.id
          ? createWorkflowEditorArrayConstructorPort(input.id, {
              sourceExpression: source.expression,
              sourceNodeId: sourceNode.id,
              sourcePortId: sourcePort.id,
              type: sourcePort.type,
            })
          : input,
      ),
    });

    return {
      document: {
        ...document,
        nodes: document.nodes.map((node) => (node.id === targetNode.id ? nextTargetNode : node)),
      },
      connection,
    };
  }

  const nextTargetNode = addWorkflowEditorArrayConstructorInputToNode(targetNode, {
    sourceExpression: source.expression,
    sourceNodeId: sourceNode.id,
    sourcePortId: sourcePort.id,
    type: sourcePort.type,
  });
  const nextPort = getWorkflowEditorArrayConstructorInputs(nextTargetNode).at(-1);

  if (!nextPort) {
    return { document, connection };
  }

  return {
    document: {
      ...document,
      nodes: document.nodes.map((node) => (node.id === targetNode.id ? nextTargetNode : node)),
    },
    connection: {
      ...connection,
      targetPortId: nextPort.id,
    },
  };
}

export function syncWorkflowEditorArrayConstructorNodes<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(nodes: Array<WorkflowEditorNode<TNodeData>>, edges: Array<WorkflowEditorEdge<TEdgeData>>) {
  const context = createWorkflowEditorDocumentContext({ nodes, edges });

  return nodes.map((node) => {
    if (!isWorkflowEditorArrayConstructorNode(node)) {
      return node;
    }

    let nextNode = syncWorkflowEditorArrayConstructorNode(node);

    for (const input of getWorkflowEditorArrayConstructorInputs(nextNode)) {
      const incomingEdge = context.getIncomingEdgeToPort(nextNode.id, input.id);
      const sourceNode = incomingEdge ? context.nodeById.get(incomingEdge.sourceNodeId) : undefined;
      const sourcePort = incomingEdge
        ? context.getOutputPort(incomingEdge.sourceNodeId, incomingEdge.sourcePortId)
        : undefined;

      if (!incomingEdge || !sourceNode || !sourcePort) {
        continue;
      }

      const source = createWorkflowEditorArrayConstructorSource(sourceNode, sourcePort);
      nextNode = syncWorkflowEditorArrayConstructorNode({
        ...nextNode,
        inputs: (nextNode.inputs ?? []).map((nextInput) =>
          nextInput.id === input.id
            ? createWorkflowEditorArrayConstructorPort(nextInput.id, {
                sourceExpression: source.expression,
                sourceNodeId: sourceNode.id,
                sourcePortId: sourcePort.id,
                type: sourcePort.type,
              })
            : nextInput,
        ),
      });
    }

    return nextNode;
  });
}

export function syncWorkflowEditorArrayConstructorNode<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
): WorkflowEditorNode<TNodeData> {
  if (!isWorkflowEditorArrayConstructorNode(node)) {
    return node;
  }

  const items = readWorkflowEditorArrayConstructorItems(node.data);
  const itemInputs = (node.inputs ?? []).filter(
    (input) => !isWorkflowEditorArrayConstructorAddInput(input),
  );
  const syncedItems: Record<string, WorkflowEditorArrayConstructorItem> = {};
  const syncedInputs = itemInputs.map((input, index) => {
    const item = items[input.id] ?? getWorkflowEditorArrayConstructorItem(node, input.id);
    syncedItems[input.id] = item ?? {};

    return Object.assign({}, input, {
      label: `Item ${index + 1}`,
      badge: item?.sourceExpression ?? input.badge,
      type: input.type ?? { kind: "any" },
      metadata: {
        ...(input.metadata ?? {}),
        arrayConstructorRole: "item",
      },
    });
  });
  const elementType = getWorkflowEditorArrayConstructorElementType(syncedInputs);
  const outputs = node.outputs?.length
    ? node.outputs.map((output) =>
        output.id === "value"
          ? {
              ...output,
              label: output.label || "Value",
              type: { kind: "array", element: elementType } as WorkflowEditorPortType,
            }
          : output,
      )
    : [
        {
          id: "value",
          label: "Value",
          type: { kind: "array", element: elementType } as WorkflowEditorPortType,
        },
      ];

  if (!outputs.some((output) => output.id === "value")) {
    outputs.push({
      id: "value",
      label: "Value",
      type: { kind: "array", element: elementType },
    });
  }

  return {
    ...node,
    inputs: [...syncedInputs, createWorkflowEditorArrayConstructorAddPort()],
    outputs,
    data: {
      ...(isRecord(node.data) ? node.data : {}),
      items: syncedItems,
    } as TNodeData,
  };
}

function createWorkflowEditorArrayConstructorPort(
  id: string,
  options: WorkflowEditorArrayConstructorInputOptions,
): WorkflowEditorPort {
  return {
    id,
    label: "Item",
    type: options.type ?? { kind: "any" },
    badge: options.sourceExpression,
    metadata: {
      arrayConstructorRole: "item",
      arrayConstructorItem: {
        sourceExpression: options.sourceExpression,
        sourceNodeId: options.sourceNodeId,
        sourcePortId: options.sourcePortId,
      } satisfies WorkflowEditorArrayConstructorItem,
    },
  };
}

function createWorkflowEditorArrayConstructorAddPort(): WorkflowEditorPort {
  return {
    id: "item-add",
    label: "Add item",
    type: { kind: "any" },
    badge: "new",
    metadata: { arrayConstructorRole: "add-item" },
  };
}

export function isWorkflowEditorArrayConstructorAddInput(port: WorkflowEditorPort) {
  return port.id === "item-add" && port.metadata?.arrayConstructorRole === "add-item";
}

function getWorkflowEditorArrayConstructorItem<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
  portId: string,
) {
  const items = readWorkflowEditorArrayConstructorItems(node.data);
  const item = items[portId];

  if (item) {
    return item;
  }

  const port = node.inputs?.find((input) => input.id === portId);
  const metadataItem = isRecord(port?.metadata?.arrayConstructorItem)
    ? port.metadata.arrayConstructorItem
    : undefined;

  if (!metadataItem) {
    return undefined;
  }

  return {
    sourceExpression:
      typeof metadataItem.sourceExpression === "string" ? metadataItem.sourceExpression : undefined,
    sourceNodeId:
      typeof metadataItem.sourceNodeId === "string" ? metadataItem.sourceNodeId : undefined,
    sourcePortId:
      typeof metadataItem.sourcePortId === "string" ? metadataItem.sourcePortId : undefined,
  } satisfies WorkflowEditorArrayConstructorItem;
}

function readWorkflowEditorArrayConstructorItems(
  data: unknown,
): Record<string, WorkflowEditorArrayConstructorItem> {
  if (!isRecord(data) || !isRecord(data.items)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(data.items).flatMap(([portId, value]) => {
      if (!isRecord(value)) {
        return [];
      }

      return [
        [
          portId,
          {
            sourceExpression:
              typeof value.sourceExpression === "string" ? value.sourceExpression : undefined,
            sourceNodeId: typeof value.sourceNodeId === "string" ? value.sourceNodeId : undefined,
            sourcePortId: typeof value.sourcePortId === "string" ? value.sourcePortId : undefined,
          } satisfies WorkflowEditorArrayConstructorItem,
        ],
      ];
    }),
  );
}

function getWorkflowEditorArrayConstructorElementType(inputs: WorkflowEditorPort[]) {
  if (inputs.length === 0) {
    return { kind: "any" } satisfies WorkflowEditorPortType;
  }

  if (inputs.some((input) => input.type.kind === "any")) {
    return { kind: "any" } satisfies WorkflowEditorPortType;
  }

  const uniqueTypes = new Map<string, WorkflowEditorPortType>();

  for (const input of inputs) {
    uniqueTypes.set(getWorkflowEditorPortTypeSignature(input.type), input.type);
  }

  if (uniqueTypes.size === 1) {
    return [...uniqueTypes.values()][0]!;
  }

  return { kind: "union", types: [...uniqueTypes.values()] } satisfies WorkflowEditorPortType;
}

function getWorkflowEditorPortTypeSignature(type: WorkflowEditorPortType): string {
  switch (type.kind) {
    case "literal":
      return `literal:${JSON.stringify(type.value)}`;
    case "array":
      return `array:${getWorkflowEditorPortTypeSignature(type.element)}`;
    case "object": {
      const properties = type.properties
        ? Object.entries(type.properties)
            .sort(([left], [right]) => left.localeCompare(right))
            .map(
              ([key, property]) =>
                `${key}${property.optional ? "?" : ""}:${getWorkflowEditorPortTypeSignature(
                  property.type,
                )}`,
            )
            .join(",")
        : "";
      return `object:{${properties}}`;
    }
    case "union":
      return `union:${type.types.map(getWorkflowEditorPortTypeSignature).join("|")}`;
    case "intersection":
      return `intersection:${type.types.map(getWorkflowEditorPortTypeSignature).join("&")}`;
    case "typescript":
      return `typescript:${type.source}`;
    case "ref":
      return `ref:${type.name}`;
    default:
      return type.kind;
  }
}

function createWorkflowEditorArrayConstructorSource<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
  port: WorkflowEditorPort,
) {
  const nodeKey = normalizeObjectPropertyKey(node.label || node.id);
  const portKey = normalizeObjectPropertyKey(port.label || port.id);
  const expression = isGenericWorkflowEditorPortKey(portKey) ? nodeKey : `${nodeKey}.${portKey}`;

  return {
    expression,
  };
}
