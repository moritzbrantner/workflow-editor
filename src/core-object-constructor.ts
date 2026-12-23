import {
  createWorkflowEditorDocumentContext,
  type WorkflowEditorDocumentContext,
} from "./core-context";
import { createUniqueId } from "./core-ids";
import { getWorkflowEditorJsonPrimitiveSourceName } from "./core-json-primitive";
import { parseWorkflowEditorObjectConstructorExpression } from "./core-object-expression";
import { isWorkflowEditorPortTypeLike } from "./core-port-type-shape";
import {
  createUniqueObjectPropertyKey,
  formatWorkflowEditorObjectPropertyKey,
  isGenericWorkflowEditorPortKey,
  normalizeObjectPropertyKey,
  workflowEditorPortIdBase,
} from "./core-source-identifiers";
import type {
  WorkflowEditorConnectionInput,
  WorkflowEditorDocument,
  WorkflowEditorEdge,
  WorkflowEditorNode,
  WorkflowEditorObjectConstructorExpressionEntry,
  WorkflowEditorObjectConstructorInputOptions,
  WorkflowEditorObjectConstructorProperty,
  WorkflowEditorObjectConstructorSchema,
  WorkflowEditorPort,
  WorkflowEditorPortProperty,
  WorkflowEditorPortType,
} from "./core-types";
import { isRecord } from "./is-record";

export function isWorkflowEditorObjectConstructorNode<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
) {
  return node.kind === "json.object";
}

export function getWorkflowEditorObjectConstructorInputs<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
) {
  if (!isWorkflowEditorObjectConstructorNode(node)) {
    return [];
  }

  return (node.inputs ?? []).filter((input) => !isWorkflowEditorObjectConstructorAddInput(input));
}

export function getWorkflowEditorObjectConstructorSchema<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
): WorkflowEditorObjectConstructorSchema {
  if (!isWorkflowEditorObjectConstructorNode(node)) {
    return { kind: "object", properties: {} };
  }

  const storedSchema = readWorkflowEditorObjectConstructorSchema(node.data);

  if (storedSchema) {
    return storedSchema;
  }

  const valueOutput = node.outputs?.find((output) => output.id === "value");

  if (valueOutput?.type.kind === "object") {
    return {
      kind: "object",
      properties: valueOutput.type.properties ?? {},
    };
  }

  return { kind: "object", properties: {} };
}

export function updateWorkflowEditorObjectConstructorSchemaInNode<
  TNodeData = Record<string, unknown>,
>(
  node: WorkflowEditorNode<TNodeData>,
  schema: WorkflowEditorObjectConstructorSchema,
): WorkflowEditorNode<TNodeData> {
  if (
    !isWorkflowEditorObjectConstructorNode(node) ||
    !isWorkflowEditorObjectConstructorSchema(schema)
  ) {
    return node;
  }

  return syncWorkflowEditorObjectConstructorNode({
    ...node,
    data: {
      ...(isRecord(node.data) ? node.data : {}),
      schema: normalizeWorkflowEditorObjectConstructorSchema(schema),
    } as TNodeData,
  });
}

export function updateWorkflowEditorObjectConstructorExpressionInNode<
  TNodeData = Record<string, unknown>,
>(node: WorkflowEditorNode<TNodeData>, expression: string): WorkflowEditorNode<TNodeData> {
  const entries = parseWorkflowEditorObjectConstructorExpression(expression);

  if (!entries) {
    return node;
  }

  return updateWorkflowEditorObjectConstructorExpressionEntriesInNode(node, entries);
}

