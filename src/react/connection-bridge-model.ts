import {
  bridgeWorkflowEditorConnection,
  createWorkflowEditorDocumentContext,
  findWorkflowEditorConnectionBridgePorts,
  resolveWorkflowEditorDocumentTypes,
  workflowEditorPortTypeSource,
  type WorkflowEditorConnectionBridgeResult,
  type WorkflowEditorConnectionInput,
  type WorkflowEditorConnectionValidity,
  type WorkflowEditorDocument,
  type WorkflowEditorNode,
  type WorkflowEditorNodeTemplateRegistry,
  type WorkflowEditorPort,
  type WorkflowEditorPortType,
  type WorkflowEditorSelectionState,
  type WorkflowEditorTypeDefinition,
} from "../core";
import { getWorkflowEditorRenderedNodeSize } from "../react-snap";
import {
  filterWorkflowWorkbenchPaletteTemplates,
  type WorkflowWorkbenchPaletteItem,
} from "./palette-model";
import { describeWorkflowWorkbenchConnectionRejectionReason } from "./workbench-announcements";
import { createWorkflowWorkbenchTemplateNode } from "./workbench-model";
import type { WorkflowEditorPoint } from "./workbench-types";

/**
 * A connection a node can be placed into (#256): an existing edge to split
 * (`replacingEdgeId` set), or a refused connection that needs an explicit conversion.
 */
export type WorkflowConnectionBridgeRequest = {
  connection: WorkflowEditorConnectionInput;
  /** The existing edge the inserted node replaces. */
  replacingEdgeId?: string;
};

/**
 * What is placed into a connection: a new node from a catalog template (the inspector, the node
 * search, a palette drag, a conversion offer) or a node already in the document (dragged onto an
 * edge).
 */
export type WorkflowConnectionBridgeSubject =
  | { type: "template"; templateId: string }
  | { type: "node"; nodeId: string };

/** One explicit choice: a subject and the port pair it bridges the connection through. */
export type WorkflowConnectionBridgeChoice = {
  /** Stable within one request: the subject and both port ids. */
  id: string;
  subject: WorkflowConnectionBridgeSubject;
  /** The template's or the existing node's label. */
  label: string;
  inputPortId: string;
  inputLabel: string;
  inputType?: string;
  outputPortId: string;
  outputLabel: string;
  outputType?: string;
};

/** The choices of one subject, and the canonical refusal when it has none. */
export type WorkflowConnectionBridgeMatch = {
  choices: WorkflowConnectionBridgeChoice[];
  /** The validator's result for the first refused leg; set only when `choices` is empty. */
  rejection?: WorkflowEditorConnectionValidity;
};

/** Where a committed bridge leaves its nodes. */
export type WorkflowConnectionBridgePlacement = {
  /**
   * Graph point a new node is centred on, such as a palette drop or the node search's position.
   * Defaults to midway between the connection's ends. An existing node keeps its own position.
   */
  position?: WorkflowEditorPoint;
  /**
   * Node positions committed in the same edit, such as a dragged node's release position, so the
   * move and the split are one undo step.
   */
  nodePositions?: ReadonlyArray<{ id: string; x: number; y: number }>;
};

/**
 * Finds and applies connection bridges for one workbench state. The inspector's edge section, the
 * conversion offer after a refused connection, the port menu, the node search from an edge and a
 * node or template dropped on an edge all use it, so the choices offered and the edit committed
 * are the same wherever a bridge starts.
 */
export type WorkflowWorkbenchConnectionBridges = {
  /** Every catalog template that fits both ends, one choice per legal port pair. */
  find(request: WorkflowConnectionBridgeRequest): WorkflowConnectionBridgeChoice[];
  /** The legal port pairs of one template or existing node, or why it does not fit. */
  match(
    request: WorkflowConnectionBridgeRequest,
    subject: WorkflowConnectionBridgeSubject,
  ): WorkflowConnectionBridgeMatch;
  /** Commits the choice as one undoable edit; false when it no longer fits. */
  apply(
    request: WorkflowConnectionBridgeRequest,
    choice: WorkflowConnectionBridgeChoice,
    placement?: WorkflowConnectionBridgePlacement,
  ): boolean;
};

