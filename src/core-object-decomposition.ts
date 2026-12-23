import {
  createWorkflowEditorDocumentContext,
  type WorkflowEditorDocumentContext,
} from "./core-context";
import { createUniqueId } from "./core-ids";
import {
  createUniqueObjectPropertyKey,
  formatWorkflowEditorObjectPropertyAccess,
  isGenericWorkflowEditorPortKey,
  normalizeObjectPropertyKey,
  workflowEditorPortIdBase,
} from "./core-source-identifiers";
import { createWorkflowEditorTypeResolver } from "./core-type-resolver";
import type {
  WorkflowEditorConnectionInput,
  WorkflowEditorDocument,
  WorkflowEditorNode,
  WorkflowEditorObjectDecompositionOutputOptions,
  WorkflowEditorObjectDecompositionProperty,
  WorkflowEditorPort,
  WorkflowEditorPortType,
  WorkflowEditorTypeDefinition,
} from "./core-types";
import { isRecord } from "./is-record";

export function isWorkflowEditorObjectDecompositionNode<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
) {
  return node.kind === "json.object.decompose";
}

export function getWorkflowEditorObjectDecompositionOutputs<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
) {
  if (!isWorkflowEditorObjectDecompositionNode(node)) {
    return [];
  }

  return (node.outputs ?? []).filter(
    (output) => !isWorkflowEditorObjectDecompositionAddOutput(output),
  );
}

export function addWorkflowEditorObjectDecompositionOutputToNode<
  TNodeData = Record<string, unknown>,
>(
  node: WorkflowEditorNode<TNodeData>,
  options: WorkflowEditorObjectDecompositionOutputOptions = {},
): WorkflowEditorNode<TNodeData> {
  if (!isWorkflowEditorObjectDecompositionNode(node)) {
    return node;
  }

  const syncedNode = syncWorkflowEditorObjectDecompositionNode(node);
  const outputs = syncedNode.outputs ?? [];
  const usedPortIds = new Set(outputs.map((output) => output.id));
  const usedPropertyKeys = new Set(
    getWorkflowEditorObjectDecompositionOutputs(syncedNode).map(
      (output) =>
        getWorkflowEditorObjectDecompositionProperty(syncedNode, output.id)?.key ?? output.label,
    ),
  );
  const propertyKey = createUniqueObjectPropertyKey(
    options.propertyKey ?? "property",
    usedPropertyKeys,
  );
  const portId = createUniqueId(
    usedPortIds,
    workflowEditorPortIdBase(options.portId, propertyKey || "property"),
  );
  const port = createWorkflowEditorObjectDecompositionPort(portId, {
    propertyKey,
    type: getWorkflowEditorObjectDecompositionPropertyType(syncedNode, propertyKey) ?? options.type,
  });
  port.metadata = {
    ...port.metadata,
    workflowTypeInferenceBase: options.type ?? { kind: "any" },
  };
  const addOutput = outputs.find(isWorkflowEditorObjectDecompositionAddOutput);
  const propertyOutputs = outputs.filter(
    (output) => !isWorkflowEditorObjectDecompositionAddOutput(output),
  );

  return syncWorkflowEditorObjectDecompositionNode({
    ...syncedNode,
    outputs: [
      ...propertyOutputs,
      port,
      addOutput ?? createWorkflowEditorObjectDecompositionAddPort(),
    ],
  });
}

export function updateWorkflowEditorObjectDecompositionPropertiesInNode<
  TNodeData = Record<string, unknown>,
>(
  node: WorkflowEditorNode<TNodeData>,
  propertyKeysByPortId: Record<string, string>,
): WorkflowEditorNode<TNodeData> {
  if (!isWorkflowEditorObjectDecompositionNode(node)) {
    return node;
  }

  const syncedNode = syncWorkflowEditorObjectDecompositionNode(node);
  const properties = readWorkflowEditorObjectDecompositionProperties(syncedNode.data);
  const usedPropertyKeys = new Set<string>();
  const outputs = (syncedNode.outputs ?? []).map((output) => {
    if (isWorkflowEditorObjectDecompositionAddOutput(output)) {
      return output;
    }

    const currentProperty = properties[output.id];
    const propertyKey = createUniqueObjectPropertyKey(
      propertyKeysByPortId[output.id] ?? currentProperty?.key ?? output.label,
      usedPropertyKeys,
    );
    usedPropertyKeys.add(propertyKey);

    return Object.assign({}, output, { label: propertyKey });
  });
  const nextProperties = Object.fromEntries(
    outputs
      .filter((output) => !isWorkflowEditorObjectDecompositionAddOutput(output))
      .map((output) => [
        output.id,
        {
          ...(properties[output.id] ?? { key: output.label }),
          key: output.label,
        },
      ]),
  );

  return syncWorkflowEditorObjectDecompositionNode({
    ...syncedNode,
    outputs,
    data: {
      ...(isRecord(syncedNode.data) ? syncedNode.data : {}),
      properties: nextProperties,
    } as TNodeData,
  });
}