export function addWorkflowEditorObjectConstructorInputToNode<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
  options: WorkflowEditorObjectConstructorInputOptions = {},
): WorkflowEditorNode<TNodeData> {
  if (!isWorkflowEditorObjectConstructorNode(node)) {
    return node;
  }

  const syncedNode = syncWorkflowEditorObjectConstructorNode(node);
  const inputs = syncedNode.inputs ?? [];
  const usedPortIds = new Set(inputs.map((input) => input.id));
  const usedPropertyKeys = new Set(
    getWorkflowEditorObjectConstructorInputs(syncedNode).map(
      (input) =>
        getWorkflowEditorObjectConstructorProperty(syncedNode, input.id)?.key ?? input.label,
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
  const port = createWorkflowEditorObjectConstructorPort(portId, {
    propertyKey,
    sourceExpression: options.sourceExpression,
    sourceNodeId: options.sourceNodeId,
    sourcePortId: options.sourcePortId,
    type: options.type,
  });
  const addInput = inputs.find(isWorkflowEditorObjectConstructorAddInput);
  const propertyInputs = inputs.filter(
    (input) => !isWorkflowEditorObjectConstructorAddInput(input),
  );
  const nextInputs = [
    ...propertyInputs,
    port,
    addInput ?? createWorkflowEditorObjectConstructorAddPort(),
  ];
  const nextProperties = {
    ...readWorkflowEditorObjectConstructorProperties(syncedNode.data),
    [port.id]: {
      key: propertyKey,
      sourceExpression: options.sourceExpression,
      sourceNodeId: options.sourceNodeId,
      sourcePortId: options.sourcePortId,
    } satisfies WorkflowEditorObjectConstructorProperty,
  };
  const nextSchema = createWorkflowEditorObjectConstructorSchemaFromInputs(
    nextInputs,
    nextProperties,
    getWorkflowEditorObjectConstructorSchema(syncedNode),
    readWorkflowEditorObjectConstructorProperties(syncedNode.data),
  );

  return syncWorkflowEditorObjectConstructorNode({
    ...syncedNode,
    inputs: nextInputs,
    data: {
      ...(isRecord(syncedNode.data) ? syncedNode.data : {}),
      properties: nextProperties,
      schema: nextSchema,
    } as TNodeData,
  });
}

export function updateWorkflowEditorObjectConstructorPropertiesInNode<
  TNodeData = Record<string, unknown>,
>(
  node: WorkflowEditorNode<TNodeData>,
  propertyKeysByPortId: Record<string, string>,
): WorkflowEditorNode<TNodeData> {
  if (!isWorkflowEditorObjectConstructorNode(node)) {
    return node;
  }

  const syncedNode = syncWorkflowEditorObjectConstructorNode(node);
  const properties = readWorkflowEditorObjectConstructorProperties(syncedNode.data);
  const previousSchema = getWorkflowEditorObjectConstructorSchema(syncedNode);
  const usedPropertyKeys = new Set<string>();
  const inputs = (syncedNode.inputs ?? []).map((input) => {
    if (isWorkflowEditorObjectConstructorAddInput(input)) {
      return input;
    }

    const currentProperty = properties[input.id];
    const propertyKey = createUniqueObjectPropertyKey(
      propertyKeysByPortId[input.id] ?? currentProperty?.key ?? input.label,
      usedPropertyKeys,
    );
    usedPropertyKeys.add(propertyKey);

    return Object.assign({}, input, { label: propertyKey });
  });
  const nextProperties = Object.fromEntries(
    inputs
      .filter((input) => !isWorkflowEditorObjectConstructorAddInput(input))
      .map((input) => [
        input.id,
        {
          ...(properties[input.id] ?? { key: input.label }),
          key: input.label,
        },
      ]),
  );
  const nextSchema = createWorkflowEditorObjectConstructorSchemaFromInputs(
    inputs,
    nextProperties,
    previousSchema,
    properties,
  );

  return syncWorkflowEditorObjectConstructorNode({
    ...syncedNode,
    inputs,
    data: {
      ...(isRecord(syncedNode.data) ? syncedNode.data : {}),
      properties: nextProperties,
      schema: nextSchema,
    } as TNodeData,
  });
}

export function removeWorkflowEditorObjectConstructorInputFromNode<
  TNodeData = Record<string, unknown>,
>(node: WorkflowEditorNode<TNodeData>, portId: string): WorkflowEditorNode<TNodeData> {
  if (!isWorkflowEditorObjectConstructorNode(node)) {
    return node;
  }

  const syncedNode = syncWorkflowEditorObjectConstructorNode(node);

  if (
    (syncedNode.inputs ?? []).some(
      (input) => input.id === portId && isWorkflowEditorObjectConstructorAddInput(input),
    )
  ) {
    return syncedNode;
  }

  const properties = readWorkflowEditorObjectConstructorProperties(syncedNode.data);
  const { [portId]: _removedProperty, ...nextProperties } = properties;
  const inputs = (syncedNode.inputs ?? []).filter((input) => input.id !== portId);
  const nextSchema = createWorkflowEditorObjectConstructorSchemaFromInputs(
    inputs,
    nextProperties,
    getWorkflowEditorObjectConstructorSchema(syncedNode),
    properties,
  );

  return syncWorkflowEditorObjectConstructorNode({
    ...syncedNode,
    inputs,
    data: {
      ...(isRecord(syncedNode.data) ? syncedNode.data : {}),
      properties: nextProperties,
      schema: nextSchema,
    } as TNodeData,
  });
}

export function formatWorkflowEditorObjectConstructorExpression<
  TNodeData = Record<string, unknown>,
>(node: WorkflowEditorNode<TNodeData>) {
  if (!isWorkflowEditorObjectConstructorNode(node)) {
    return "{}";
  }

  const properties = readWorkflowEditorObjectConstructorProperties(node.data);
  const entries = getWorkflowEditorObjectConstructorInputs(node).map((input) => {
    const property = properties[input.id];
    const key = property?.key || input.label || input.id;
    const source = property?.sourceExpression || input.badge || input.id;
    return `  ${formatWorkflowEditorObjectPropertyKey(key)}: ${source}`;
  });

  if (entries.length === 0) {
    return "{}";
  }

  return `{\n${entries.join(",\n")}\n}`;
}

export function expandWorkflowEditorObjectConstructorConnection<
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

  if (!isWorkflowEditorObjectConstructorNode(targetNode)) {
    return { document, connection };
  }

  const targetPortOccupied = !!context.getIncomingEdgeToPort(targetNode.id, targetPort.id);
  const shouldCreatePort =
    isWorkflowEditorObjectConstructorAddInput(targetPort) || targetPortOccupied;
  const source = createWorkflowEditorObjectConstructorSource(sourceNode, sourcePort);

  if (!shouldCreatePort) {
    const nextInputs = (targetNode.inputs ?? []).map((input) =>
      input.id === targetPort.id
        ? createWorkflowEditorObjectConstructorPort(input.id, {
            propertyKey:
              getWorkflowEditorObjectConstructorProperty(targetNode, input.id)?.key ??
              input.label ??
              source.propertyKey,
            sourceExpression: source.expression,
            sourceNodeId: sourceNode.id,
            sourcePortId: sourcePort.id,
            type: sourcePort.type,
          })
        : input,
    );
    const previousProperties = readWorkflowEditorObjectConstructorProperties(targetNode.data);
    const nextProperties = {
      ...previousProperties,
      [targetPort.id]: {
        key:
          getWorkflowEditorObjectConstructorProperty(targetNode, targetPort.id)?.key ??
          targetPort.label ??
          source.propertyKey,
        sourceExpression: source.expression,
        sourceNodeId: sourceNode.id,
        sourcePortId: sourcePort.id,
      } satisfies WorkflowEditorObjectConstructorProperty,
    };
    const nextTargetNode = syncWorkflowEditorObjectConstructorNode({
      ...targetNode,
      inputs: nextInputs,
      data: {
        ...(isRecord(targetNode.data) ? targetNode.data : {}),
        properties: nextProperties,
        schema: createWorkflowEditorObjectConstructorSchemaFromInputs(
          nextInputs,
          nextProperties,
          getWorkflowEditorObjectConstructorSchema(targetNode),
          previousProperties,
        ),
      } as TNodeData,
    });

    return {
      document: {
        ...document,
        nodes: document.nodes.map((node) => (node.id === targetNode.id ? nextTargetNode : node)),
      },
      connection,
    };
  }

  const nextTargetNode = addWorkflowEditorObjectConstructorInputToNode(targetNode, {
    propertyKey: source.propertyKey,
    sourceExpression: source.expression,
    sourceNodeId: sourceNode.id,
    sourcePortId: sourcePort.id,
    type: sourcePort.type,
  });
  const nextPort = getWorkflowEditorObjectConstructorInputs(nextTargetNode).at(-1);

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

export function syncWorkflowEditorObjectConstructorNodes<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(nodes: Array<WorkflowEditorNode<TNodeData>>, edges: Array<WorkflowEditorEdge<TEdgeData>>) {
  const context = createWorkflowEditorDocumentContext({ nodes, edges });

  return nodes.map((node) => {
    if (!isWorkflowEditorObjectConstructorNode(node)) {
      return node;
    }

    let nextNode = syncWorkflowEditorObjectConstructorNode(node);

    for (const input of getWorkflowEditorObjectConstructorInputs(nextNode)) {
      const incomingEdge = context.getIncomingEdgeToPort(nextNode.id, input.id);
      const sourceNode = incomingEdge ? context.nodeById.get(incomingEdge.sourceNodeId) : undefined;
      const sourcePort = incomingEdge
        ? context.getOutputPort(incomingEdge.sourceNodeId, incomingEdge.sourcePortId)
        : undefined;

      if (!incomingEdge || !sourceNode || !sourcePort) {
        continue;
      }

      const source = createWorkflowEditorObjectConstructorSource(sourceNode, sourcePort);
      const nextInputs = (nextNode.inputs ?? []).map((nextInput) =>
        nextInput.id === input.id
          ? createWorkflowEditorObjectConstructorPort(nextInput.id, {
              propertyKey:
                getWorkflowEditorObjectConstructorProperty(nextNode, nextInput.id)?.key ??
                nextInput.label ??
                source.propertyKey,
              sourceExpression: source.expression,
              sourceNodeId: sourceNode.id,
              sourcePortId: sourcePort.id,
              type: sourcePort.type,
            })
          : nextInput,
      );
      const previousProperties = readWorkflowEditorObjectConstructorProperties(nextNode.data);
      const nextProperties = {
        ...previousProperties,
        [input.id]: {
          key:
            getWorkflowEditorObjectConstructorProperty(nextNode, input.id)?.key ??
            input.label ??
            source.propertyKey,
          sourceExpression: source.expression,
          sourceNodeId: sourceNode.id,
          sourcePortId: sourcePort.id,
        } satisfies WorkflowEditorObjectConstructorProperty,
      };
      nextNode = syncWorkflowEditorObjectConstructorNode({
        ...nextNode,
        inputs: nextInputs,
        data: {
          ...(isRecord(nextNode.data) ? nextNode.data : {}),
          properties: nextProperties,
          schema: createWorkflowEditorObjectConstructorSchemaFromInputs(
            nextInputs,
            nextProperties,
            getWorkflowEditorObjectConstructorSchema(nextNode),
            previousProperties,
          ),
        } as TNodeData,
      });
    }

    return nextNode;
  });
}

export function syncWorkflowEditorObjectConstructorNode<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
): WorkflowEditorNode<TNodeData> {
  if (!isWorkflowEditorObjectConstructorNode(node)) {
    return node;
  }

  const schema = readWorkflowEditorObjectConstructorSchema(node.data);
  const properties = readWorkflowEditorObjectConstructorProperties(node.data);
  const propertyInputs = (node.inputs ?? []).filter(
    (input) => !isWorkflowEditorObjectConstructorAddInput(input),
  );
  const previousSchema = getWorkflowEditorObjectConstructorSchema(node);
  const usedPropertyKeys = new Set<string>();
  const usedPortIds = new Set((node.inputs ?? []).map((input) => input.id));
  const syncedProperties: Record<string, WorkflowEditorObjectConstructorProperty> = {};
  const inputsByPropertyKey = new Map<string, WorkflowEditorPort>();
  const propertiesByKey = new Map<string, WorkflowEditorObjectConstructorProperty>();

  for (const input of propertyInputs) {
    const property =
      properties[input.id] ?? getWorkflowEditorObjectConstructorProperty(node, input.id);
    const propertyKey = normalizeObjectPropertyKey(property?.key ?? input.label ?? input.id);
    inputsByPropertyKey.set(propertyKey, input);
    propertiesByKey.set(propertyKey, property ?? { key: propertyKey });
  }

  const syncedInputs = schema
    ? Object.entries(schema.properties ?? {}).map(([rawPropertyKey, schemaProperty]) => {
        const propertyKey = createUniqueObjectPropertyKey(rawPropertyKey, usedPropertyKeys);
        usedPropertyKeys.add(propertyKey);
        const existingInput = inputsByPropertyKey.get(propertyKey);
        const existingProperty = propertiesByKey.get(propertyKey);
        const portId =
          existingInput?.id ??
          createUniqueId(usedPortIds, workflowEditorPortIdBase(undefined, propertyKey));
        usedPortIds.add(portId);
        syncedProperties[portId] = {
          ...(existingProperty ?? { key: propertyKey }),
          key: propertyKey,
        };

        return createWorkflowEditorObjectConstructorPort(portId, {
          propertyKey,
          sourceExpression: existingProperty?.sourceExpression,
          sourceNodeId: existingProperty?.sourceNodeId,
          sourcePortId: existingProperty?.sourcePortId,
          type: schemaProperty.type,
        });
      })
    : propertyInputs.map((input) => {
        const property =
          properties[input.id] ?? getWorkflowEditorObjectConstructorProperty(node, input.id);
        const propertyKey = createUniqueObjectPropertyKey(
          property?.key ?? input.label ?? input.id,
          usedPropertyKeys,
        );
        usedPropertyKeys.add(propertyKey);
        syncedProperties[input.id] = {
          ...(property ?? { key: propertyKey }),
          key: propertyKey,
        };

        return Object.assign({}, input, {
          label: propertyKey,
          badge: property?.sourceExpression ?? input.badge,
          type: input.type ?? { kind: "any" },
          metadata: {
            ...(input.metadata ?? {}),
            objectConstructorRole: "property",
          },
        });
      });
  const outputSchema =
    schema ??
    createWorkflowEditorObjectConstructorSchemaFromInputs(
      syncedInputs,
      syncedProperties,
      previousSchema,
      properties,
    );
  const outputs = node.outputs?.length
    ? node.outputs.map((output) =>
        output.id === "value"
          ? {
              ...output,
              label: output.label || "Object",
              type: outputSchema,
            }
          : output,
      )
    : [
        {
          id: "value",
          label: "Object",
          type: outputSchema,
        },
      ];

  if (!outputs.some((output) => output.id === "value")) {
    outputs.push({
      id: "value",
      label: "Object",
      type: outputSchema,
    });
  }

  return {
    ...node,
    inputs: [...syncedInputs, createWorkflowEditorObjectConstructorAddPort()],
    outputs,
    data: {
      ...(isRecord(node.data) ? node.data : {}),
      schema: outputSchema,
      properties: syncedProperties,
    } as TNodeData,
  };
}

function createWorkflowEditorObjectConstructorPort(
  id: string,
  options: WorkflowEditorObjectConstructorInputOptions,
): WorkflowEditorPort {
  const propertyKey = normalizeObjectPropertyKey(options.propertyKey ?? id);

  return {
    id,
    label: propertyKey,
    type: options.type ?? { kind: "any" },
    badge: options.sourceExpression,
    metadata: {
      objectConstructorRole: "property",
      objectConstructorProperty: {
        key: propertyKey,
        sourceExpression: options.sourceExpression,
        sourceNodeId: options.sourceNodeId,
        sourcePortId: options.sourcePortId,
      } satisfies WorkflowEditorObjectConstructorProperty,
    },
  };
}

function createWorkflowEditorObjectConstructorAddPort(): WorkflowEditorPort {
  return {
    id: "property",
    label: "Add property",
    type: { kind: "any" },
    badge: "new",
    metadata: { objectConstructorRole: "add-property" },
  };
}

export function isWorkflowEditorObjectConstructorAddInput(port: WorkflowEditorPort) {
  return port.id === "property" && port.metadata?.objectConstructorRole === "add-property";
}

function getWorkflowEditorObjectConstructorProperty<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
  portId: string,
) {
  const properties = readWorkflowEditorObjectConstructorProperties(node.data);
  const property = properties[portId];

  if (property) {
    return property;
  }

  const port = node.inputs?.find((input) => input.id === portId);
  const metadataProperty = isRecord(port?.metadata?.objectConstructorProperty)
    ? port.metadata.objectConstructorProperty
    : undefined;

  if (!metadataProperty) {
    return undefined;
  }

  return {
    key: String(metadataProperty.key ?? port?.label ?? portId),
    sourceExpression:
      typeof metadataProperty.sourceExpression === "string"
        ? metadataProperty.sourceExpression
        : undefined,
    sourceNodeId:
      typeof metadataProperty.sourceNodeId === "string" ? metadataProperty.sourceNodeId : undefined,
    sourcePortId:
      typeof metadataProperty.sourcePortId === "string" ? metadataProperty.sourcePortId : undefined,
  } satisfies WorkflowEditorObjectConstructorProperty;
}

