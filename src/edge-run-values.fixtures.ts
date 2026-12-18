import { normalizeWorkflowEditorDocument } from "./core";
import type { WorkflowExecutionArtifact, WorkflowExecutionSnapshot } from "./core-execution";
import { createWorkflowExecutionSnapshotFromLiveRun } from "./core-execution-events";
import type { WorkflowEditorDocument } from "./core-types";
import {
  createWorkflowExecutionSnapshotFromEngineResults,
  type WorkflowEngineHttpRunResults,
} from "./engine-results-host";
import type { WorkflowWorkbenchArtifactAccess } from "./react/outputs-panel";

/**
 * Deterministic, test-only fixture for connection values (#258). It is never shipped as live
 * execution: the runs are literal Workflow Runner lifecycle events in the shape Workflow Engine's
 * `GET /v1/runs/:runId/results` serves them (binaries summarized by the runner, the terminal file
 * retained as an artifact reference), turned into snapshots by the same seam a connected host uses
 * (`createWorkflowExecutionSnapshotFromEngineResults`). It covers an ordinary data pipeline and a
 * procedural geometry branch: fan-out, fan-in, a retried producer, a large value, a secret-like
 * port, a failure, an isolated (simulated) test and a live run without values.
 */

const ts = (source: string) => ({ kind: "typescript" as const, source });
const glb = { mode: "buffered" as const, mediaType: "model/gltf-binary" };

function edge(id: string, source: string, target: string) {
  const [sourceNodeId, sourcePortId] = source.split(".") as [string, string];
  const [targetNodeId, targetPortId] = target.split(".") as [string, string];
  return { id, sourceNodeId, sourcePortId, targetNodeId, targetPortId };
}

export const edgeValuesFixtureDocument: WorkflowEditorDocument = normalizeWorkflowEditorDocument({
  typeDeclarations:
    'type SalesRecord = { region: string; amountCents: number; currency: "EUR" | "USD" };',
  nodes: [
    {
      id: "params",
      label: "Parameters",
      kind: "control.start",
      x: 0,
      y: 0,
      outputs: [
        { id: "exportDate", label: "Export date", type: ts("string") },
        { id: "seed", label: "Seed", type: ts("number") },
      ],
    },
    {
      id: "connect",
      label: "Connect warehouse",
      kind: "auth.connect",
      x: 0,
      y: 260,
      outputs: [{ id: "apiToken", label: "API token", type: ts("string") }],
    },
    {
      id: "load",
      label: "Load sales",
      kind: "data.load",
      x: 340,
      y: 0,
      inputs: [
        { id: "exportDate", label: "Export date", type: ts("string") },
        { id: "apiToken", label: "API token", type: ts("string") },
      ],
      outputs: [
        { id: "records", label: "Records", type: ts("SalesRecord[]") },
        { id: "count", label: "Count", type: ts("number") },
      ],
    },
    {
      id: "terrain",
      label: "Terrain",
      kind: "geometry.terrain",
      x: 340,
      y: 300,
      inputs: [{ id: "seed", label: "Seed", type: ts("number") }],
      outputs: [
        { id: "heights", label: "Heights", type: ts("number[]") },
        { id: "vertexCount", label: "Vertex count", type: ts("number") },
        { id: "mesh", label: "Mesh", type: ts("Uint8Array"), payload: glb },
      ],
    },
    {
      id: "publish",
      label: "Publish",
      kind: "data.publish",
      x: 700,
      y: 0,
      inputs: [{ id: "records", label: "Records", type: ts("SalesRecord[]") }],
      outputs: [{ id: "receipt", label: "Receipt", type: ts("{ batchId: string }") }],
    },
    {
      id: "summary",
      label: "Summary",
      kind: "data.summary",
      x: 700,
      y: 220,
      inputs: [
        {
          id: "totals",
          label: "Totals",
          type: ts("number[]"),
          cardinality: { max: 2 },
        },
      ],
      outputs: [{ id: "report", label: "Report", type: ts("string") }],
    },
    {
      id: "inspect",
      label: "Inspect mesh",
      kind: "geometry.inspect",
      x: 700,
      y: 440,
      inputs: [
        { id: "mesh", label: "Mesh", type: ts("Uint8Array"), payload: glb },
        { id: "heights", label: "Heights", type: ts("number[]") },
      ],
      outputs: [{ id: "stats", label: "Stats", type: ts("{ triangles: number }") }],
    },
    {
      id: "results",
      label: "Results",
      kind: "control.end",
      x: 1060,
      y: 220,
      inputs: [
        { id: "receipt", label: "Receipt", type: ts("{ batchId: string }") },
        { id: "report", label: "Report", type: ts("string") },
        { id: "mesh", label: "Mesh", type: ts("Uint8Array"), payload: glb },
        { id: "stats", label: "Stats", type: ts("{ triangles: number }") },
      ],
    },
  ],
  edges: [
    edge("e-date", "params.exportDate", "load.exportDate"),
    edge("e-token", "connect.apiToken", "load.apiToken"),
    edge("e-seed", "params.seed", "terrain.seed"),
    edge("e-records", "load.records", "publish.records"),
    edge("e-count", "load.count", "summary.totals"),
    edge("e-vertices", "terrain.vertexCount", "summary.totals"),
    edge("e-heights", "terrain.heights", "inspect.heights"),
    edge("e-mesh-inspect", "terrain.mesh", "inspect.mesh"),
    edge("e-mesh-out", "terrain.mesh", "results.mesh"),
    edge("e-receipt", "publish.receipt", "results.receipt"),
    edge("e-report", "summary.report", "results.report"),
    edge("e-stats", "inspect.stats", "results.stats"),
  ],
}).document;