type WorkflowConnectionBridgeContext<TNodeData, TEdgeData, TTemplateData> = {
  document: WorkflowEditorDocument<TNodeData, TEdgeData>;
  /** The editor catalog; its valid palette templates are the only template candidates. */
  registry: WorkflowEditorNodeTemplateRegistry<TTemplateData>;
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
};

type WorkflowConnectionBridgeTypeOptions = {
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
};

/** Refusals a conversion node can resolve; structural ones (cycles, occupied inputs) cannot. */
const convertibleWorkflowConnectionRejections = new Set<string | undefined>([
  "type-mismatch",
  "payload-mode-mismatch",
  "media-type-mismatch",
]);

/** Whether a refused connection may be bridged by an explicit conversion node. */
export function isWorkflowConnectionConvertibleRejection(reason: string | undefined) {
  return convertibleWorkflowConnectionRejections.has(reason);
}

/**
 * The legal port pairs through which one template, instantiated as the editor would create it,
 * bridges the request. Both legs are checked by the canonical connection validator (see
 * `findWorkflowEditorConnectionBridgePorts`). The caller decides which templates are eligible.
 */
export function matchWorkflowConnectionBridgeTemplate<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  request: WorkflowConnectionBridgeRequest,
  template: WorkflowWorkbenchPaletteItem<TTemplateData>,
  options: WorkflowConnectionBridgeTypeOptions = {},
): WorkflowConnectionBridgeMatch {
  const { node } = createWorkflowWorkbenchTemplateNode<TNodeData, TTemplateData>(
    document.nodes,
    template,
  );
  return matchWorkflowConnectionBridgeNode(
    document,
    request,
    node,
    { type: "template", templateId: template.id },
    template.label,
    options,
  );
}

/**
 * Lists the bridge choices for a request. Only templates the registry accepts and the palette
 * shows are considered; each is instantiated as the editor would create it and both legs are
 * checked by the canonical connection validator.
 */
export function getWorkflowConnectionBridgeChoices<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
>(
  context: WorkflowConnectionBridgeContext<TNodeData, TEdgeData, TTemplateData>,
  request: WorkflowConnectionBridgeRequest,
): WorkflowConnectionBridgeChoice[] {
  return getWorkflowConnectionBridgeTemplates(context).flatMap((template) =>
    // Only templates with both an input and an output can sit inside a connection.
    template.inputs?.length && template.outputs?.length
      ? matchWorkflowConnectionBridgeTemplate(context.document, request, template, context).choices
      : [],
  );
}

/** The choices of one subject: a catalog template or a node in the document. */
export function getWorkflowConnectionBridgeMatch<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
>(
  context: WorkflowConnectionBridgeContext<TNodeData, TEdgeData, TTemplateData>,
  request: WorkflowConnectionBridgeRequest,
  subject: WorkflowConnectionBridgeSubject,
): WorkflowConnectionBridgeMatch {
  if (subject.type === "template") {
    const template = getWorkflowConnectionBridgeTemplates(context).find(
      (candidate) => candidate.id === subject.templateId,
    );
    return template
      ? matchWorkflowConnectionBridgeTemplate(context.document, request, template, context)
      : {
          choices: [],
          rejection: {
            valid: false,
            reason: "missing-node",
            message: "the template is not in the catalog",
          },
        };
  }
  const node = context.document.nodes.find((candidate) => candidate.id === subject.nodeId);
  return node
    ? matchWorkflowConnectionBridgeNode(
        context.document,
        request,
        node,
        subject,
        node.label,
        context,
      )
    : { choices: [], rejection: { valid: false, reason: "missing-node" } };
}

/**
 * Builds the one document change for a choice: placed node positions first, then the node from
 * the choice's template (centred on `placement.position`, or between the connection's ends) or the
 * existing node, connected on both sides (and the split edge removed). Returns `null` when the
 * subject is gone or either leg is refused.
 */
