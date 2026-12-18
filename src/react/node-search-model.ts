import {
  connectWorkflowEditorNodes,
  createWorkflowEditorDocumentContext,
  resolveWorkflowEditorDocumentTypes,
  validateWorkflowEditorConnection,
  type WorkflowEditorConnectionInput,
  type WorkflowEditorDocument,
  type WorkflowEditorNode,
  createWorkflowEditorNodeTemplateRegistry,
  type WorkflowEditorPortType,
  type WorkflowEditorTypeDefinition,
} from "../core";
import { getWorkflowEditorRenderedNodeSize } from "../react-snap";
import {
  matchWorkflowConnectionBridgeTemplate,
  type WorkflowConnectionBridgeChoice,
  type WorkflowConnectionBridgeRequest,
} from "./connection-bridge-model";
import {
  filterWorkflowWorkbenchPaletteTemplates,
  getWorkflowWorkbenchPaletteCategoryPath,
  type WorkflowWorkbenchPaletteItem,
} from "./palette-model";
import { createWorkflowWorkbenchTemplateNode } from "./workbench-model";
import type { WorkflowEditorPoint } from "./workbench-types";

/**
 * The existing port a node search starts from (#255). The created node connects to it through the
 * port the user chose (the first compatible one when none is named): an output origin feeds a new
 * input, an input origin takes a new output.
 */
export type WorkflowNodeSearchOrigin = {
  direction: "input" | "output";
  nodeId: string;
  portId: string;
  /**
   * Horizontal distance, in graph units, between the search position and the created node's
   * connecting side. Defaults to {@link workflowNodeSearchPortGap}, for a search opened at the
   * port itself; a wire released on the canvas uses `0`, so the node starts where the wire ended.
   */
  gap?: number;
};

/** One template the node search offers, with the port it would connect when it has an origin. */
export type WorkflowNodeSearchCandidate<TTemplateData = Record<string, unknown>> = {
  template: WorkflowWorkbenchPaletteItem<TTemplateData>;
  categoryLabel: string;
  /** The template port the new node connects to the origin through. */
  port?: { id: string; label: string; typeLabel?: string };
  /** The port pair the new node is inserted into the search's connection through (#256). */
  bridge?: WorkflowConnectionBridgeChoice;
  /** Set when every port of the right direction is refused; the candidate is shown disabled. */
  disabledReason?: string;
};

/** Horizontal gap between an origin port and a node created beside it, in graph units. */
export const workflowNodeSearchPortGap = 80;

type WorkflowNodeSearchTypeOptions = {
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
};

/**
 * Builds the one document change a node search commits: the node from `template` at `position`
 * (graph coordinates) and, with an origin, its connection through `portId` (or the first
 * compatible port).
 * Returns `null` when an origin is given but no port of the template can legally connect, so a
 * refused candidate never adds an unconnected node.
 */
export function createWorkflowNodeSearchDocument<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  template: WorkflowWorkbenchPaletteItem<TTemplateData>,
  position: WorkflowEditorPoint,
  options: WorkflowNodeSearchTypeOptions & {
    origin?: WorkflowNodeSearchOrigin;
    portId?: string;
  } = {},
): { document: WorkflowEditorDocument<TNodeData, TEdgeData>; nodeId: string } | null {
  const typeOptions = { typeDefinitions: options.typeDefinitions };
  const { node } = createWorkflowNodeSearchNode(document, template, position, options.origin);
  const withNode = { ...document, nodes: [...document.nodes, node] };

  if (!options.origin) {
    return { document: withNode, nodeId: node.id };
  }

  const portId =
    options.portId ??
    findWorkflowNodeSearchPorts(document, node, options.origin, typeOptions).ports[0]?.id;
  if (!portId) {
    return null;
  }

  const connected = connectWorkflowEditorNodes(
    withNode,
    getWorkflowNodeSearchConnection(options.origin, node.id, portId),
    typeOptions,
  );
  return connected === withNode ? null : { document: connected, nodeId: node.id };
}

/**
 * Lists every palette template the node search can create, in palette order; invalid registry
 * entries never appear. With an origin, the template registry's native TypeScript lookup proposes
 * the ports that accept (or produce) the origin's type, and the canonical connection validation
 * confirms each, so payload modes, cardinality and constructor ports are honoured. A template with
 * several compatible ports is listed once per port, so the choice of port is explicit. Templates with a port of the needed direction but no compatible one are listed
 * disabled after the compatible ones; templates without such a port are left out.
 */