/** A glTF binary header and payload: the bytes the host retains for the terrain mesh. */
export const edgeValuesFixtureMeshBytes = new Uint8Array([
  0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 24, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
]);
/** SHA-256 of `edgeValuesFixtureMeshBytes`; the unit test checks it. */
export const edgeValuesFixtureMeshSha256 =
  "daddd6c9396f39397a1f25f2ae35acae4e88240576aba600e424265f23a45e7f";

/** Enough heights that their JSON exceeds the editor's bound and only a preview is kept. */
const heights = Array.from(
  { length: 12_000 },
  (_, index) => Math.round(Math.sin(index / 40) * 1000) / 1000,
);
const records = [
  { region: "north", amountCents: 120_00, currency: "EUR" },
  { region: "south", amountCents: 75_50, currency: "EUR" },
];

export type EdgeValuesFixtureRun = "succeeded" | "failed" | "simulated" | "running";

type Step =
  | { nodeId: string; outputs: Record<string, unknown>; retries?: number }
  | { nodeId: string; error: string };

function runnerEvents(runId: string, steps: readonly Step[], finished: "succeeded" | "failed") {
  let tick = 0;
  const at = () => new Date(Date.UTC(2026, 11, 18, 9, 0, tick++)).toISOString();
  const events: Array<Record<string, unknown>> = [
    { type: "run.started", runId, maxWorkers: 2, timestamp: at() },
  ];
  for (const step of steps) {
    events.push({ type: "node.started", runId, nodeId: step.nodeId, attempt: 1, timestamp: at() });
    if ("error" in step) {
      events.push({
        type: "node.failed",
        runId,
        nodeId: step.nodeId,
        attempt: 1,
        timestamp: at(),
        error: { message: step.error },
      });
      continue;
    }
    for (let attempt = 1; attempt <= (step.retries ?? 0); attempt += 1) {
      events.push({
        type: "node.retrying",
        runId,
        nodeId: step.nodeId,
        attempt,
        nextAttempt: attempt + 1,
        reason: "Worker restarted",
        timestamp: at(),
      });
    }
    events.push({
      type: "node.succeeded",
      runId,
      nodeId: step.nodeId,
      attempt: (step.retries ?? 0) + 1,
      timestamp: at(),
      // Workflow Runner summarizes bytes in events (`summarizeOutputs`).
      outputs: Object.fromEntries(
        Object.entries(step.outputs).map(([portId, value]) => [
          portId,
          value instanceof Uint8Array ? { payload: "binary", byteLength: value.byteLength } : value,
        ]),
      ),
    });
  }
  events.push({ type: `run.${finished}`, runId, timestamp: at() });
  return events;
}