export function createWorkflowConnectionBridgeDocument<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
>(
  context: WorkflowConnectionBridgeContext<TNodeData, TEdgeData, TTemplateData>,
  request: WorkflowConnectionBridgeRequest,
  choice: WorkflowConnectionBridgeChoice,
  placement: WorkflowConnectionBridgePlacement = {},
): WorkflowEditorConnectionBridgeResult<TNodeData, TEdgeData> | null {
  const { typeDefinitions } = context;
  const document = withWorkflowConnectionBridgeNodePositions(
    context.document,
    placement.nodePositions,
  );
  let node: WorkflowEditorNode<TNodeData> | undefined;
  if (choice.subject.type === "template") {
    const { templateId } = choice.subject;
    const template = getWorkflowConnectionBridgeTemplates(context).find(
      (candidate) => candidate.id === templateId,
    );
    node = template
      ? createWorkflowWorkbenchTemplateNode<TNodeData, TTemplateData>(
          document.nodes,
          template,
          placement.position ?? getWorkflowConnectionBridgePosition(document, request.connection),
          { centerOnPosition: true },
        ).node
      : undefined;
  } else {
    const { nodeId } = choice.subject;
    node = document.nodes.find((candidate) => candidate.id === nodeId);
  }
  if (!node) {
    return null;
  }
  return bridgeWorkflowEditorConnection(
    document,
    request.connection,
    { node, inputPortId: choice.inputPortId, outputPortId: choice.outputPortId },
    {
      ...(request.replacingEdgeId !== undefined
        ? { replacingEdgeId: request.replacingEdgeId }
        : {}),
      ...(typeDefinitions ? { typeDefinitions } : {}),
    },
  );
}

const bridgeChoiceCache = new WeakMap<
  object,
  WeakMap<object, Map<string, WorkflowConnectionBridgeChoice[]>>
>();

/**
 * Creates the bridge service for one workbench state; `commit` records the document change with
 * the inserted node selected, as one history entry. The workbench's document-change announcement
 * describes the edit (node added, two connections added, one removed).
 */
export function createWorkflowWorkbenchConnectionBridges<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
>(
  context: WorkflowConnectionBridgeContext<TNodeData, TEdgeData, TTemplateData> & {
    readOnly: boolean;
    commit: (
      document: WorkflowEditorDocument<TNodeData, TEdgeData>,
      selectionAfter: WorkflowEditorSelectionState,
    ) => void;
  },
): WorkflowWorkbenchConnectionBridges {
  return {
    find: (request) => {
      if (context.readOnly) {
        return [];
      }
      // The service is rebuilt on every render; choices only change with the document or catalog.
      // The registry is rebuilt whenever templates or type definitions change.
      const byDocument =
        bridgeChoiceCache.get(context.registry) ??
        bridgeChoiceCache.set(context.registry, new WeakMap()).get(context.registry)!;
      const byRequest =
        byDocument.get(context.document) ??
        byDocument.set(context.document, new Map()).get(context.document)!;
      const key = JSON.stringify([request.connection, request.replacingEdgeId ?? null]);
      const cached = byRequest.get(key);
      if (cached) {
        return cached;
      }
      const choices = getWorkflowConnectionBridgeChoices(context, request);
      byRequest.set(key, choices);
      return choices;
    },
    match: (request, subject) =>
      context.readOnly
        ? { choices: [], rejection: { valid: false, message: "the workflow is read-only" } }
        : getWorkflowConnectionBridgeMatch(context, request, subject),
    apply: (request, choice, placement) => {
      if (context.readOnly) {
        return false;
      }
      const result = createWorkflowConnectionBridgeDocument(context, request, choice, placement);
      if (!result) {
        return false;
      }
      context.commit(result.document, {
        nodeIds: [result.nodeId],
        edgeIds: [],
        primary: { type: "node", id: result.nodeId },
      });
      return true;
    },
  };
}