export function readWorkflowEditorObjectConstructorProperties(
  data: unknown,
): Record<string, WorkflowEditorObjectConstructorProperty> {
  if (!isRecord(data) || !isRecord(data.properties)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(data.properties).flatMap(([portId, value]) => {
      if (!isRecord(value)) {
        return [];
      }

      const key = normalizeObjectPropertyKey(value.key ?? portId);

      return [
        [
          portId,
          {
            key,
            sourceExpression:
              typeof value.sourceExpression === "string" ? value.sourceExpression : undefined,
            sourceNodeId: typeof value.sourceNodeId === "string" ? value.sourceNodeId : undefined,
            sourcePortId: typeof value.sourcePortId === "string" ? value.sourcePortId : undefined,
          } satisfies WorkflowEditorObjectConstructorProperty,
        ],
      ];
    }),
  );
}

function readWorkflowEditorObjectConstructorSchema(
  data: unknown,
): WorkflowEditorObjectConstructorSchema | null {
  if (!isRecord(data) || !isWorkflowEditorObjectConstructorSchema(data.schema)) {
    return null;
  }

  return normalizeWorkflowEditorObjectConstructorSchema(data.schema);
}

export function isWorkflowEditorObjectConstructorSchema(
  value: unknown,
): value is WorkflowEditorObjectConstructorSchema {
  return isRecord(value) && value.kind === "object" && isWorkflowEditorPortTypeLike(value);
}

