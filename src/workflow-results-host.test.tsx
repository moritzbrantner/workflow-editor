import { createHash, webcrypto } from "node:crypto";

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import {
  WorkflowWorkbench,
  createWorkflowExecutionSnapshotFromRunnerEvents,
  isWorkflowExecutionArtifact,
  normalizeWorkflowEditorDocument,
  validateWorkflowEditorInputValues,
  type WorkflowEditorDocument,
  type WorkflowExecutionArtifact,
  type WorkflowExecutionSnapshot,
  type WorkflowRunnerLifecycleEvent,
} from "@moritzbrantner/workflow-editor";
import type { CompiledWorkflow, CompiledWorkflowNode } from "./compiler";
import { compileWorkflowEditorDocument } from "./compiler";
import { WorkflowExecutionDetails } from "./react/execution-details";
import type { WorkflowWorkbenchArtifactAccess } from "./react";

// Connected results journey (#102) against a deterministic, test-only host fixture. The runner
// fixture mirrors Workflow Runner's dispatch result: `output` holds the End node's named values
// (raw `Uint8Array` for binary ports) and `node.succeeded` events summarize bytes as
// `{ payload: "binary", byteLength }`. The host fixture mirrors a Workflow Engine composition root:
// it keeps the bytes, persists a JSON-safe run record whose file outputs are artifact references,
// and serves the bytes on demand. The editor executes nothing and stores no files.

const ts = (source: string) => ({ kind: "typescript" as const, source });

type Executor = (context: {
  node: CompiledWorkflowNode;
  inputs: Record<string, unknown>;
}) => Record<string, unknown> | Promise<Record<string, unknown>>;

function summarize(outputs: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(outputs).map(([key, value]) =>
      value instanceof Uint8Array
        ? [key, { payload: "binary", byteLength: value.byteLength }]
        : [key, value],
    ),
  );
}

/** Executes a compiled plain DAG in `order`, like Workflow Runner's buffered path. */
function createRunnerFixture(executors: Record<string, Executor>) {
  let clock = 0;
  const timestamp = () => new Date(Date.UTC(2026, 11, 12, 9, 0, clock++)).toISOString();
  return {
    async dispatch(request: {
      runId: string;
      workflow: CompiledWorkflow;
      input: Record<string, unknown>;
    }) {
      const { runId, workflow, input } = request;
      const events: WorkflowRunnerLifecycleEvent[] = [
        { type: "run.started", runId, timestamp: timestamp() },
      ];
      const values = new Map<string, unknown>();
      let output: Record<string, unknown> = {};
      for (const nodeId of workflow.order) {
        const node = workflow.nodes.find((candidate) => candidate.id === nodeId)!;
        const inputs = Object.fromEntries(
          workflow.edges
            .filter((edge) => edge.targetNodeId === nodeId)
            .map((edge) => [
              edge.targetPortId,
              values.get(`${edge.sourceNodeId}:${edge.sourcePortId}`),
            ]),
        );
        events.push({ type: "node.started", runId, nodeId, attempt: 1, timestamp: timestamp() });
        const outputs =
          node.kind === "control.start"
            ? Object.fromEntries((node.outputs ?? []).map((port) => [port.id, input[port.id]]))
            : node.kind === "control.end"
              ? { ...inputs }
              : await executors[node.kind]!({ node, inputs });
        for (const [portId, value] of Object.entries(outputs))
          values.set(`${nodeId}:${portId}`, value);
        if (node.kind === "control.end") output = outputs;
        events.push({
          type: "node.succeeded",
          runId,
          nodeId,
          attempt: 1,
          timestamp: timestamp(),
          outputs: summarize(outputs),
        });
      }
      events.push({ type: "run.succeeded", runId, timestamp: timestamp() });
      return { status: "succeeded" as const, output, events };
    },
  };
}