/** How a drop on a connection previews: the canvas's edge-drop verdict (graph-editor#200). */
export type WorkflowConnectionBridgeDropVerdict = {
  valid: boolean;
  /** Shown beside the preview and announced. */
  label: string;
  /** The dragged node's ports the ghost wires end on; only for one legal pair of a placed node. */
  preview?: { inputPortId: string; outputPortId: string };
};

/**
 * Turns a subject's match into the verdict a drop on the connection previews: refused with the
 * validator's reason, valid with its one port pair, or valid without a pair when several fit, so
 * the user chooses after the drop instead of the editor guessing.
 */
export function getWorkflowConnectionBridgeDropVerdict(
  match: WorkflowConnectionBridgeMatch,
  label: string,
): WorkflowConnectionBridgeDropVerdict {
  const [first, ...others] = match.choices;
  if (!first) {
    const reason = describeWorkflowWorkbenchConnectionRejectionReason(
      match.rejection ?? { valid: false },
    );
    return { valid: false, label: `Can't insert ${label}: ${reason}` };
  }
  if (others.length > 0) {
    return {
      valid: true,
      label: `Insert ${label}: choose from ${match.choices.length} port pairs after dropping`,
    };
  }
  return {
    valid: true,
    label: `Insert ${label}: ${first.inputLabel} → ${first.outputLabel}`,
    ...(first.subject.type === "node"
      ? { preview: { inputPortId: first.inputPortId, outputPortId: first.outputPortId } }
      : {}),
  };
}

/** The request that splits an existing edge. */
export function getWorkflowEdgeBridgeRequest(edge: {
  id: string;
  sourceNodeId: string;
  sourcePortId: string;
  targetNodeId: string;
  targetPortId: string;
}): WorkflowConnectionBridgeRequest {
  return {
    connection: {
      sourceNodeId: edge.sourceNodeId,
      sourcePortId: edge.sourcePortId,
      targetNodeId: edge.targetNodeId,
      targetPortId: edge.targetPortId,
    },
    replacingEdgeId: edge.id,
  };
}

/** The graph point midway between the source port side and the target port side. */
export function getWorkflowConnectionBridgePosition<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  connection: WorkflowEditorConnectionInput,
) {
  const source = document.nodes.find((node) => node.id === connection.sourceNodeId);
  const target = document.nodes.find((node) => node.id === connection.targetNodeId);
  if (!source || !target) {
    return undefined;
  }
  const sourceSize = getWorkflowEditorRenderedNodeSize(source);
  const targetSize = getWorkflowEditorRenderedNodeSize(target);
  return {
    x: Math.round((source.x + sourceSize.width + target.x) / 2),
    y: Math.round((source.y + sourceSize.height / 2 + target.y + targetSize.height / 2) / 2),
  };
}

/** Labels of the connection's ends (`Node.port`) and their types, for diagnostics. */
export function describeWorkflowConnectionBridgeEnds<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  connection: WorkflowEditorConnectionInput,
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[],
) {
  const context = createWorkflowEditorDocumentContext(
    resolveWorkflowEditorDocumentTypes(document, { typeDefinitions }),
  );
  const sourceNode = context.nodeById.get(connection.sourceNodeId);
  const targetNode = context.nodeById.get(connection.targetNodeId);
  const sourcePort = context.getOutputPort(connection.sourceNodeId, connection.sourcePortId);
  const targetPort = context.getInputPort(connection.targetNodeId, connection.targetPortId);
  return {
    source: `${sourceNode?.label ?? connection.sourceNodeId}.${sourcePort?.label ?? connection.sourcePortId}`,
    target: `${targetNode?.label ?? connection.targetNodeId}.${targetPort?.label ?? connection.targetPortId}`,
    sourceType: formatWorkflowConnectionBridgeType(sourcePort?.type),
    targetType: formatWorkflowConnectionBridgeType(targetPort?.type),
  };
}