function normalizeWorkflowEditorObjectConstructorSchema(
  schema: WorkflowEditorObjectConstructorSchema,
): WorkflowEditorObjectConstructorSchema {
  const usedPropertyKeys = new Set<string>();
  const properties = Object.fromEntries(
    Object.entries(schema.properties ?? {}).map(([rawPropertyKey, property]) => {
      const propertyKey = createUniqueObjectPropertyKey(rawPropertyKey, usedPropertyKeys);
      usedPropertyKeys.add(propertyKey);

      return [
        propertyKey,
        {
          type: property.type,
          ...(property.optional === undefined ? {} : { optional: property.optional }),
        } satisfies WorkflowEditorPortProperty,
      ];
    }),
  );

  return { kind: "object", properties };
}

export function createWorkflowEditorObjectConstructorSchemaFromInputs(
  inputs: WorkflowEditorPort[],
  properties: Record<string, WorkflowEditorObjectConstructorProperty>,
  previousSchema: WorkflowEditorObjectConstructorSchema,
  previousProperties: Record<string, WorkflowEditorObjectConstructorProperty>,
): WorkflowEditorObjectConstructorSchema {
  const schemaProperties = Object.fromEntries(
    inputs
      .filter((input) => !isWorkflowEditorObjectConstructorAddInput(input))
      .map((input) => {
        const propertyKey = properties[input.id]?.key ?? input.label ?? input.id;
        const previousPropertyKey = previousProperties[input.id]?.key;
        const previousSchemaProperty =
          previousSchema.properties?.[propertyKey] ??
          (previousPropertyKey ? previousSchema.properties?.[previousPropertyKey] : undefined);

        return [
          propertyKey,
          {
            type: input.type ?? ({ kind: "any" } satisfies WorkflowEditorPortType),
            ...(previousSchemaProperty?.optional === undefined
              ? {}
              : { optional: previousSchemaProperty.optional }),
          } satisfies WorkflowEditorPortProperty,
        ];
      }),
  );

  return { kind: "object", properties: schemaProperties };
}