export function getWorkflowNodeSearchCandidates<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
>({
  document,
  templates,
  origin,
  connection,
  position,
  typeDefinitions,
}: WorkflowNodeSearchTypeOptions & {
  document: WorkflowEditorDocument<TNodeData, TEdgeData>;
  templates: ReadonlyArray<WorkflowWorkbenchPaletteItem<TTemplateData>>;
  origin?: WorkflowNodeSearchOrigin;
  /**
   * A connection the chosen node is inserted into (#256), such as an edge's **Insert node…**.
   * Candidates are then one per legal input and output pair, from the shared bridge model.
   */
  connection?: WorkflowConnectionBridgeRequest;
  position: WorkflowEditorPoint;
}): Array<WorkflowNodeSearchCandidate<TTemplateData>> {
  const registry = createWorkflowEditorNodeTemplateRegistry(templates, {
    typeDefinitions,
    typeDeclarations: document.typeDeclarations,
  });
  const visible = filterWorkflowWorkbenchPaletteTemplates(templates, "").filter(
    (template) => registry.getEntry(template)?.valid !== false,
  );
  const describe = (template: WorkflowWorkbenchPaletteItem<TTemplateData>) => ({
    template,
    categoryLabel: getWorkflowWorkbenchPaletteCategoryPath(template).join(" / "),
  });

  if (connection) {
    const compatible: Array<WorkflowNodeSearchCandidate<TTemplateData>> = [];
    const incompatible: Array<WorkflowNodeSearchCandidate<TTemplateData>> = [];
    for (const template of visible) {
      // Only templates with both an input and an output can sit inside a connection.
      if (!template.inputs?.length || !template.outputs?.length) {
        continue;
      }
      const match = matchWorkflowConnectionBridgeTemplate(document, connection, template, {
        typeDefinitions,
      });
      for (const bridge of match.choices) {
        compatible.push({ ...describe(template), bridge });
      }
      // Contract refusals explain a disabled candidate; structural ones (cycles) hide it.
      if (
        match.choices.length === 0 &&
        isExplainedWorkflowConnectionRejection(match.rejection?.reason)
      ) {
        incompatible.push({
          ...describe(template),
          disabledReason: match.rejection?.message ?? "Its ports do not fit this connection",
        });
      }
    }
    return [...compatible, ...incompatible];
  }

  if (!origin) {
    return visible.map(describe);
  }

  const resolved = resolveWorkflowEditorDocumentTypes(document, { typeDefinitions });
  const context = createWorkflowEditorDocumentContext(resolved);
  const originPort =
    origin.direction === "output"
      ? context.getOutputPort(origin.nodeId, origin.portId)
      : context.getInputPort(origin.nodeId, origin.portId);
  if (!originPort) {
    return [];
  }

  const compatiblePortIds = new Map<unknown, string[]>();
  for (const { template, portId } of origin.direction === "output"
    ? registry.findTemplatesAcceptingOutput(originPort.type)
    : registry.findTemplatesProducingInput(originPort.type)) {
    compatiblePortIds.set(template, [...(compatiblePortIds.get(template) ?? []), portId]);
  }
  const originTypeLabel = formatWorkflowPortTypeLabel(originPort.type);
  const incompatibleReason =
    origin.direction === "output"
      ? `No input accepts ${originTypeLabel ?? "this output"}`
      : `No output matches ${originTypeLabel ?? "this input"}`;
  const compatible: Array<WorkflowNodeSearchCandidate<TTemplateData>> = [];
  const incompatible: Array<WorkflowNodeSearchCandidate<TTemplateData>> = [];

  for (const template of visible) {
    if (getWorkflowNodeSearchTemplatePorts(template, origin).length === 0) {
      continue;
    }
    const portIds = compatiblePortIds.get(template);
    if (!portIds) {
      incompatible.push({ ...describe(template), disabledReason: incompatibleReason });
      continue;
    }
    const { node } = createWorkflowNodeSearchNode(document, template, position, origin);
    const match = findWorkflowNodeSearchPorts(document, node, origin, { typeDefinitions }, portIds);
    // Several compatible ports are listed one per port, so the user picks the port explicitly.
    for (const port of match.ports) {
      const typeLabel = formatWorkflowPortTypeLabel(port.type);
      compatible.push({
        ...describe(template),
        port: { id: port.id, label: port.label, ...(typeLabel ? { typeLabel } : {}) },
      });
    }
    if (match.ports.length === 0) {
      incompatible.push({
        ...describe(template),
        disabledReason: match.reason ?? incompatibleReason,
      });
    }
  }

  return [...compatible, ...incompatible];
}

/**
 * Narrows candidates to a query with the palette's own search text, ranking label prefix matches
 * before other label matches and those before category, kind or description matches.
 */