/** Says in plain words which types the two ends of a refused connection have. */
export function describeRefusedWorkflowConnectionTypes<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  connection: WorkflowEditorConnectionInput,
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[],
) {
  const { source, sourceType, target, targetType } = describeWorkflowConnectionBridgeEnds(
    document,
    connection,
    typeDefinitions,
  );
  return sourceType && targetType && sourceType !== targetType
    ? `${source} gives ${sourceType}, but ${target} needs ${targetType}.`
    : null;
}

/** The diagnostic when no catalog template converts a refused connection. */
export function describeMissingWorkflowConnectionConversion<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  connection: WorkflowEditorConnectionInput,
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[],
) {
  const { sourceType, targetType } = describeWorkflowConnectionBridgeEnds(
    document,
    connection,
    typeDefinitions,
  );
  return sourceType && targetType
    ? `No registered conversion can connect ${sourceType} to ${targetType} here.`
    : "No registered conversion fits this connection.";
}

function matchWorkflowConnectionBridgeNode<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  request: WorkflowConnectionBridgeRequest,
  node: WorkflowEditorNode<TNodeData>,
  subject: WorkflowConnectionBridgeSubject,
  label: string,
  { typeDefinitions }: WorkflowConnectionBridgeTypeOptions,
): WorkflowConnectionBridgeMatch {
  const match = findWorkflowEditorConnectionBridgePorts(document, request.connection, node, {
    ...(request.replacingEdgeId !== undefined ? { replacingEdgeId: request.replacingEdgeId } : {}),
    ...(typeDefinitions ? { typeDefinitions } : {}),
  });
  const subjectKey =
    subject.type === "template" ? subject.templateId : `node:${encodeURIComponent(subject.nodeId)}`;
  const choices = match.ports.map(({ inputPortId, outputPortId }) => {
    const input = node.inputs?.find((port) => port.id === inputPortId);
    const output = node.outputs?.find((port) => port.id === outputPortId);
    return {
      id: `${subjectKey}:${inputPortId}:${outputPortId}`,
      subject,
      label,
      inputPortId,
      inputLabel: input?.label ?? inputPortId,
      ...describeWorkflowConnectionBridgePortType("inputType", input),
      outputPortId,
      outputLabel: output?.label ?? outputPortId,
      ...describeWorkflowConnectionBridgePortType("outputType", output),
    } satisfies WorkflowConnectionBridgeChoice;
  });
  return choices.length || !match.rejection ? { choices } : { choices, rejection: match.rejection };
}

function describeWorkflowConnectionBridgePortType<TKey extends "inputType" | "outputType">(
  key: TKey,
  port: WorkflowEditorPort | undefined,
): Partial<Record<TKey, string>> {
  const type = formatWorkflowConnectionBridgeType(port?.type);
  return type ? ({ [key]: type } as Record<TKey, string>) : {};
}

/** Moves the listed nodes; returns the same document when none moves. */
export function withWorkflowConnectionBridgeNodePositions<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  positions: WorkflowConnectionBridgePlacement["nodePositions"],
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  if (!positions?.length) {
    return document;
  }
  const byId = new Map(positions.map((position) => [position.id, position]));
  let changed = false;
  const nodes = document.nodes.map((node) => {
    const position = byId.get(node.id);
    if (!position || (position.x === node.x && position.y === node.y)) {
      return node;
    }
    changed = true;
    return { ...node, x: position.x, y: position.y };
  });
  return changed ? { ...document, nodes } : document;
}

function getWorkflowConnectionBridgeTemplates<TNodeData, TEdgeData, TTemplateData>({
  registry,
}: WorkflowConnectionBridgeContext<TNodeData, TEdgeData, TTemplateData>) {
  // The palette's own templates (newest shared revisions only); invalid registry entries are
  // listed disabled in the palette and never create nodes.
  return filterWorkflowWorkbenchPaletteTemplates(
    registry.entries.map((entry) => entry.template),
    "",
  ).filter((template) => registry.getEntry(template)?.valid !== false);
}

function formatWorkflowConnectionBridgeType(type: WorkflowEditorPortType | undefined) {
  if (!type) {
    return undefined;
  }
  try {
    return workflowEditorPortTypeSource(type);
  } catch {
    return undefined;
  }
}