function sha256(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Host composition root: retains bytes, records JSON-safe runs and serves artifact bytes. */
function createResultsHostFixture(runner: ReturnType<typeof createRunnerFixture>) {
  const bytesById = new Map<string, Uint8Array>();
  const retained: WorkflowExecutionArtifact[] = [];
  const records: Array<Record<string, unknown>> = [];
  const read = vi.fn(async (artifact: WorkflowExecutionArtifact) => {
    const bytes = bytesById.get(artifact.artifactId);
    if (!bytes) throw new Error(`Unknown artifact ${artifact.artifactId}`);
    return bytes;
  });
  const access: WorkflowWorkbenchArtifactAccess = {
    read,
    get available() {
      return [...retained];
    },
  };
  return {
    access,
    read,
    records,
    bytes: (artifactId: string) => bytesById.get(artifactId),
    async run(
      document: WorkflowEditorDocument,
      options: { runId: string; workflowId: string; input?: Record<string, unknown> },
    ) {
      const workflow = compileWorkflowEditorDocument(document);
      const input = options.input ?? {};
      // Artifact references chosen as inputs are resolved to their bytes for the runner.
      const runInput = Object.fromEntries(
        Object.entries(input).map(([key, value]) => [
          key,
          isWorkflowExecutionArtifact(value) ? bytesById.get(value.artifactId) : value,
        ]),
      );
      const result = await runner.dispatch({ runId: options.runId, workflow, input: runInput });
      const end = workflow.nodes.find((node) => node.kind === "control.end")!;
      const output = Object.fromEntries(
        Object.entries(result.output).map(([portId, value]) => {
          if (!(value instanceof Uint8Array)) return [portId, value];
          const edge = workflow.edges.find(
            (candidate) => candidate.targetNodeId === end.id && candidate.targetPortId === portId,
          )!;
          const mediaType = end.inputs?.find((port) => port.id === portId)?.payload?.mediaType;
          const artifact: WorkflowExecutionArtifact = {
            kind: "artifact",
            artifactId: `${options.runId}/${portId}`,
            name: `${portId}.${mediaType?.split("/")[1] ?? "bin"}`,
            mediaType: mediaType ?? "application/octet-stream",
            byteLength: value.byteLength,
            sha256: sha256(value),
            provenance: {
              runId: options.runId,
              nodeId: edge.sourceNodeId,
              portId: edge.sourcePortId,
              attempt: 1,
              workflowId: options.workflowId,
              workflowVersion: 1,
            },
          };
          bytesById.set(artifact.artifactId, value);
          retained.push(artifact);
          return [portId, artifact];
        }),
      );
      const record = {
        id: options.runId,
        workflowId: options.workflowId,
        workflowVersion: 1,
        status: result.status,
        input,
        output,
        events: result.events,
      };
      records.push(record);
      return record;
    },
  };
}

function snapshotOf(record: { events: unknown[]; output: Record<string, unknown> }) {
  const snapshot = createWorkflowExecutionSnapshotFromRunnerEvents(
    record.events as WorkflowRunnerLifecycleEvent[],
    { mode: "historical" },
  )!;
  return {
    ...snapshot,
    outputs: record.output,
    evidence: "real",
  } satisfies WorkflowExecutionSnapshot;
}

const salesDataset = normalizeWorkflowEditorDocument({
  typeDeclarations:
    'type SalesRecord = { region: string; amountCents: number; currency: "EUR" | "USD" };',
  nodes: [
    {
      id: "parameters",
      label: "Parameters",
      kind: "control.start",
      x: 0,
      y: 0,
      outputs: [{ id: "exportDate", label: "Export date", type: ts("string") }],
    },
    {
      id: "load",
      label: "Load sales",
      kind: "data.load",
      x: 300,
      y: 0,
      inputs: [{ id: "exportDate", label: "Export date", type: ts("string") }],
      outputs: [
        { id: "records", label: "Records", type: ts("SalesRecord[]") },
        { id: "count", label: "Count", type: ts("number") },
      ],
    },
    {
      id: "results",
      label: "Results",
      kind: "control.end",
      x: 600,
      y: 0,
      inputs: [
        { id: "records", label: "Records", type: ts("SalesRecord[]") },
        { id: "count", label: "Count", type: ts("number") },
      ],
    },
  ],
  edges: [
    {
      id: "e1",
      sourceNodeId: "parameters",
      sourcePortId: "exportDate",
      targetNodeId: "load",
      targetPortId: "exportDate",
    },
    {
      id: "e2",
      sourceNodeId: "load",
      sourcePortId: "records",
      targetNodeId: "results",
      targetPortId: "records",
    },
    {
      id: "e3",
      sourceNodeId: "load",
      sourcePortId: "count",
      targetNodeId: "results",
      targetPortId: "count",
    },
  ],
}).document;

const png = { mode: "buffered" as const, mediaType: "image/png" };
const productVariant = normalizeWorkflowEditorDocument({
  nodes: [
    {
      id: "generate",
      label: "Generate variant",
      kind: "media.generate",
      x: 0,
      y: 0,
      outputs: [
        { id: "image", label: "Image", type: ts("Uint8Array"), payload: png },
        { id: "caption", label: "Caption", type: ts("string") },
      ],
    },
    {
      id: "result",
      label: "Result",
      kind: "control.end",
      x: 300,
      y: 0,
      inputs: [
        { id: "variant", label: "Variant", type: ts("Uint8Array"), payload: png },
        { id: "caption", label: "Caption", type: ts("string") },
      ],
    },
  ],
  edges: [
    {
      id: "e1",
      sourceNodeId: "generate",
      sourcePortId: "image",
      targetNodeId: "result",
      targetPortId: "variant",
    },
    {
      id: "e2",
      sourceNodeId: "generate",
      sourcePortId: "caption",
      targetNodeId: "result",
      targetPortId: "caption",
    },
  ],
}).document;

const thumbnail = normalizeWorkflowEditorDocument({
  nodes: [
    {
      id: "inputs",
      label: "Inputs",
      kind: "control.start",
      x: 0,
      y: 0,
      outputs: [
        {
          id: "source",
          label: "Source",
          type: ts("Uint8Array"),
          payload: { mode: "buffered", mediaType: "image/*" },
        },
      ],
    },
    {
      id: "shrink",
      label: "Shrink",
      kind: "media.thumbnail",
      x: 300,
      y: 0,
      inputs: [
        {
          id: "source",
          label: "Source",
          type: ts("Uint8Array"),
          payload: { mode: "buffered", mediaType: "image/*" },
        },
      ],
      outputs: [{ id: "thumbnail", label: "Thumbnail", type: ts("Uint8Array"), payload: png }],
    },
    {
      id: "result",
      label: "Result",
      kind: "control.end",
      x: 600,
      y: 0,
      inputs: [{ id: "thumbnail", label: "Thumbnail", type: ts("Uint8Array"), payload: png }],
    },
  ],
  edges: [
    {
      id: "e1",
      sourceNodeId: "inputs",
      sourcePortId: "source",
      targetNodeId: "shrink",
      targetPortId: "source",
    },
    {
      id: "e2",
      sourceNodeId: "shrink",
      sourcePortId: "thumbnail",
      targetNodeId: "result",
      targetPortId: "thumbnail",
    },
  ],
}).document;

const transcribe = normalizeWorkflowEditorDocument({
  nodes: [
    {
      id: "inputs",
      label: "Inputs",
      kind: "control.start",
      x: 0,
      y: 0,
      outputs: [
        {
          id: "audio",
          label: "Audio",
          type: ts("Uint8Array"),
          payload: { mode: "buffered", mediaType: "audio/*" },
        },
      ],
    },
  ],
  edges: [],
}).document;

const variantBytes = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8,
]);

