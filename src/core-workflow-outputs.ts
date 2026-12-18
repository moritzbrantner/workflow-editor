import type { WorkflowExecutionArtifact } from "./core-execution";
import { mediaTypesMatch } from "./core-payload";
import {
  createWorkflowEditorTypeResolver,
  type WorkflowEditorTypeResolver,
} from "./core-type-resolver";
import { workflowEditorPortTypeSource } from "./core-type-source";
import type {
  WorkflowEditorDocument,
  WorkflowEditorPort,
  WorkflowEditorPortPayload,
  WorkflowEditorPortType,
  WorkflowEditorTypeDefinition,
} from "./core-types";

/**
 * Typed workflow outputs (Decision Atlas 5.15, #102). A Workflow Document's outputs are the input
 * ports of its `control.end` nodes, the same interface a Workflow Reference uses (#95): the port id
 * is the output name, its type the TypeScript type and `payload.mediaType` the expected media of a
 * file output.
 */
export type WorkflowEditorOutputDeclaration = {
  id: string;
  label: string;
  type: WorkflowEditorPortType;
  optional: boolean;
  payload?: WorkflowEditorPortPayload;
  /** Where the output is declared, for source-linked diagnostics. */
  nodeId: string;
};

/** The document's named outputs, in End node and port order. */
export function getWorkflowEditorOutputDeclarations(
  document: WorkflowEditorDocument<unknown, unknown>,
): WorkflowEditorOutputDeclaration[] {
  return document.nodes
    .filter((node) => node.kind === "control.end")
    .flatMap((node) =>
      (node.inputs ?? []).map((port) => ({
        id: port.id,
        label: port.label ?? port.id,
        type: port.type,
        optional: port.optional === true,
        ...(port.payload ? { payload: port.payload } : {}),
        nodeId: node.id,
      })),
    );
}

const outputIdPattern = /^[A-Za-z_$][\w$]*$/u;

/**
 * Why a new output cannot be declared, or `undefined` when it can: the document needs an End node,
 * the name must be an identifier that is not yet an output, and the type must resolve.
 */
export function validateWorkflowEditorOutputDraft(
  document: WorkflowEditorDocument<unknown, unknown>,
  draft: { id: string; type: WorkflowEditorPortType },
  options: { typeDefinitions?: readonly WorkflowEditorTypeDefinition[] } = {},
): string | undefined {
  if (!document.nodes.some((node) => node.kind === "control.end")) {
    return "Add an End node to declare workflow outputs.";
  }
  if (!outputIdPattern.test(draft.id)) {
    return "Use a name made of letters, digits, _ or $ that does not start with a digit.";
  }
  if (getWorkflowEditorOutputDeclarations(document).some((output) => output.id === draft.id)) {
    return `"${draft.id}" is already an output.`;
  }
  const [error] = createWorkflowEditorTypeResolver(
    options.typeDefinitions,
    document.typeDeclarations,
  ).findResolutionErrors(draft.type);
  return error;
}

/**
 * Declares a named output as a new input port of the document's first End node. An unconnected
 * placeholder `in` port is replaced, because the runner treats a connected `in` port as the single
 * unnamed result. Validate with `validateWorkflowEditorOutputDraft` first.
 */
export function addWorkflowEditorOutput<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  output: { id: string; label?: string; type: WorkflowEditorPortType },
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  const end = document.nodes.find((node) => node.kind === "control.end");
  if (!end) return document;
  const placeholderConnected = document.edges.some(
    (edge) => edge.targetNodeId === end.id && edge.targetPortId === "in",
  );
  const inputs = (end.inputs ?? []).filter((port) => port.id !== "in" || placeholderConnected);
  const port: WorkflowEditorPort = {
    id: output.id,
    label: output.label ?? output.id,
    type: output.type,
  };
  return {
    ...document,
    nodes: document.nodes.map((node) =>
      node.id === end.id ? { ...node, inputs: [...inputs, port] } : node,
    ),
  };
}

