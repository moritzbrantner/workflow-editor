import { createHash } from "node:crypto";

import { describe, expect, test, vi } from "vitest";

import {
  createWorkflowEngineHttpResultsHost,
  createWorkflowExecutionSnapshotFromEngineResults,
  readWorkflowExecutionArtifact,
  type WorkflowEngineHttpRunResults,
  type WorkflowExecutionArtifact,
} from "@moritzbrantner/workflow-editor";

// The HTTP results/artifact adapter for Workflow Engine's connected host (#102, engine #71)
// against a recorded fetch. The real host journey is src/engine-results.acceptance.test.tsx.

const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
const sha256 = createHash("sha256").update(bytes).digest("hex");

const artifact: WorkflowExecutionArtifact = {
  kind: "artifact",
  artifactId: "art-1",
  mediaType: "image/png",
  byteLength: bytes.byteLength,
  sha256,
  name: "variant.png",
  provenance: {
    runId: "run-1",
    nodeId: "generate",
    portId: "image",
    attempt: 1,
    workflowId: "media",
    workflowVersion: 1,
    workflowDigest: "digest",
    producedAt: "2026-12-13T09:00:01.000Z",
  },
};

const results: WorkflowEngineHttpRunResults = {
  runId: "run-1",
  workflowId: "media",
  workflowVersion: 1,
  workflowDigest: "digest",
  state: "succeeded",
  mode: "historical",
  evidence: "real",
  outputs: { variant: artifact, caption: "Studio" },
  artifacts: [artifact],
  events: [
    { type: "run.started", runId: "run-1", timestamp: "2026-12-13T09:00:00.000Z" },
    {
      type: "node.succeeded",
      runId: "run-1",
      nodeId: "generate",
      attempt: 1,
      timestamp: "2026-12-13T09:00:01.000Z",
      outputs: { image: artifact, caption: "Studio" },
    },
    { type: "run.succeeded", runId: "run-1", timestamp: "2026-12-13T09:00:02.000Z" },
  ],
  finishedAt: "2026-12-13T09:00:02.000Z",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function recordingFetch(respond: (url: string) => Response) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    return respond(url);
  });
  return { fetch, calls };
}

describe("createWorkflowEngineHttpResultsHost (#102)", () => {
  test("reads run results as an execution snapshot with bearer auth", async () => {
    const { fetch, calls } = recordingFetch(() => json(200, results));
    const host = createWorkflowEngineHttpResultsHost({ baseUrl: "http://h/", token: "t", fetch });
    const snapshot = await host.snapshot("run-1");
    expect(calls[0]?.url).toBe("http://h/v1/runs/run-1/results");
    expect(calls[0]?.init.headers).toEqual({ authorization: "Bearer t" });
    expect(snapshot).toEqual({
      runId: "run-1",
      evidence: "real",
      outputs: { variant: artifact, caption: "Studio" },
      state: "succeeded",
      mode: "historical",
      nodes: { generate: expect.objectContaining({ state: "succeeded", attempt: 1 }) },
      // Connection values (#258): the runner's byte summary is joined to the retained file.
      portValues: {
        generate: {
          caption: expect.objectContaining({ state: "value", value: "Studio", attempt: 1 }),
          image: expect.objectContaining({ state: "value", value: artifact, attempt: 1 }),
        },
      },
    });
  });

  test("keeps engine evidence, live mode and states without events", () => {
    const { events: _events, ...rest } = results;
    expect(
      createWorkflowExecutionSnapshotFromEngineResults({
        ...rest,
        evidence: "simulated",
        mode: "live",
        state: "interrupted",
        outputs: {},
      }),
    ).toEqual({
      runId: "run-1",
      evidence: "simulated",
      outputs: {},
      state: "interrupted",
      mode: "live",
      nodes: {},
    });
  });

  test("lists retained artifacts and downloads exact bytes", async () => {
    const { fetch, calls } = recordingFetch((url) =>
      url.endsWith("/v1/artifacts")
        ? json(200, { artifacts: [artifact, { kind: "artifact" }] })
        : new Response(bytes, {
            status: 200,
            headers: { "content-type": "image/png", "x-artifact-sha256": sha256 },
          }),
    );
    const host = createWorkflowEngineHttpResultsHost({ baseUrl: "http://h", token: "t", fetch });
    const available = await host.listArtifacts();
    expect(available).toEqual([artifact]);
    const access = host.artifactAccess(available);
    expect(access.available).toEqual([artifact]);
    expect(await host.read(artifact)).toEqual(bytes);
    expect(calls.at(-1)?.url).toBe("http://h/v1/artifacts/art-1");
    const blob = await readWorkflowExecutionArtifact(access.read, artifact);
    expect(blob.size).toBe(bytes.byteLength);
  });

  test("reports mismatched files, missing runs and unreachable hosts", async () => {
    const answers = [
      new Response(bytes, { status: 200, headers: { "x-artifact-sha256": "0".repeat(64) } }),
      json(404, { error: "Artifact not found." }),
      json(404, { error: "Run not found." }),
      json(200, { runId: "other" }),
      json(200, { artifacts: "none" }),
    ];
    const { fetch } = recordingFetch(() => answers.shift()!);
    const host = createWorkflowEngineHttpResultsHost({ baseUrl: "http://h", token: "t", fetch });
    await expect(host.read(artifact)).rejects.toThrow(
      "The Workflow Engine host serves a different file as variant.png.",
    );
    await expect(host.read(artifact)).rejects.toThrow("Artifact not found.");
    await expect(host.results("run-1")).rejects.toThrow("Run not found.");
    await expect(host.results("run-1")).rejects.toThrow("unexpected results for run run-1");
    await expect(host.listArtifacts()).rejects.toThrow("unexpected artifact list");

    const offline = createWorkflowEngineHttpResultsHost({
      baseUrl: "http://h",
      token: "t",
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
    });
    await expect(offline.snapshot("run-1")).rejects.toThrow(
      "The Workflow Engine host at http://h is not reachable: fetch failed",
    );
    expect(() => createWorkflowEngineHttpResultsHost({ baseUrl: "http://h", token: "" })).toThrow(
      "needs a bearer token",
    );
  });
});
