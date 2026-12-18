import {
  bridgeWorkflowEditorConnection,
  createWorkflowEditorDocumentContext,
  findWorkflowEditorConnectionBridges,
  resolveWorkflowEditorDocumentTypes,
  workflowEditorPortTypeSource,
  type WorkflowEditorConnectionBridgeResult,
  type WorkflowEditorConnectionInput,
  type WorkflowEditorDocument,
  type WorkflowEditorNodeTemplateRegistry,
  type WorkflowEditorPortType,
  type WorkflowEditorSelectionState,
  type WorkflowEditorTypeDefinition,
} from "../core";
import { getWorkflowEditorRenderedNodeSize } from "../react-snap";
import {
  filterWorkflowWorkbenchPaletteTemplates,
  type WorkflowWorkbenchPaletteItem,
} from "./palette-model";
import { createWorkflowWorkbenchTemplateNode } from "./workbench-model";

/**
 * A connection a node can be placed into (#256): an existing edge to split
 * (`replacingEdgeId` set), or a refused connection that needs an explicit conversion.
 */
export type WorkflowConnectionBridgeRequest = {
  connection: WorkflowEditorConnectionInput;
  /** The existing edge the inserted node replaces. */
  replacingEdgeId?: string;
};

/** One explicit choice: a catalog template and the port pair it bridges the connection through. */
export type WorkflowConnectionBridgeChoice = {
  /** Stable within one request: template id and both port ids. */
  id: string;
  templateId: string;
  templateLabel: string;
  inputPortId: string;
  inputLabel: string;
  inputType?: string;
  outputPortId: string;
  outputLabel: string;
  outputType?: string;
};

/**
 * Finds and applies connection bridges for one workbench state. The inspector's edge section and
 * the conversion offer after a refused connection both use it, so the choices offered and the
 * edit committed are the same wherever a bridge starts.
 */
export type WorkflowWorkbenchConnectionBridges = {
  /** Every catalog template that fits both ends, one choice per legal port pair. */
  find(request: WorkflowConnectionBridgeRequest): WorkflowConnectionBridgeChoice[];
  /** Commits the choice as one undoable edit; false when it no longer fits. */
  apply(request: WorkflowConnectionBridgeRequest, choice: WorkflowConnectionBridgeChoice): boolean;
};

type WorkflowConnectionBridgeContext<TNodeData, TEdgeData, TTemplateData> = {
  document: WorkflowEditorDocument<TNodeData, TEdgeData>;
  /** The editor catalog; its valid palette templates are the only bridge candidates. */
  registry: WorkflowEditorNodeTemplateRegistry<TTemplateData>;
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
};

/**
 * Lists the bridge choices for a request. Only templates the registry accepts and the palette
 * shows are considered; each is instantiated as the editor would create it and both legs are
 * checked by the canonical connection validator (see `findWorkflowEditorConnectionBridges`).
 */
export function getWorkflowConnectionBridgeChoices<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
>(
  context: WorkflowConnectionBridgeContext<TNodeData, TEdgeData, TTemplateData>,
  request: WorkflowConnectionBridgeRequest,
): WorkflowConnectionBridgeChoice[] {
  const { document, typeDefinitions } = context;
  const templates = getWorkflowConnectionBridgeTemplates(context);
  const candidates = findWorkflowEditorConnectionBridges(document, request.connection, templates, {
    createNode: (template, current) =>
      createWorkflowWorkbenchTemplateNode(
        current.nodes,
        template as WorkflowWorkbenchPaletteItem<TTemplateData>,
      ).node,
    ...(request.replacingEdgeId !== undefined ? { replacingEdgeId: request.replacingEdgeId } : {}),
    ...(typeDefinitions ? { typeDefinitions } : {}),
  });

  return candidates.map(({ template, inputPortId, outputPortId }) => {
    const input = template.inputs?.find((port) => port.id === inputPortId);
    const output = template.outputs?.find((port) => port.id === outputPortId);
    const inputType = formatWorkflowConnectionBridgeType(input?.type);
    const outputType = formatWorkflowConnectionBridgeType(output?.type);
    const choice: WorkflowConnectionBridgeChoice = {
      id: `${template.id}:${inputPortId}:${outputPortId}`,
      templateId: template.id,
      templateLabel: template.label,
      inputPortId,
      inputLabel: input?.label ?? inputPortId,
      outputPortId,
      outputLabel: output?.label ?? outputPortId,
    };
    if (inputType) {
      choice.inputType = inputType;
    }
    if (outputType) {
      choice.outputType = outputType;
    }
    return choice;
  });
}

/**
 * Builds the one document change for a choice: the node from the choice's template, centred
 * between the connection's ends, connected on both sides (and the split edge removed). Returns
 * `null` when the template is gone or either leg is refused.
 */
export function createWorkflowConnectionBridgeDocument<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
>(
  context: WorkflowConnectionBridgeContext<TNodeData, TEdgeData, TTemplateData>,
  request: WorkflowConnectionBridgeRequest,
  choice: WorkflowConnectionBridgeChoice,
): WorkflowEditorConnectionBridgeResult<TNodeData, TEdgeData> | null {
  const { document, typeDefinitions } = context;
  const template = getWorkflowConnectionBridgeTemplates(context).find(
    (candidate) => candidate.id === choice.templateId,
  );
  if (!template) {
    return null;
  }
  const { node } = createWorkflowWorkbenchTemplateNode<TNodeData, TTemplateData>(
    document.nodes,
    template,
    getWorkflowConnectionBridgePosition(document, request.connection),
    { centerOnPosition: true },
  );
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
    apply: (request, choice) => {
      if (context.readOnly) {
        return false;
      }
      const result = createWorkflowConnectionBridgeDocument(context, request, choice);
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
