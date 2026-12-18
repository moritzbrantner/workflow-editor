// @vitest-environment node
import { createHash } from "node:crypto";

import { describe, expect, test } from "vitest";

import {
  boundWorkflowExecutionPortValue,
  createWorkflowExecutionPortValues,
  createWorkflowExecutionRevisionCheck,
  getWorkflowEditorEdgeRunValue,
  type WorkflowEditorDocument,
  type WorkflowExecutionSnapshot,
} from "@moritzbrantner/workflow-editor";
import {
  createEdgeValuesFixtureResults,
  createEdgeValuesFixtureSnapshot,
  edgeValuesFixtureDocument as document,
  edgeValuesFixtureMeshBytes,
  edgeValuesFixtureMeshSha256,
} from "./edge-run-values.fixtures";

// Connection values (#258): bounded port values from runner events and the value one Connection
// carried in a run, with evidence, lineage and staleness. Pure functions; nothing is executed.

const edgeOf = (id: string) => document.edges.find((edge) => edge.id === id)!;
const valueOf = (
  snapshot: WorkflowExecutionSnapshot,
  edgeId: string,
  runDocument?: WorkflowEditorDocument<unknown, unknown>,
  shown: WorkflowEditorDocument<unknown, unknown> = document,
) =>
  getWorkflowEditorEdgeRunValue(
    shown,
    snapshot,
    shown.edges.find((edge) => edge.id === edgeId)!,
    runDocument ? { runDocument } : {},
  );

describe("bounded port values", () => {
  test("keeps JSON values, previews large ones, withholds secrets and refuses non-JSON values", () => {
    expect(boundWorkflowExecutionPortValue("count", 2)).toEqual({ state: "value", value: 2 });
    const large = boundWorkflowExecutionPortValue(
      "heights",
      Array.from({ length: 20 }, () => 1),
      {
        maxValueLength: 20,
        previewLength: 6,
      },
    );
    expect(large).toEqual({ state: "truncated", preview: "[1,1,1", length: 41 });
    expect(boundWorkflowExecutionPortValue("apiToken", "secret")).toMatchObject({
      state: "redacted",
    });
    expect(
      boundWorkflowExecutionPortValue("request", {
        url: "https://x",
        password: "p",
        nested: [{ apiKey: "k" }],
      }),
    ).toEqual({
      state: "value",
      value: { url: "https://x", password: "[redacted]", nested: [{ apiKey: "[redacted]" }] },
    });
    expect(boundWorkflowExecutionPortValue("big", 10n)).toMatchObject({ state: "unavailable" });
    expect(boundWorkflowExecutionPortValue("bytes", new Uint8Array(3))).toEqual({
      state: "value",
      value: { payload: "binary", byteLength: 3 },
    });
    // A host's own policy replaces the secret-like default.
    expect(boundWorkflowExecutionPortValue("apiToken", "t", { redact: () => false })).toEqual({
      state: "value",
      value: "t",
    });
  });

  test("reads each node's last success and joins retained files to their byte summaries", () => {
    const results = createEdgeValuesFixtureResults("succeeded");
    const values = createWorkflowExecutionPortValues(results.events!, {
      artifacts: results.artifacts,
    });
    expect(values.load).toEqual({
      records: expect.objectContaining({ state: "value", attempt: 1 }),
      count: expect.objectContaining({ state: "value", value: 2 }),
    });
    expect(values.terrain!.mesh).toEqual({
      state: "value",
      value: results.artifacts[0],
      attempt: 2,
      producedAt: expect.any(String),
    });
    expect(values.terrain!.heights).toMatchObject({ state: "truncated" });
    expect(values.connect!.apiToken).toMatchObject({ state: "redacted" });
    // Without a retained artifact the runner's summary stays: bytes are never in a snapshot.
    const failed = createEdgeValuesFixtureResults("failed");
    expect(createWorkflowExecutionPortValues(failed.events!).terrain!.mesh).toMatchObject({
      state: "value",
      value: { payload: "binary", byteLength: 24 },
    });
    expect(createHash("sha256").update(edgeValuesFixtureMeshBytes).digest("hex")).toBe(
      edgeValuesFixtureMeshSha256,
    );
  });
});