export function removeWorkflowEditorObjectDecompositionOutputFromNode<
  TNodeData = Record<string, unknown>,
>(node: WorkflowEditorNode<TNodeData>, portId: string): WorkflowEditorNode<TNodeData> {
  if (!isWorkflowEditorObjectDecompositionNode(node)) {
    return node;
  }

  const syncedNode = syncWorkflowEditorObjectDecompositionNode(node);

  if (
    (syncedNode.outputs ?? []).some(
      (output) => output.id === portId && isWorkflowEditorObjectDecompositionAddOutput(output),
    )
  ) {
    return syncedNode;
  }

  const properties = readWorkflowEditorObjectDecompositionProperties(syncedNode.data);
  const { [portId]: _removedProperty, ...nextProperties } = properties;
  const outputs = (syncedNode.outputs ?? []).filter((output) => output.id !== portId);

  return syncWorkflowEditorObjectDecompositionNode({
    ...syncedNode,
    outputs,
    data: {
      ...(isRecord(syncedNode.data) ? syncedNode.data : {}),
      properties: nextProperties,
    } as TNodeData,
  });
}

export function formatWorkflowEditorObjectDecompositionExpression<
  TNodeData = Record<string, unknown>,
>(node: WorkflowEditorNode<TNodeData>) {
  if (!isWorkflowEditorObjectDecompositionNode(node)) {
    return "";
  }

  const properties = readWorkflowEditorObjectDecompositionProperties(node.data);
  const entries = getWorkflowEditorObjectDecompositionOutputs(node).map((output) => {
    const property = properties[output.id];
    const key = property?.key || output.label || output.id;
    return `${key} = object${formatWorkflowEditorObjectPropertyAccess(key)}`;
  });

  return entries.join("\n");
}

export function expandWorkflowEditorObjectDecompositionConnection<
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

  if (
    !isWorkflowEditorObjectDecompositionNode(sourceNode) ||
    !isWorkflowEditorObjectDecompositionAddOutput(sourcePort)
  ) {
    return { document, connection };
  }

  const target = createWorkflowEditorObjectDecompositionTarget(targetNode, targetPort);
  const nextSourceNode = addWorkflowEditorObjectDecompositionOutputToNode(sourceNode, {
    propertyKey: target.propertyKey,
    type: targetPort.type,
  });
  const nextPort = getWorkflowEditorObjectDecompositionOutputs(nextSourceNode).at(-1);

  if (!nextPort) {
    return { document, connection };
  }

  return {
    document: {
      ...document,
      nodes: document.nodes.map((node) => (node.id === sourceNode.id ? nextSourceNode : node)),
    },
    connection: {
      ...connection,
      sourcePortId: nextPort.id,
    },
  };
}

export function syncWorkflowEditorObjectDecompositionNodes<TNodeData = Record<string, unknown>>(
  nodes: Array<WorkflowEditorNode<TNodeData>>,
) {
  // Source-dependent property inference belongs to the shared projection. Persisting
  // a source type here would overwrite the authored input contract before projection.
  return nodes.map((node) => syncWorkflowEditorObjectDecompositionNode(node));
}

export function syncWorkflowEditorObjectDecompositionNode<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
  typeDeclarations?: string,
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[],
): WorkflowEditorNode<TNodeData> {
  if (!isWorkflowEditorObjectDecompositionNode(node)) {
    return node;
  }

  const properties = readWorkflowEditorObjectDecompositionProperties(node.data);
  const inputs = node.inputs?.some(isWorkflowEditorObjectDecompositionObjectInput)
    ? node.inputs.map((input) =>
        isWorkflowEditorObjectDecompositionObjectInput(input)
          ? {
              ...input,
              label: input.label || "Object",
              type: input.type ?? ({ kind: "object" } satisfies WorkflowEditorPortType),
            }
          : input,
      )
    : [createWorkflowEditorObjectDecompositionInputPort(), ...(node.inputs ?? [])];
  const propertyOutputs = (node.outputs ?? []).filter(
    (output) => !isWorkflowEditorObjectDecompositionAddOutput(output),
  );
  const usedPropertyKeys = new Set<string>();
  const syncedProperties: Record<string, WorkflowEditorObjectDecompositionProperty> = {};
  const syncedOutputs = propertyOutputs.map((output) => {
    const property =
      properties[output.id] ?? getWorkflowEditorObjectDecompositionProperty(node, output.id);
    const propertyKey = createUniqueObjectPropertyKey(
      property?.key ?? output.label ?? output.id,
      usedPropertyKeys,
    );
    usedPropertyKeys.add(propertyKey);
    syncedProperties[output.id] = {
      ...(property ?? { key: propertyKey }),
      key: propertyKey,
    };

    return Object.assign({}, output, {
      label: propertyKey,
      badge: `object${formatWorkflowEditorObjectPropertyAccess(propertyKey)}`,
      type: getWorkflowEditorObjectDecompositionPropertyType(
        { ...node, inputs },
        propertyKey,
        typeDeclarations,
        typeDefinitions,
      ) ??
        output.type ?? { kind: "any" },
      metadata: {
        ...(output.metadata ?? {}),
        objectDecompositionRole: "property",
      },
    });
  });

  return {
    ...node,
    inputs,
    outputs: [...syncedOutputs, createWorkflowEditorObjectDecompositionAddPort()],
    data: {
      ...(isRecord(node.data) ? node.data : {}),
      properties: syncedProperties,
    } as TNodeData,
  };
}