export function filterWorkflowNodeSearchCandidates<TTemplateData>(
  candidates: ReadonlyArray<WorkflowNodeSearchCandidate<TTemplateData>>,
  query: string,
): Array<WorkflowNodeSearchCandidate<TTemplateData>> {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return [...candidates];
  }

  const matching = new Set(
    filterWorkflowWorkbenchPaletteTemplates(
      candidates.map((candidate) => candidate.template),
      normalized,
    ),
  );
  const rank = (candidate: WorkflowNodeSearchCandidate<TTemplateData>) => {
    const label = candidate.template.label.toLowerCase();
    return label.startsWith(normalized) ? 0 : label.includes(normalized) ? 1 : 2;
  };

  return candidates
    .filter(
      (candidate) =>
        matching.has(candidate.template) ||
        candidate.port?.label.toLowerCase().includes(normalized) ||
        candidate.port?.typeLabel?.toLowerCase().includes(normalized) ||
        candidate.bridge?.inputLabel.toLowerCase().includes(normalized) ||
        candidate.bridge?.outputLabel.toLowerCase().includes(normalized),
    )
    .map((candidate, index) => ({
      candidate,
      index,
      rank: rank(candidate) + (candidate.disabledReason ? 3 : 0),
    }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map(({ candidate }) => candidate);
}

function createWorkflowNodeSearchNode<TNodeData extends Record<string, unknown>, TTemplateData>(
  document: WorkflowEditorDocument<TNodeData, Record<string, unknown>>,
  template: WorkflowWorkbenchPaletteItem<TTemplateData>,
  position: WorkflowEditorPoint,
  origin: WorkflowNodeSearchOrigin | undefined,
) {
  if (!origin) {
    return createWorkflowWorkbenchTemplateNode(document.nodes, template, position, {
      centerOnPosition: true,
    });
  }

  // Beside the origin: right of an output, left of an input, vertically centred on the cursor.
  const created = createWorkflowWorkbenchTemplateNode(document.nodes, template, position);
  const size = getWorkflowEditorRenderedNodeSize(created.node);
  const gap = origin.gap ?? workflowNodeSearchPortGap;
  created.node.x = Math.round(
    origin.direction === "output" ? position.x + gap : position.x - gap - size.width,
  );
  created.node.y = Math.round(position.y - size.height / 2);
  return created;
}

function getWorkflowNodeSearchTemplatePorts<TTemplateData>(
  template: WorkflowWorkbenchPaletteItem<TTemplateData>,
  origin: WorkflowNodeSearchOrigin,
) {
  return (origin.direction === "output" ? template.inputs : template.outputs) ?? [];
}

function findWorkflowNodeSearchPorts<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  node: WorkflowEditorNode<TNodeData>,
  origin: WorkflowNodeSearchOrigin,
  options: WorkflowNodeSearchTypeOptions,
  /** Ports to try, in order; defaults to every port of the needed direction. */
  portIds?: readonly string[],
): {
  ports: Array<{ id: string; label: string; type: WorkflowEditorPortType }>;
  reason?: string;
} {
  const withNode = { ...document, nodes: [...document.nodes, node] };
  const directionPorts = (origin.direction === "output" ? node.inputs : node.outputs) ?? [];
  const ports = portIds
    ? portIds.flatMap((portId) => directionPorts.filter((port) => port.id === portId))
    : directionPorts;
  let reason: string | undefined;
  const valid: Array<{ id: string; label: string; type: WorkflowEditorPortType }> = [];

  for (const port of ports) {
    const validity = validateWorkflowEditorConnection(
      withNode,
      getWorkflowNodeSearchConnection(origin, node.id, port.id),
      options,
    );
    if (validity.valid) {
      valid.push(port);
      continue;
    }
    reason ??= isExplainedWorkflowConnectionRejection(validity.reason)
      ? (validity.message ?? "Incompatible port types")
      : undefined;
  }

  return reason ? { ports: valid, reason } : { ports: valid };
}

function getWorkflowNodeSearchConnection(
  origin: WorkflowNodeSearchOrigin,
  nodeId: string,
  portId: string,
): WorkflowEditorConnectionInput {
  return origin.direction === "output"
    ? {
        sourceNodeId: origin.nodeId,
        sourcePortId: origin.portId,
        targetNodeId: nodeId,
        targetPortId: portId,
      }
    : {
        sourceNodeId: nodeId,
        sourcePortId: portId,
        targetNodeId: origin.nodeId,
        targetPortId: origin.portId,
      };
}

/** Contract rejections explain a disabled candidate; structural ones hide it (as the port menu). */
export function isExplainedWorkflowConnectionRejection(
  reason: ReturnType<typeof validateWorkflowEditorConnection>["reason"],
) {
  return (
    reason === "type-mismatch" ||
    reason === "payload-mode-mismatch" ||
    reason === "media-type-mismatch" ||
    reason === "target-cardinality" ||
    reason === "source-cardinality"
  );
}

export function formatWorkflowPortTypeLabel(type: unknown) {
  if (!type || typeof type !== "object" || !("kind" in type)) {
    return undefined;
  }
  if ((type as { kind?: unknown }).kind === "typescript") {
    return "source" in type && typeof type.source === "string" ? type.source : undefined;
  }
  const kind = (type as { kind?: unknown }).kind;
  return typeof kind === "string" ? kind : undefined;
}
