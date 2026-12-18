import type {
  WorkflowExecutionArtifact,
  WorkflowExecutionEdgeSnapshot,
  WorkflowExecutionEvidence,
  WorkflowExecutionNodeState,
  WorkflowExecutionPortValue,
  WorkflowExecutionPortValues,
  WorkflowExecutionSnapshot,
} from "./core-execution";
import {
  diffWorkflowEditorDocuments,
  isWorkflowEditorSecretLikePath,
  workflowEditorDiffRedacted,
} from "./core-diff";
import { createWorkflowEditorTypeResolver } from "./core-type-resolver";
import type {
  WorkflowEditorDocument,
  WorkflowEditorEdge,
  WorkflowEditorPortType,
  WorkflowEditorTypeDefinition,
} from "./core-types";
import {
  classifyWorkflowEditorRunValue,
  isWorkflowExecutionArtifact,
  type WorkflowEditorRunValue,
} from "./core-workflow-outputs";

/**
 * Connection values of a run (#258): what each node output port produced, bounded and JSON-safe,
 * and what flowed through one Connection, with its lineage and whether the design changed since.
 * The editor executes nothing; hosts report the values (Workflow Runner's `node.succeeded`
 * events, served by Workflow Engine's run results).
 */

/** JSON values above this length are kept only as a bounded preview. */
export const workflowExecutionMaxPortValueLength = 64_000;
/** Length of the preview kept of a value above the limit. */
export const workflowExecutionPortValuePreviewLength = 4_000;