function createWorkflowEditorObjectDecompositionInputPort(): WorkflowEditorPort {
  return {
    id: "object",
    label: "Object",
    type: { kind: "object" },
  };
}

function createWorkflowEditorObjectDecompositionPort(
  id: string,
  options: WorkflowEditorObjectDecompositionOutputOptions,
): WorkflowEditorPort {
  const propertyKey = normalizeObjectPropertyKey(options.propertyKey ?? id);

  return {
    id,
    label: propertyKey,
    type: options.type ?? { kind: "any" },
    badge: `object${formatWorkflowEditorObjectPropertyAccess(propertyKey)}`,
    metadata: {
      objectDecompositionRole: "property",
      objectDecompositionProperty: {
        key: propertyKey,
      } satisfies WorkflowEditorObjectDecompositionProperty,
    },
  };
}

function createWorkflowEditorObjectDecompositionAddPort(): WorkflowEditorPort {
  return {
    id: "property",
    label: "Add property",
    type: { kind: "any" },
    badge: "new",
    metadata: { objectDecompositionRole: "add-property" },
  };
}

export function isWorkflowEditorObjectDecompositionObjectInput(port: WorkflowEditorPort) {
  return port.id === "object";
}

function isWorkflowEditorObjectDecompositionAddOutput(port: WorkflowEditorPort) {
  return port.id === "property" && port.metadata?.objectDecompositionRole === "add-property";
}

function getWorkflowEditorObjectDecompositionProperty<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
  portId: string,
) {
  const properties = readWorkflowEditorObjectDecompositionProperties(node.data);
  const property = properties[portId];

  if (property) {
    return property;
  }

  const port = node.outputs?.find((output) => output.id === portId);
  const metadataProperty = isRecord(port?.metadata?.objectDecompositionProperty)
    ? port.metadata.objectDecompositionProperty
    : undefined;

  if (!metadataProperty) {
    return undefined;
  }

  return {
    key: String(metadataProperty.key ?? port?.label ?? portId),
  } satisfies WorkflowEditorObjectDecompositionProperty;
}

function readWorkflowEditorObjectDecompositionProperties(
  data: unknown,
): Record<string, WorkflowEditorObjectDecompositionProperty> {
  if (!isRecord(data) || !isRecord(data.properties)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(data.properties).flatMap(([portId, value]) => {
      if (!isRecord(value)) {
        return [];
      }

      return [
        [
          portId,
          {
            key: normalizeObjectPropertyKey(value.key ?? portId),
          } satisfies WorkflowEditorObjectDecompositionProperty,
        ],
      ];
    }),
  );
}

function getWorkflowEditorObjectDecompositionPropertyType<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
  propertyKey: string,
  typeDeclarations?: string,
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[],
) {
  const objectInput = node.inputs?.find(isWorkflowEditorObjectDecompositionObjectInput);

  if (!objectInput) {
    return undefined;
  }

  const properties = createWorkflowEditorTypeResolver(
    typeDefinitions,
    typeDeclarations,
  ).objectPropertiesFromType(
    (objectInput.metadata?.workflowResolvedType ?? objectInput.type) as WorkflowEditorPortType,
    [
      propertyKey,
      ...getWorkflowEditorObjectDecompositionOutputs(node).map(
        (output) =>
          getWorkflowEditorObjectDecompositionProperty(node, output.id)?.key ??
          output.label ??
          output.id,
      ),
    ],
  );

  return properties?.[propertyKey]?.type;
}

function createWorkflowEditorObjectDecompositionTarget<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
  port: WorkflowEditorPort,
) {
  const nodeKey = normalizeObjectPropertyKey(node.label || node.id);
  const portKey = normalizeObjectPropertyKey(port.label || port.id);
  const propertyKey = isGenericWorkflowEditorPortKey(portKey) ? nodeKey : portKey;

  return {
    propertyKey,
  };
}