describe("connection values of a run", () => {
  const succeeded = createEdgeValuesFixtureSnapshot("succeeded");

  test("shows the typed source value with endpoints, fan-in and real evidence", () => {
    const count = valueOf(succeeded, "e-count");
    expect(count).toMatchObject({
      availability: "value",
      runId: "run-succeeded",
      evidence: "real",
      mode: "historical",
      source: { nodeLabel: "Load sales", portLabel: "Count", state: "succeeded" },
      target: { nodeLabel: "Summary", portLabel: "Totals", fanIn: 2 },
      value: { kind: "value", value: 2, typeCheck: "match" },
      attempt: 1,
    });
    expect(count.stale).toBeUndefined();
    expect(valueOf(succeeded, "e-records").value).toMatchObject({
      kind: "value",
      typeCheck: "match",
      value: [expect.objectContaining({ region: "north" }), expect.anything()],
    });
  });

  test("reports a mismatching value against the source port's type", () => {
    const wrong: WorkflowExecutionSnapshot = {
      ...succeeded,
      portValues: { ...succeeded.portValues, load: { count: { state: "value", value: "two" } } },
    };
    expect(valueOf(wrong, "e-count").value).toMatchObject({
      typeCheck: "mismatch",
      diagnostic: "Value does not match type number.",
    });
  });

  test("traces a retained file from its producer and attempt to every consumer", () => {
    const mesh = valueOf(succeeded, "e-mesh-inspect");
    expect(mesh.value).toMatchObject({
      kind: "artifact",
      typeCheck: "match",
      artifact: {
        sha256: edgeValuesFixtureMeshSha256,
        provenance: { nodeId: "terrain", attempt: 2 },
      },
    });
    expect(mesh.attempt).toBe(2);
    expect(
      mesh.consumers.map((consumer) => [consumer.edgeId, consumer.nodeLabel, consumer.state]),
    ).toEqual([
      ["e-mesh-inspect", "Inspect mesh", "succeeded"],
      ["e-mesh-out", "Results", "succeeded"],
    ]);
  });

  test("labels large, withheld, failed, skipped and unreported values truthfully", () => {
    expect(valueOf(succeeded, "e-heights")).toMatchObject({
      availability: "truncated",
      preview: { length: expect.any(Number) },
    });
    expect(valueOf(succeeded, "e-heights").preview!.length).toBeGreaterThan(64_000);
    expect(valueOf(succeeded, "e-token")).toMatchObject({ availability: "redacted" });

    const failed = createEdgeValuesFixtureSnapshot("failed");
    expect(valueOf(failed, "e-receipt")).toMatchObject({
      availability: "failed",
      message: "Publish failed: The warehouse refused the batch.",
    });
    expect(valueOf(failed, "e-report")).toMatchObject({
      availability: "not-run",
      message: "Summary did not run in this run.",
    });
    expect(valueOf(failed, "e-mesh-out").value).toMatchObject({ kind: "bytes", byteLength: 24 });

    const skipped: WorkflowExecutionSnapshot = {
      ...failed,
      nodes: { ...failed.nodes, summary: { state: "skipped" } },
    };
    expect(valueOf(skipped, "e-report").availability).toBe("skipped");

    const running = createEdgeValuesFixtureSnapshot("running");
    expect(valueOf(running, "e-seed")).toMatchObject({
      availability: "unavailable",
      message: "Connection values appear when the host reports this run's results.",
    });
    expect(valueOf(running, "e-heights")).toMatchObject({ availability: "running" });
    expect(valueOf(running, "e-token")).toMatchObject({
      availability: "not-run",
      message: "Connect warehouse has not run yet in this run.",
    });
    expect(valueOf({ ...succeeded, portValues: undefined }, "e-count")).toMatchObject({
      availability: "unavailable",
      message: "The host reported no connection values for this run.",
    });
  });

  test("labels simulated values", () => {
    expect(valueOf(createEdgeValuesFixtureSnapshot("simulated"), "e-mesh-out")).toMatchObject({
      evidence: "simulated",
      value: { kind: "artifact", artifact: { provenance: { simulated: true } } },
    });
  });
});

describe("stale connection values", () => {
  const succeeded = createEdgeValuesFixtureSnapshot("succeeded");
  const edit = (change: (draft: WorkflowEditorDocument) => WorkflowEditorDocument) =>
    change(structuredClone(document));

  test("ignores presentation edits but not upstream changes or new connections", () => {
    const moved = edit((draft) => ({
      ...draft,
      nodes: draft.nodes.map((node) =>
        node.id === "load" ? { ...node, x: node.x + 40, label: "Load all sales" } : node,
      ),
    }));
    expect(valueOf(succeeded, "e-records", document, moved).stale).toBeUndefined();

    const reconfigured = edit((draft) => ({
      ...draft,
      nodes: draft.nodes.map((node) =>
        node.id === "params" ? { ...node, data: { exportDate: "2026-12-18" } } : node,
      ),
    }));
    expect(valueOf(succeeded, "e-records", document, reconfigured).stale).toBe(
      "Parameters, upstream of this connection, changed since this run.",
    );
    expect(valueOf(succeeded, "e-date", document, reconfigured).stale).toBe(
      "Parameters changed since this run.",
    );
    // Unrelated branches stay current.
    expect(valueOf(succeeded, "e-token", document, reconfigured).stale).toBeUndefined();

    const rewired = edit((draft) => ({
      ...draft,
      edges: draft.edges.filter((candidate) => candidate.id !== "e-token"),
    }));
    expect(valueOf(succeeded, "e-records", document, rewired).stale).toBe(
      "The connections into Load sales changed since this run.",
    );

    const added = edit((draft) => ({
      ...draft,
      edges: [
        ...draft.edges.filter((candidate) => candidate.id !== "e-stats"),
        { ...edgeOf("e-stats"), id: "e-new", targetPortId: "stats" },
      ],
    }));
    expect(valueOf(succeeded, "e-new", document, added).stale).toBeUndefined();
    const newEdge = {
      ...edgeOf("e-receipt"),
      id: "e-extra",
      targetNodeId: "summary",
      targetPortId: "totals",
    };
    const extended = { ...document, edges: [...document.edges, newEdge] };
    expect(createWorkflowExecutionRevisionCheck(document, extended).staleReason(newEdge)).toBe(
      "This connection was not part of the run's design.",
    );
  });

  test("uses the snapshot's run document unless the caller passes one", () => {
    const changed = edit((draft) => ({
      ...draft,
      nodes: draft.nodes.map((node) =>
        node.id === "load" ? { ...node, kind: "data.load.v2" } : node,
      ),
    }));
    expect(
      valueOf({ ...succeeded, runDocument: document }, "e-records", undefined, changed).stale,
    ).toBe("Load sales changed since this run.");
    expect(valueOf(succeeded, "e-records", undefined, changed).stale).toBeUndefined();
  });
});