/** Options of `createWorkflowExecutionPortValues` and `boundWorkflowExecutionPortValue`. */
export type WorkflowExecutionPortValueOptions = {
  /** JSON length above which only a preview is kept. Defaults to 64,000 characters. */
  maxValueLength?: number;
  /** Length of that preview. Defaults to 4,000 characters. */
  previewLength?: number;
  /**
   * Whether a value is withheld, by path: the port id, or `portId.key.nested` for a field inside
   * it. Defaults to secret-like names (`isWorkflowEditorSecretLikePath`, as the document diff).
   */
  redact?: (path: string) => boolean;
  /**
   * Artifacts the host retained from the run. A binary summary at a port whose bytes the host
   * retained (same producing node, port and attempt) is replaced by the artifact reference.
   */
  artifacts?: readonly WorkflowExecutionArtifact[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Replaces secret-like fields with `[redacted]`; artifact references are metadata and kept. */
function redactFields(
  value: unknown,
  path: string,
  redact: (path: string) => boolean,
  seen: Set<object>,
): unknown {
  if (typeof value !== "object" || value === null || isWorkflowExecutionArtifact(value)) {
    return value;
  }
  if (seen.has(value)) return value;
  seen.add(value);
  const result = Array.isArray(value)
    ? value.map((item, index) => redactFields(item, `${path}[${index}]`, redact, seen))
    : isRecord(value) && !ArrayBuffer.isView(value)
      ? Object.fromEntries(
          Object.entries(value).map(([key, item]) => [
            key,
            redact(`${path}.${key}`)
              ? workflowEditorDiffRedacted
              : redactFields(item, `${path}.${key}`, redact, seen),
          ]),
        )
      : value;
  seen.delete(value);
  return result;
}

/**
 * Bounds one reported port value: secret-like values are withheld, values that are not JSON-safe
 * are reported as unavailable, and values above the length limit keep only a preview of their
 * JSON text. Artifact references, binary and stream summaries are kept as they are.
 */
export function boundWorkflowExecutionPortValue(
  portId: string,
  value: unknown,
  options: Omit<WorkflowExecutionPortValueOptions, "artifacts"> = {},
): WorkflowExecutionPortValue {
  const redact = options.redact ?? isWorkflowEditorSecretLikePath;
  if (redact(portId)) {
    return { state: "redacted", reason: "The port's name looks like a secret." };
  }
  if (value instanceof Uint8Array || value instanceof ArrayBuffer) {
    // Runner summarizes bytes in events; never keep them in a snapshot.
    return { state: "value", value: { payload: "binary", byteLength: value.byteLength } };
  }
  const redacted = redactFields(value, portId, redact, new Set());
  let text: string | undefined;
  try {
    text = JSON.stringify(redacted);
  } catch {
    text = undefined;
  }
  if (text === undefined) {
    return { state: "unavailable", reason: "The value is not JSON-safe, so it is not shown." };
  }
  const maxLength = options.maxValueLength ?? workflowExecutionMaxPortValueLength;
  if (text.length > maxLength) {
    return {
      state: "truncated",
      preview: text.slice(0, options.previewLength ?? workflowExecutionPortValuePreviewLength),
      length: text.length,
    };
  }
  // A JSON round trip drops anything JSON cannot carry (functions, undefined fields, prototypes).
  return { state: "value", value: JSON.parse(text) as unknown };
}

type SucceededEvent = {
  type: "node.succeeded";
  nodeId: string;
  attempt?: number;
  timestamp?: string;
  outputs?: Record<string, unknown>;
};

function isSucceededEvent(event: unknown): event is SucceededEvent {
  return (
    isRecord(event) &&
    event.type === "node.succeeded" &&
    typeof event.nodeId === "string" &&
    (event.outputs === undefined || isRecord(event.outputs))
  );
}

/**
 * The bounded output port values of a run from Workflow Runner lifecycle events: each node's last
 * `node.succeeded` outputs, keyed by node and port. Retained artifacts replace the runner's binary
 * summaries of the same port and attempt.
 */
export function createWorkflowExecutionPortValues(
  events: readonly unknown[],
  options: WorkflowExecutionPortValueOptions = {},
): WorkflowExecutionPortValues {
  const values: Record<string, Record<string, WorkflowExecutionPortValue>> = {};
  for (const event of events) {
    if (!isSucceededEvent(event)) continue;
    const attempt = typeof event.attempt === "number" ? event.attempt : undefined;
    const meta = {
      ...(attempt === undefined ? {} : { attempt }),
      ...(typeof event.timestamp === "string" ? { producedAt: event.timestamp } : {}),
    };
    values[event.nodeId] = Object.fromEntries(
      Object.entries(event.outputs ?? {}).map(([portId, value]) => {
        const artifact = isRecord(value)
          ? options.artifacts?.find(
              (candidate) =>
                candidate.provenance.nodeId === event.nodeId &&
                candidate.provenance.portId === portId &&
                (candidate.provenance.attempt === undefined ||
                  attempt === undefined ||
                  candidate.provenance.attempt === attempt),
            )
          : undefined;
        const bounded =
          artifact && isRecord(value) && value.payload === "binary"
            ? ({ state: "value", value: artifact } as const)
            : boundWorkflowExecutionPortValue(portId, value, options);
        return [portId, { ...bounded, ...meta }];
      }),
    );
  }
  return values;
}

/** One end of a Connection in the shown document, with its node's state in the run. */
export type WorkflowEditorRunEndpoint = {
  nodeId: string;
  portId: string;
  /** Node label, or its id. */
  nodeLabel: string;
  /** Port label, or its id. */
  portLabel: string;
  type?: WorkflowEditorPortType;
  /** The node's state in the run; absent when the run has no entry for it. */
  state?: WorkflowExecutionNodeState;
  attempt?: number;
  errorSummary?: string;
};

/**
 * What the run reported for a Connection: `value` when a value is shown (also a file, or bytes or
 * a stream the host kept nothing of), otherwise why there is none.
 */
export type WorkflowEditorEdgeRunValueAvailability =
  | "value"
  | "truncated"
  | "redacted"
  | "unavailable"
  | "not-run"
  | "running"
  | "waiting"
  | "failed"
  | "skipped"
  | "cancelled";

/** The value that flowed through one Connection in a run, with its lineage (#258). */
export type WorkflowEditorEdgeRunValue = {
  edgeId: string;
  runId: string;
  mode?: WorkflowExecutionSnapshot["mode"];
  evidence?: WorkflowExecutionEvidence;
  availability: WorkflowEditorEdgeRunValueAvailability;
  /** Why no value is shown, or what the host said about it. */
  message?: string;
  /** Set when the shown design changed since the run, so the value is not current. */
  stale?: string;
  source: WorkflowEditorRunEndpoint;
  target: WorkflowEditorRunEndpoint & {
    /** Connections into the target port, this one included (fan-in when above one). */
    fanIn: number;
  };
  /** Present for `value`: the classified value, type-checked against the source port. */
  value?: WorkflowEditorRunValue;
  /** Present for `truncated`: the start of the value's JSON text and its full length. */
  preview?: { text: string; length: number };
  attempt?: number;
  producedAt?: string;
  /** The run's data-flow state of this Connection, when the host reported one. */
  edge?: WorkflowExecutionEdgeSnapshot;
  /** Every Connection from the same source port: where the value (or file) was delivered. */
  consumers: Array<WorkflowEditorRunEndpoint & { edgeId: string }>;
};

/** Node and port changes that cannot change what a node produces. */
const presentationFields = new Set([
  "label",
  "description",
  "eyebrow",
  "status",
  "tone",
  "variant",
  "minimized",
  "tags",
  "category",
  "categoryPath",
  "packageLabel",
  "color",
  "parentId",
  "order",
  "x",
  "y",
]);

function edgeKey(
  edge: Pick<WorkflowEditorEdge, "sourceNodeId" | "sourcePortId" | "targetNodeId" | "targetPortId">,
) {
  return `${edge.sourceNodeId}\u0000${edge.sourcePortId}\u0000${edge.targetNodeId}\u0000${edge.targetPortId}`;
}

/**
 * Compares the document a run executed with the shown one. `staleReason(edge)` says why a
 * Connection's value is no longer current: the Connection did not exist in the run, or its source
 * node or a node upstream of it changed (presentation such as labels and positions excluded), or
 * a Connection upstream was added, removed or rewired.
 */
export function createWorkflowExecutionRevisionCheck(
  runDocument: WorkflowEditorDocument<unknown, unknown> | undefined,
  document: WorkflowEditorDocument<unknown, unknown>,
): { staleReason(edge: WorkflowEditorEdge<unknown>): string | undefined } {
  if (!runDocument || runDocument === document) return { staleReason: () => undefined };
  const diff = diffWorkflowEditorDocuments(runDocument, document, {
    positions: "ignore",
    redact: () => false,
  });
  const changedNodes = new Set<string>();
  for (const entry of diff.entries) {
    if ((entry.entity !== "node" && entry.entity !== "port") || !entry.nodeId) continue;
    const semantic =
      entry.change !== "changed" ||
      entry.fields.some((field) => !presentationFields.has(field.path.split(/[.[]/u)[0]!));
    if (semantic) changedNodes.add(entry.nodeId);
  }
  const runEdges = new Set(runDocument.edges.map(edgeKey));
  const incoming = (edges: ReadonlyArray<WorkflowEditorEdge<unknown>>, nodeId: string) =>
    edges
      .filter((edge) => edge.targetNodeId === nodeId)
      .map(edgeKey)
      .sort()
      .join("\n");
  const label = (nodeId: string) =>
    document.nodes.find((node) => node.id === nodeId)?.label || nodeId;
  return {
    staleReason(edge) {
      if (!runEdges.has(edgeKey(edge))) {
        return "This connection was not part of the run's design.";
      }
      // Walk upstream from the source node in the shown design.
      const queue = [edge.sourceNodeId];
      const visited = new Set<string>();
      while (queue.length) {
        const nodeId = queue.shift()!;
        if (visited.has(nodeId)) continue;
        visited.add(nodeId);
        if (changedNodes.has(nodeId)) {
          return nodeId === edge.sourceNodeId
            ? `${label(nodeId)} changed since this run.`
            : `${label(nodeId)}, upstream of this connection, changed since this run.`;
        }
        if (incoming(document.edges, nodeId) !== incoming(runDocument.edges, nodeId)) {
          return `The connections into ${label(nodeId)} changed since this run.`;
        }
        for (const upstream of document.edges) {
          if (upstream.targetNodeId === nodeId) queue.push(upstream.sourceNodeId);
        }
      }
      return undefined;
    },
  };
}

function endpoint(
  document: WorkflowEditorDocument<unknown, unknown>,
  execution: WorkflowExecutionSnapshot,
  nodeId: string,
  portId: string,
  direction: "inputs" | "outputs",
): WorkflowEditorRunEndpoint {
  const node = document.nodes.find((candidate) => candidate.id === nodeId);
  const port = node?.[direction]?.find((candidate) => candidate.id === portId);
  const snapshot = execution.nodes[nodeId];
  return {
    nodeId,
    portId,
    nodeLabel: node?.label || nodeId,
    portLabel: port?.label || portId,
    ...(port?.type ? { type: port.type } : {}),
    ...(snapshot ? { state: snapshot.state } : {}),
    ...(snapshot?.attempt === undefined ? {} : { attempt: snapshot.attempt }),
    ...(snapshot?.errorSummary ? { errorSummary: snapshot.errorSummary } : {}),
  };
}

const settledRunStates = new Set(["succeeded", "failed", "cancelled", "interrupted"]);

/**
 * The value that flowed through `edge` in `execution`: its source port's reported value, checked
 * against the source port's type, or why there is none (the source has not run, is running or
 * waiting, failed, was skipped or cancelled, or the host reported no value). `runDocument` (the
 * snapshot's, or the one the workbench showed when the run arrived) marks values stale where the
 * design changed since. Nothing here changes the document.
 */
export function getWorkflowEditorEdgeRunValue(
  document: WorkflowEditorDocument<unknown, unknown>,
  execution: WorkflowExecutionSnapshot,
  edge: WorkflowEditorEdge<unknown>,
  options: {
    typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
    /** Overrides `execution.runDocument`. */
    runDocument?: WorkflowEditorDocument<unknown, unknown>;
    /** A prepared check for repeated calls on the same documents. */
    revision?: ReturnType<typeof createWorkflowExecutionRevisionCheck>;
  } = {},
): WorkflowEditorEdgeRunValue {
  const source = endpoint(document, execution, edge.sourceNodeId, edge.sourcePortId, "outputs");
  const target = endpoint(document, execution, edge.targetNodeId, edge.targetPortId, "inputs");
  const fanIn = document.edges.filter(
    (candidate) =>
      candidate.targetNodeId === edge.targetNodeId && candidate.targetPortId === edge.targetPortId,
  ).length;
  const consumers = document.edges
    .filter(
      (candidate) =>
        candidate.sourceNodeId === edge.sourceNodeId &&
        candidate.sourcePortId === edge.sourcePortId,
    )
    .map((candidate) => ({
      edgeId: candidate.id,
      ...endpoint(document, execution, candidate.targetNodeId, candidate.targetPortId, "inputs"),
    }));
  const revision =
    options.revision ??
    createWorkflowExecutionRevisionCheck(options.runDocument ?? execution.runDocument, document);
  const stale = revision.staleReason(edge);
  const edgeSnapshot = execution.edges?.[edge.id];
  const base = {
    edgeId: edge.id,
    runId: execution.runId,
    ...(execution.mode ? { mode: execution.mode } : {}),
    ...(execution.evidence ? { evidence: execution.evidence } : {}),
    ...(stale ? { stale } : {}),
    source,
    target: { ...target, fanIn },
    consumers,
    ...(edgeSnapshot ? { edge: edgeSnapshot } : {}),
  };

  const reported = execution.portValues?.[edge.sourceNodeId]?.[edge.sourcePortId];
  const meta = {
    ...(reported?.attempt === undefined ? {} : { attempt: reported.attempt }),
    ...(reported?.producedAt ? { producedAt: reported.producedAt } : {}),
  };
  const state = source.state;
  if (state === "failed") {
    return {
      ...base,
      availability: "failed",
      message: source.errorSummary
        ? `${source.nodeLabel} failed: ${source.errorSummary}`
        : `${source.nodeLabel} failed, so nothing flowed through this connection.`,
    };
  }
  if (state === "skipped" || state === "cancelled") {
    return {
      ...base,
      availability: state === "skipped" ? "skipped" : "cancelled",
      message: `${source.nodeLabel} was ${state}, so nothing flowed through this connection.`,
    };
  }
  if (state === "running" || state === "queued" || state === "waiting") {
    return {
      ...base,
      availability: state === "waiting" ? "waiting" : state === "running" ? "running" : "not-run",
      message:
        state === "queued"
          ? `${source.nodeLabel} has not run yet in this run.`
          : `${source.nodeLabel} is ${state === "waiting" ? "waiting" : "running"}; its value appears when the host reports it.`,
    };
  }
  if (!reported) {
    if (!state) {
      return {
        ...base,
        availability: "not-run",
        message:
          execution.state && settledRunStates.has(execution.state)
            ? `${source.nodeLabel} did not run in this run.`
            : `${source.nodeLabel} has not run yet in this run.`,
      };
    }
    return {
      ...base,
      availability: "unavailable",
      message: execution.portValues
        ? `The host reported no value for ${source.portLabel}.`
        : execution.mode === "live"
          ? "Connection values appear when the host reports this run's results."
          : "The host reported no connection values for this run.",
    };
  }
  if (reported.state === "redacted") {
    return {
      ...base,
      ...meta,
      availability: "redacted",
      message: `The host withheld this value.${reported.reason ? ` ${reported.reason}` : ""}`,
    };
  }
  if (reported.state === "unavailable") {
    return { ...base, ...meta, availability: "unavailable", message: reported.reason };
  }
  if (reported.state === "truncated") {
    return {
      ...base,
      ...meta,
      availability: "truncated",
      message: `The value is ${reported.length.toLocaleString("en-US")} characters of JSON; only its start is shown.`,
      preview: { text: reported.preview, length: reported.length },
    };
  }
  const resolver = createWorkflowEditorTypeResolver(
    options.typeDefinitions,
    document.typeDeclarations,
  );
  const sourcePort = document.nodes
    .find((node) => node.id === edge.sourceNodeId)
    ?.outputs?.find((port) => port.id === edge.sourcePortId);
  return {
    ...base,
    ...meta,
    availability: "value",
    value: classifyWorkflowEditorRunValue(resolver, reported.value, sourcePort),
  };
}