/** Removes a declared output and the connections into it. */
export function removeWorkflowEditorOutput<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  output: { id: string; nodeId: string },
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  return {
    ...document,
    nodes: document.nodes.map((node) =>
      node.id === output.nodeId
        ? { ...node, inputs: (node.inputs ?? []).filter((port) => port.id !== output.id) }
        : node,
    ),
    edges: document.edges.filter(
      (edge) => !(edge.targetNodeId === output.nodeId && edge.targetPortId === output.id),
    ),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether a host-supplied value is a JSON-safe artifact reference (`WorkflowExecutionArtifact`). */
export function isWorkflowExecutionArtifact(value: unknown): value is WorkflowExecutionArtifact {
  if (!isRecord(value) || value.kind !== "artifact") return false;
  const { artifactId, mediaType, byteLength, sha256, name, provenance } = value;
  return (
    typeof artifactId === "string" &&
    artifactId !== "" &&
    typeof mediaType === "string" &&
    typeof byteLength === "number" &&
    Number.isSafeInteger(byteLength) &&
    byteLength >= 0 &&
    (sha256 === undefined || typeof sha256 === "string") &&
    (name === undefined || typeof name === "string") &&
    isRecord(provenance) &&
    typeof provenance.runId === "string" &&
    typeof provenance.nodeId === "string" &&
    typeof provenance.portId === "string"
  );
}

/** Values above this JSON size are shown but not type-checked, to keep the checker responsive. */
const maxCheckedValueLength = 64_000;

/** `unchecked` values are too large to check, or have no declared type. */
export type WorkflowEditorValueTypeCheck = "match" | "mismatch" | "unchecked";

/** Checks a JSON value against a port type with the editor's TypeScript checker. */
export function checkWorkflowEditorValueType(
  resolver: WorkflowEditorTypeResolver,
  value: unknown,
  type: WorkflowEditorPortType,
  maxLength = maxCheckedValueLength,
): WorkflowEditorValueTypeCheck {
  let literal: string | undefined;
  try {
    literal = JSON.stringify(value);
  } catch {
    literal = undefined;
  }
  if (literal === undefined) return "mismatch";
  if (literal.length > maxLength) return "unchecked";
  return resolver.isAssignable({ kind: "typescript", source: literal }, type)
    ? "match"
    : "mismatch";
}

/**
 * Why an artifact reference cannot satisfy a port, or `undefined` when it can. The media type must
 * match the port's declared `payload.mediaType`, and the port's TypeScript type must accept either
 * the reference itself or its bytes (`Uint8Array`), which the host resolves from the reference.
 */
export function findWorkflowEditorArtifactPortMismatch(
  resolver: WorkflowEditorTypeResolver,
  artifact: WorkflowExecutionArtifact,
  port: Pick<WorkflowEditorPort, "type" | "payload">,
): string | undefined {
  const mediaType = port.payload?.mediaType;
  if (mediaType && !mediaTypesMatch(artifact.mediaType, mediaType)) {
    return `Artifact media type ${artifact.mediaType} does not match ${mediaType}.`;
  }
  if (checkWorkflowEditorValueType(resolver, artifact, port.type) !== "mismatch") return undefined;
  if (resolver.isAssignable({ kind: "typescript", source: "Uint8Array" }, port.type)) {
    return undefined;
  }
  return `Artifact ${artifact.name ?? artifact.artifactId} does not match type ${workflowEditorPortTypeSource(port.type)}.`;
}

/**
 * A value a run reported, classified for presentation: a structured value, a retained file, bytes
 * or a stream the host kept no artifact of, or nothing. Shared by named outputs (#102) and
 * connection values (#258).
 */
export type WorkflowEditorRunValue = {
  /** Why the value does not satisfy its declared type, or cannot be shown. */
  diagnostic?: string;
  /** Result of checking a structured value or artifact against the declared type. */
  typeCheck: WorkflowEditorValueTypeCheck;
} & (
  | { kind: "value"; value: unknown }
  | { kind: "artifact"; artifact: WorkflowExecutionArtifact }
  | { kind: "bytes"; byteLength?: number }
  | { kind: "stream" }
  | { kind: "missing" }
);

/** One named output of a run, classified for presentation. */
export type WorkflowEditorOutputResult = {
  id: string;
  label: string;
  /** Missing when the run returned an output this document does not declare. */
  declaration?: WorkflowEditorOutputDeclaration;
} & WorkflowEditorRunValue;

function isRunnerSummary(value: unknown, payload: "binary" | "stream") {
  return isRecord(value) && value.payload === payload;
}

/**
 * Classifies one reported value against the port that declares it, if any. Structured values and
 * artifact references are checked with the editor's TypeScript checker. Raw bytes and streams are
 * never rendered: without a host artifact reference they cannot be inspected or downloaded.
 */
export function classifyWorkflowEditorRunValue(
  resolver: WorkflowEditorTypeResolver,
  value: unknown,
  port: Pick<WorkflowEditorPort, "type" | "payload"> | undefined,
): WorkflowEditorRunValue {
  if (value === undefined) return { kind: "missing", typeCheck: "unchecked" };
  if (value instanceof Uint8Array || value instanceof ArrayBuffer) {
    return {
      kind: "bytes",
      byteLength: value.byteLength,
      typeCheck: "unchecked",
      diagnostic: "Raw bytes without a host artifact reference cannot be shown or downloaded.",
    };
  }
  if (isRunnerSummary(value, "binary")) {
    const byteLength = (value as { byteLength?: unknown }).byteLength;
    return {
      kind: "bytes",
      ...(typeof byteLength === "number" ? { byteLength } : {}),
      typeCheck: "unchecked",
      diagnostic: "The host retained no artifact for these bytes, so they cannot be downloaded.",
    };
  }
  if (
    isRunnerSummary(value, "stream") ||
    (isRecord(value) && Symbol.asyncIterator in (value as object))
  ) {
    return {
      kind: "stream",
      typeCheck: "unchecked",
      diagnostic: "Streamed output; the host retained no value.",
    };
  }
  if (isWorkflowExecutionArtifact(value)) {
    const mismatch = port
      ? findWorkflowEditorArtifactPortMismatch(resolver, value, port)
      : undefined;
    return {
      kind: "artifact",
      artifact: value,
      typeCheck: port ? (mismatch ? "mismatch" : "match") : "unchecked",
      ...(mismatch ? { diagnostic: mismatch } : {}),
    };
  }
  const typeCheck = port ? checkWorkflowEditorValueType(resolver, value, port.type) : "unchecked";
  return {
    kind: "value",
    value,
    typeCheck,
    ...(typeCheck === "mismatch" && port
      ? { diagnostic: `Value does not match type ${workflowEditorPortTypeSource(port.type)}.` }
      : {}),
  };
}

/**
 * A run with several terminal nodes (an End node and, say, a sink) gets an output keyed by node
 * id from Workflow Runner; the End nodes' entries carry the named outputs, the other terminal
 * nodes' entries are not workflow outputs. Other outputs are already keyed by output id.
 */
function namedOutputValues(
  document: WorkflowEditorDocument<unknown, unknown>,
  outputs: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const keys = Object.keys(outputs);
  const nodeIds = new Set(document.nodes.map((node) => node.id));
  const endIds = document.nodes
    .filter((node) => node.kind === "control.end" && Object.hasOwn(outputs, node.id))
    .map((node) => node.id);
  if (keys.length < 2 || endIds.length === 0 || !keys.every((key) => nodeIds.has(key))) {
    return outputs;
  }
  return Object.assign(
    {},
    ...endIds.map((id) => (isRecord(outputs[id]) ? (outputs[id] as Record<string, unknown>) : {})),
  ) as Record<string, unknown>;
}

/**
 * Classifies a run's named outputs against the document's output declarations. Structured values
 * and artifact references are checked with the editor's TypeScript checker. Raw bytes and streams
 * are never rendered: without a host artifact reference they cannot be inspected or downloaded.
 * An output keyed by terminal node is read from its End node's entry.
 */
export function getWorkflowEditorOutputResults(
  document: WorkflowEditorDocument<unknown, unknown>,
  outputs: Readonly<Record<string, unknown>> | undefined,
  options: { typeDefinitions?: readonly WorkflowEditorTypeDefinition[] } = {},
): WorkflowEditorOutputResult[] {
  const resolver = createWorkflowEditorTypeResolver(
    options.typeDefinitions,
    document.typeDeclarations,
  );
  const declarations = getWorkflowEditorOutputDeclarations(document);
  const values = namedOutputValues(document, outputs ?? {});
  const results: WorkflowEditorOutputResult[] = [];
  const seen = new Set<string>();
  const classify = (
    id: string,
    declaration: WorkflowEditorOutputDeclaration | undefined,
  ): WorkflowEditorOutputResult => {
    const base = {
      id,
      label: declaration?.label ?? id,
      ...(declaration ? { declaration } : {}),
    };
    const value = Object.hasOwn(values, id) ? values[id] : undefined;
    if (value === undefined) {
      return {
        ...base,
        kind: "missing",
        typeCheck: "unchecked",
        ...(declaration && !declaration.optional
          ? { diagnostic: "The run returned no value for this output." }
          : {}),
      };
    }
    const result = classifyWorkflowEditorRunValue(resolver, value, declaration);
    // An undeclared value or file is reported as such before any type mismatch.
    return !declaration && (result.kind === "value" || result.kind === "artifact")
      ? { ...base, ...result, diagnostic: "Not a declared output of this workflow." }
      : { ...base, ...result };
  };
  for (const declaration of declarations) {
    if (seen.has(declaration.id)) continue;
    seen.add(declaration.id);
    results.push(classify(declaration.id, declaration));
  }
  for (const id of Object.keys(values)) {
    if (!seen.has(id)) results.push(classify(id, undefined));
  }
  return results;
}

/** Host access to retained artifact bytes; the editor itself stores no files. */
export type WorkflowExecutionArtifactReader = (
  artifact: WorkflowExecutionArtifact,
) => Promise<Blob | ArrayBuffer | Uint8Array> | Blob | ArrayBuffer | Uint8Array;

function toHex(buffer: ArrayBuffer) {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Reads an artifact through the host and checks the bytes against its recorded size and, when
 * present and Web Crypto is available, its SHA-256. Rejects instead of returning other bytes.
 */
export async function readWorkflowExecutionArtifact(
  read: WorkflowExecutionArtifactReader,
  artifact: WorkflowExecutionArtifact,
): Promise<Blob> {
  const data = await read(artifact);
  const bytes =
    data instanceof Uint8Array
      ? new Uint8Array(data)
      : new Uint8Array(data instanceof ArrayBuffer ? data : await data.arrayBuffer());
  if (bytes.byteLength !== artifact.byteLength) {
    throw new Error(
      `The host returned ${bytes.byteLength} bytes for ${artifact.name ?? artifact.artifactId}; its record says ${artifact.byteLength}.`,
    );
  }
  const blob = new Blob([bytes], { type: artifact.mediaType });
  const subtle = globalThis.crypto?.subtle;
  if (artifact.sha256 && subtle) {
    const digest = toHex(await subtle.digest("SHA-256", bytes));
    if (digest !== artifact.sha256.toLowerCase()) {
      throw new Error(
        `The host returned bytes for ${artifact.name ?? artifact.artifactId} whose SHA-256 does not match its record.`,
      );
    }
  }
  return blob;
}