function meshArtifact(runId: string, simulated: boolean): WorkflowExecutionArtifact {
  return {
    kind: "artifact",
    artifactId: `art-${runId}-mesh`,
    mediaType: "model/gltf-binary",
    byteLength: edgeValuesFixtureMeshBytes.byteLength,
    sha256: edgeValuesFixtureMeshSha256,
    name: "mesh.glb",
    provenance: {
      runId,
      nodeId: "terrain",
      portId: "mesh",
      attempt: 2,
      workflowId: "edge-values",
      workflowVersion: 3,
      producedAt: "2026-12-18T09:00:09.000Z",
      ...(simulated ? { simulated: true } : {}),
    },
  };
}

function steps(simulated: boolean, failPublish: boolean): Step[] {
  const loaded = simulated ? [{ region: "mock", amountCents: 1_00, currency: "EUR" }] : records;
  return [
    { nodeId: "params", outputs: { exportDate: "2026-12-17", seed: 42 } },
    { nodeId: "connect", outputs: { apiToken: "wh-secret-7f3a" } },
    { nodeId: "load", outputs: { records: loaded, count: loaded.length } },
    {
      nodeId: "terrain",
      retries: 1,
      outputs: { heights, vertexCount: 4_096, mesh: edgeValuesFixtureMeshBytes },
    },
    failPublish
      ? { nodeId: "publish", error: "The warehouse refused the batch." }
      : { nodeId: "publish", outputs: { receipt: { batchId: "batch-2026-12-17" } } },
    ...(failPublish
      ? []
      : ([
          { nodeId: "summary", outputs: { report: `2 totals: ${loaded.length}, 4096` } },
          { nodeId: "inspect", outputs: { stats: { triangles: 8_192 } } },
          {
            nodeId: "results",
            outputs: {
              receipt: { batchId: "batch-2026-12-17" },
              report: `2 totals: ${loaded.length}, 4096`,
              mesh: edgeValuesFixtureMeshBytes,
              stats: { triangles: 8_192 },
            },
          },
        ] satisfies Step[])),
  ];
}

/** A run's results as Workflow Engine's connected host serves them, for one fixture run. */
export function createEdgeValuesFixtureResults(
  run: Exclude<EdgeValuesFixtureRun, "running">,
): WorkflowEngineHttpRunResults {
  const runId = `run-${run}`;
  const simulated = run === "simulated";
  const failed = run === "failed";
  // The engine retains files only of succeeded runs; the record keeps the reference.
  const artifacts = failed ? [] : [meshArtifact(runId, simulated)];
  return {
    runId,
    workflowId: "edge-values",
    workflowVersion: 3,
    workflowDigest: "sha256:edge-values-v3",
    state: failed ? "failed" : "succeeded",
    mode: "historical",
    evidence: simulated ? "simulated" : "real",
    outputs: failed
      ? {}
      : {
          receipt: { batchId: "batch-2026-12-17" },
          report: `2 totals: ${simulated ? 1 : 2}, 4096`,
          mesh: artifacts[0],
          stats: { triangles: 8_192 },
        },
    artifacts,
    events: runnerEvents(runId, steps(simulated, failed), failed ? "failed" : "succeeded"),
    ...(failed ? { error: { message: "The warehouse refused the batch." } } : {}),
    finishedAt: "2026-12-18T09:01:00.000Z",
  };
}

/** The editor snapshot of a fixture run, through the connected host's seam. */
export function createEdgeValuesFixtureSnapshot(
  run: EdgeValuesFixtureRun,
): WorkflowExecutionSnapshot {
  if (run === "running") {
    // Live state carries no payloads (engine #24): connection values are not available yet.
    return createWorkflowExecutionSnapshotFromLiveRun({
      runId: "run-running",
      status: "running",
      nodes: {
        params: { state: "succeeded", attempt: 1 },
        load: { state: "succeeded", attempt: 1 },
        terrain: { state: "retrying", attempt: 2 },
      },
    });
  }
  return createWorkflowExecutionSnapshotFromEngineResults(createEdgeValuesFixtureResults(run));
}

/** Host artifact access over the fixture's retained bytes. */
export function createEdgeValuesFixtureArtifactAccess(): WorkflowWorkbenchArtifactAccess {
  return {
    read: (artifact) => {
      if (!artifact.artifactId.endsWith("-mesh")) {
        throw new Error(`Unknown artifact ${artifact.artifactId}`);
      }
      return edgeValuesFixtureMeshBytes.slice();
    },
  };
}