function createConnectedHost() {
  const executed: Array<{ kind: string; inputs: Record<string, unknown> }> = [];
  const runner = createRunnerFixture({
    "data.load": ({ inputs }) => {
      executed.push({ kind: "data.load", inputs });
      const records = [
        { region: "north", amountCents: 120_00, currency: "EUR" },
        { region: "south", amountCents: 75_50, currency: "EUR" },
      ];
      return { records, count: records.length };
    },
    "media.generate": ({ inputs }) => {
      executed.push({ kind: "media.generate", inputs });
      return { image: variantBytes, caption: "Studio lighting variant" };
    },
    "media.thumbnail": ({ inputs }) => {
      executed.push({ kind: "media.thumbnail", inputs });
      return { thumbnail: (inputs.source as Uint8Array).slice(0, 8) };
    },
  });
  return { host: createResultsHostFixture(runner), executed };
}

const first = (elements: HTMLElement[]) => elements[0]!;
const outputsRegion = () => first(screen.getAllByRole("region", { name: "Outputs" }));
const inputsRegion = () => first(screen.getAllByRole("region", { name: "Inputs" }));

let downloads: Blob[] = [];

function blobBytes(blob: Blob) {
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

beforeAll(() => {
  // jsdom has no SubtleCrypto; browsers do, so downloads are checked against the recorded SHA-256.
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal(
    "ResizeObserver",
    class ResizeObserver {
      disconnect() {}
      observe() {}
      unobserve() {}
    },
  );
  URL.createObjectURL = vi.fn((blob: Blob) => {
    downloads.push(blob);
    return `blob:fixture/${downloads.length}`;
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  downloads = [];
});

describe("connected workflow results (#102)", () => {
  test("inspects a typed dataset and downloads the exact bytes of a produced file", async () => {
    const { host, executed } = createConnectedHost();
    const onDocumentChange = vi.fn();

    const sales = await host.run(salesDataset, {
      runId: "run-sales",
      workflowId: "sales",
      input: { exportDate: "2026-12-11" },
    });
    expect(executed.map((call) => call.kind)).toEqual(["data.load"]);
    const { rerender } = render(
      <WorkflowWorkbench
        document={salesDataset}
        execution={snapshotOf(sales)}
        artifactAccess={host.access}
        onDocumentChange={onDocumentChange}
      />,
    );
    fireEvent.click(first(screen.getAllByRole("button", { name: "Show Inspector" })));
    const region = outputsRegion();
    expect(within(region).getByLabelText("Output Records").textContent).toContain("SalesRecord[]");
    expect(region.textContent).toContain("Results reported by the connected host.");
    const records = within(region).getByLabelText("Result Records");
    expect(records.dataset.typeCheck).toBe("match");
    expect(records.textContent).toContain('"region": "north"');
    expect(within(region).getByLabelText("Result Count").textContent).toContain("2");

    const variant = await host.run(productVariant, { runId: "run-media", workflowId: "media" });
    // The persisted run record is JSON-safe: the file is a reference, never bytes.
    expect(JSON.parse(JSON.stringify(variant))).toEqual(variant);
    expect(variant.events.find((event) => event.type === "node.succeeded")).toMatchObject({
      nodeId: "generate",
      outputs: { image: { payload: "binary", byteLength: 16 } },
    });
    rerender(
      <WorkflowWorkbench
        document={productVariant}
        execution={snapshotOf(variant)}
        artifactAccess={host.access}
        onDocumentChange={onDocumentChange}
      />,
    );
    const file = within(outputsRegion()).getByLabelText("Result Variant");
    expect(file.dataset.outputKind).toBe("artifact");
    expect(file.dataset.typeCheck).toBe("match");
    for (const text of [
      "Uint8Array",
      "variant.png",
      "image/png",
      "16 B",
      sha256(variantBytes),
      "Generate variant · image · attempt 1",
      "run-media",
      "media v1",
    ]) {
      expect(file.textContent).toContain(text);
    }
    expect(within(outputsRegion()).getByLabelText("Result Caption").textContent).toContain(
      "Studio lighting variant",
    );

    await act(async () => {
      fireEvent.click(within(file).getByRole("button", { name: "Download variant.png" }));
    });
    expect(host.read).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(within(file).getByRole("status").textContent).toBe("Downloaded variant.png."),
    );
    expect(downloads).toHaveLength(1);
    expect(await blobBytes(downloads[0]!)).toEqual(variantBytes);

    // Results never become design changes.
    expect(onDocumentChange).not.toHaveBeenCalled();
  });

  test("reuses the produced artifact as a typed input of a compatible workflow only", async () => {
    const { host, executed } = createConnectedHost();
    const variant = await host.run(productVariant, { runId: "run-media", workflowId: "media" });
    const artifact = variant.output.variant as WorkflowExecutionArtifact;
    const onRun = vi.fn();

    const { rerender } = render(
      <WorkflowWorkbench
        document={thumbnail}
        artifactAccess={host.access}
        inputProfiles={{ profiles: [], onChange: vi.fn(), onRun }}
        onDocumentChange={vi.fn()}
      />,
    );
    fireEvent.click(first(screen.getAllByRole("button", { name: "Show Inspector" })));
    const choose = within(inputsRegion()).getByLabelText("Use artifact for Source");
    expect(
      within(choose).getByRole("option", { name: /variant\.png · image\/png/u }),
    ).toHaveProperty("disabled", false);
    fireEvent.change(choose, { target: { value: artifact.artifactId } });
    fireEvent.click(within(inputsRegion()).getByRole("button", { name: "Run with these inputs" }));
    expect(onRun).toHaveBeenCalledWith({ source: artifact }, undefined);

    const [values] = onRun.mock.calls[0]!;
    const thumb = await host.run(thumbnail, {
      runId: "run-thumb",
      workflowId: "thumbnail",
      input: values,
    });
    // The host resolved the reference to the original bytes for the runner.
    expect(executed.at(-1)).toEqual({ kind: "media.thumbnail", inputs: { source: variantBytes } });
    expect(thumb.input).toEqual({ source: artifact });
    const produced = thumb.output.thumbnail as WorkflowExecutionArtifact;
    expect(produced).toMatchObject({
      mediaType: "image/png",
      byteLength: 8,
      provenance: { runId: "run-thumb", nodeId: "shrink", portId: "thumbnail" },
    });
    expect(host.bytes(produced.artifactId)).toEqual(variantBytes.slice(0, 8));

    // An audio workflow cannot take the image: the choice is disabled and validation says why.
    rerender(
      <WorkflowWorkbench
        document={transcribe}
        artifactAccess={host.access}
        inputProfiles={{ profiles: [], onChange: vi.fn(), onRun }}
        onDocumentChange={vi.fn()}
      />,
    );
    const audioChoice = within(inputsRegion()).getByLabelText("Use artifact for Audio");
    const incompatible = within(audioChoice).getByRole("option", {
      name: /variant\.png.*\(incompatible\)/u,
    });
    expect(incompatible).toHaveProperty("disabled", true);
    expect(validateWorkflowEditorInputValues(transcribe, { audio: artifact })).toEqual([
      expect.objectContaining({
        code: "invalid-input-type",
        message: 'Input "Audio": Artifact media type image/png does not match audio/*.',
      }),
    ]);
  });

  test("shows the End node's results in its run details", async () => {
    const { host } = createConnectedHost();
    const variant = await host.run(productVariant, { runId: "run-media", workflowId: "media" });
    render(
      <WorkflowExecutionDetails
        execution={snapshotOf(variant)}
        node={productVariant.nodes.find((node) => node.id === "result")!}
        document={productVariant}
        artifactAccess={host.access}
      />,
    );
    const details = screen.getByRole("region", { name: "Run details" });
    expect(within(details).getByLabelText("Result Variant").textContent).toContain("variant.png");
    expect(within(details).getByRole("button", { name: "Download variant.png" })).toBeTruthy();
  });

  test("is truthful without a host and labels simulated results", async () => {
    const { host } = createConnectedHost();
    const variant = await host.run(productVariant, { runId: "run-media", workflowId: "media" });

    // Disconnected editor: outputs are authored, but nothing claims a run or a file happened.
    const { rerender } = render(
      <WorkflowWorkbench document={productVariant} onDocumentChange={vi.fn()} />,
    );
    fireEvent.click(first(screen.getAllByRole("button", { name: "Show Inspector" })));
    expect(outputsRegion().textContent).toContain("No run results.");
    expect(within(outputsRegion()).queryAllByRole("button", { name: /^Download/u })).toEqual([]);
    expect(within(inputsRegion()).queryByLabelText("Use artifact for Source")).toBeNull();

    // A stored record shown without host access: metadata only, download unavailable.
    rerender(
      <WorkflowWorkbench
        document={productVariant}
        execution={snapshotOf(variant)}
        onDocumentChange={vi.fn()}
      />,
    );
    expect(outputsRegion().textContent).toContain(
      "Download unavailable: no workflow host is connected.",
    );
    expect(within(outputsRegion()).queryAllByRole("button", { name: /^Download/u })).toEqual([]);

    // An isolated test with mocked operations is labelled as simulated, run and file alike.
    const artifact = variant.output.variant as WorkflowExecutionArtifact;
    rerender(
      <WorkflowWorkbench
        document={productVariant}
        execution={{
          ...snapshotOf(variant),
          evidence: "simulated",
          outputs: {
            ...variant.output,
            variant: { ...artifact, provenance: { ...artifact.provenance, simulated: true } },
          },
        }}
        artifactAccess={host.access}
        onDocumentChange={vi.fn()}
      />,
    );
    expect(outputsRegion().textContent).toContain(
      "Simulated results from an isolated test with mocked operations. They are not evidence of real execution.",
    );
    expect(outputsRegion().textContent).toContain(
      "Simulated artifact from a mock operation, not a file produced by real execution.",
    );
  });

  test("refuses to save bytes that do not match the artifact record", async () => {
    const { host } = createConnectedHost();
    const variant = await host.run(productVariant, { runId: "run-media", workflowId: "media" });
    const access: WorkflowWorkbenchArtifactAccess = { read: async () => new Uint8Array(16) };
    render(
      <WorkflowWorkbench
        document={productVariant}
        execution={snapshotOf(variant)}
        artifactAccess={access}
        onDocumentChange={vi.fn()}
      />,
    );
    fireEvent.click(first(screen.getAllByRole("button", { name: "Show Inspector" })));
    const file = within(outputsRegion()).getByLabelText("Result Variant");
    await act(async () => {
      fireEvent.click(within(file).getByRole("button", { name: "Download variant.png" }));
    });
    await waitFor(() =>
      expect(within(file).getByRole("alert").textContent).toMatch(/SHA-256 does not match/u),
    );
    expect(downloads).toEqual([]);
  });
});