export function updateWorkflowEditorObjectConstructorExpressionEntriesInNode<
  TNodeData = Record<string, unknown>,
>(
  node: WorkflowEditorNode<TNodeData>,
  entries: WorkflowEditorObjectConstructorExpressionEntry[],
): WorkflowEditorNode<TNodeData> {
  if (!isWorkflowEditorObjectConstructorNode(node)) {
    return node;
  }

  const syncedNode = syncWorkflowEditorObjectConstructorNode(node);
  const previousProperties = readWorkflowEditorObjectConstructorProperties(syncedNode.data);
  const previousSchema = getWorkflowEditorObjectConstructorSchema(syncedNode);
  const previousInputs = getWorkflowEditorObjectConstructorInputs(syncedNode);
  const inputsByPropertyKey = new Map<string, WorkflowEditorPort>();
  const inputsBySourceExpression = new Map<string, WorkflowEditorPort>();
  const propertiesByPropertyKey = new Map<string, WorkflowEditorObjectConstructorProperty>();
  const usedPortIds = new Set((syncedNode.inputs ?? []).map((input) => input.id));
  const usedPropertyKeys = new Set<string>();
  const nextProperties: Record<string, WorkflowEditorObjectConstructorProperty> = {};

  for (const input of previousInputs) {
    const property = previousProperties[input.id] ?? { key: input.label ?? input.id };
    inputsByPropertyKey.set(property.key, input);
    propertiesByPropertyKey.set(property.key, property);

    if (property.sourceExpression) {
      inputsBySourceExpression.set(property.sourceExpression, input);
    }
  }

  const nextInputs = entries.map((entry) => {
    const propertyKey = createUniqueObjectPropertyKey(entry.key, usedPropertyKeys);
    usedPropertyKeys.add(propertyKey);
    const matchingInput =
      inputsByPropertyKey.get(propertyKey) ?? inputsBySourceExpression.get(entry.sourceExpression);
    const matchingProperty = matchingInput
      ? previousProperties[matchingInput.id]
      : propertiesByPropertyKey.get(propertyKey);
    const preserveSourceIds = matchingProperty?.sourceExpression === entry.sourceExpression;
    const portId =
      matchingInput?.id ??
      createUniqueId(usedPortIds, workflowEditorPortIdBase(undefined, propertyKey));
    const schemaProperty =
      previousSchema.properties?.[propertyKey] ??
      (matchingProperty?.key ? previousSchema.properties?.[matchingProperty.key] : undefined);
    usedPortIds.add(portId);
    nextProperties[portId] = {
      key: propertyKey,
      sourceExpression: entry.sourceExpression,
      sourceNodeId: preserveSourceIds ? matchingProperty?.sourceNodeId : undefined,
      sourcePortId: preserveSourceIds ? matchingProperty?.sourcePortId : undefined,
    };

    return createWorkflowEditorObjectConstructorPort(portId, {
      propertyKey,
      sourceExpression: entry.sourceExpression,
      sourceNodeId: preserveSourceIds ? matchingProperty?.sourceNodeId : undefined,
      sourcePortId: preserveSourceIds ? matchingProperty?.sourcePortId : undefined,
      type: matchingInput?.type ?? schemaProperty?.type ?? { kind: "any" },
    });
  });
  const addInput =
    (syncedNode.inputs ?? []).find(isWorkflowEditorObjectConstructorAddInput) ??
    createWorkflowEditorObjectConstructorAddPort();
  const nextSchema = createWorkflowEditorObjectConstructorSchemaFromInputs(
    nextInputs,
    nextProperties,
    previousSchema,
    previousProperties,
  );

  return syncWorkflowEditorObjectConstructorNode({
    ...syncedNode,
    inputs: [...nextInputs, addInput],
    data: {
      ...(isRecord(syncedNode.data) ? syncedNode.data : {}),
      properties: nextProperties,
      schema: nextSchema,
    } as TNodeData,
  });
}

function createWorkflowEditorObjectConstructorSource<TNodeData = Record<string, unknown>>(
  node: WorkflowEditorNode<TNodeData>,
  port: WorkflowEditorPort,
) {
  const nodeKey = normalizeObjectPropertyKey(node.label || node.id);
  const portKey = normalizeObjectPropertyKey(port.label || port.id);
  const jsonPrimitiveSourceName = getWorkflowEditorJsonPrimitiveSourceName(node);
  const genericPortKey = isGenericWorkflowEditorPortKey(portKey);
  const sourceKey = genericPortKey && jsonPrimitiveSourceName ? jsonPrimitiveSourceName : nodeKey;
  const expression = genericPortKey ? sourceKey : `${nodeKey}.${portKey}`;
  const propertyKey = genericPortKey ? sourceKey : portKey;

  return {
    expression,
    propertyKey,
  };
}
