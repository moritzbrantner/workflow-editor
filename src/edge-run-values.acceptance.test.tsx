import { createHash, webcrypto } from "node:crypto";

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import {
  createWorkflowEngine,
  createWorkflowEngineHost,
  type DispatchObserver,
  type DispatchRequest,
  type DispatchResult,
} from "workflow-engine-source";
import { createWorkflowRunner } from "workflow-runner-source";

import {
  WorkflowWorkbench,
  createWorkflowEngineHttpResultsHost,
  createWorkflowEngineHttpRunHost,
  type WorkflowEditorDocument,
  type WorkflowExecutionSnapshot,
  type WorkflowWorkbenchArtifactAccess,
} from "@moritzbrantner/workflow-editor";
import { compileWorkflowEditorDocument } from "./compiler";
import { edgeValuesFixtureDocument } from "./edge-run-values.fixtures";

// Real connected acceptance for connection values (#258): Editor -> Workflow Engine's connected
// host -> Workflow Runner, from source checkouts and in-process. Node executors are deterministic
// test code; dispatch, execution order, fan-in, runner events, binary retention, artifact
// references, provenance and failure are the real packages'. The editor reads the run only through
// createWorkflowEngineHttpRunHost / createWorkflowEngineHttpResultsHost. Runs only where both
// sources are present (WORKFLOW_ENGINE_SOURCE / WORKFLOW_RUNNER_SOURCE or the sibling checkouts,
// see vitest.config.ts); CI has neither and skips it.
//
// Journey: test the design for real -> select connections: typed values, fan-in, a bounded large
// value, a withheld secret, the mesh file with its producer and consumers -> download its exact
// bytes -> a failing run reports the failure on the connection -> editing the design marks values
// stale -> the document is never changed.

const token = "edge-values-acceptance-token";
const meshBytes = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 8, 7, 6, 5, 4, 3, 2, 1]);
const records = [
  { region: "north", amountCents: 120_00, currency: "EUR" },
  { region: "south", amountCents: 75_50, currency: "EUR" },
];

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
    return `blob:acceptance/${downloads.length}`;
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  downloads = [];
});

const available = Boolean(createWorkflowEngine && createWorkflowEngineHost && createWorkflowRunner);
const valueSection = () => screen.getAllByRole("region", { name: "Connection value" })[0]!;

describe.skipIf(!available)("connection values (#258, real engine host and runner)", () => {
  test("inspects what flowed through connections of real runs, read-only", async () => {
    let tick = 0;
    const now = () => new Date(Date.UTC(2026, 11, 18, 9, 0, 0, tick++));
    let nextId = 0;
    const runner = createWorkflowRunner!({
      now,
      executors: {
        "auth.connect": () => ({ outputs: { apiToken: "wh-live-secret-1234" } }),
        "data.load": ({ inputs }) => ({
          outputs: {
            records: inputs.exportDate === "refuse" ? [] : records,
            count: inputs.exportDate === "refuse" ? 0 : records.length,
          },
        }),
        "geometry.terrain": ({ inputs }) => ({
          outputs: {
            heights: Array.from(
              { length: 12_000 },
              (_, index) => Math.round(Math.sin((index * Number(inputs.seed)) / 40) * 1000) / 1000,
            ),
            vertexCount: 4_096,
            mesh: meshBytes.slice(),
          },
        }),
        "data.publish": ({ inputs }) => {
          if ((inputs.records as unknown[]).length === 0) {
            throw new Error("The warehouse refused an empty batch.");
          }
          return { outputs: { receipt: { batchId: "batch-1" } } };
        },
        "data.summary": ({ inputs }) => ({
          outputs: { report: `totals ${(inputs.totals as number[]).join(", ")}` },
        }),
        "geometry.inspect": ({ inputs }) => ({
          outputs: { stats: { triangles: (inputs.mesh as Uint8Array).byteLength * 2 } },
        }),
      },
    });
    const dispatcher = {
      async dispatch(
        request: DispatchRequest,
        observer?: DispatchObserver,
      ): Promise<DispatchResult> {
        const result = await runner.dispatch({
          runId: request.runId,
          workflow: request.workflow,
          input: request.input,
          context: request.context,
          onEvent: (event) => observer?.onEvent(event),
        });
        if (
          result.status === "succeeded" ||
          result.status === "failed" ||
          result.status === "cancelled"
        ) {
          return result;
        }
        throw new Error(`Unexpected runner status ${result.status}.`);
      },
    };
    const engine = createWorkflowEngine!({
      dispatcher,
      now,
      createId: () => `id-${String(++nextId).padStart(3, "0")}`,
    });
    const errors: unknown[] = [];
    const host = createWorkflowEngineHost!({
      engine,
      token,
      now,
      onError: (error) => errors.push(error),
    });
    const server = await host.listen({ port: 0 });
    const runs = createWorkflowEngineHttpRunHost({ baseUrl: server.url, token });
    const results = createWorkflowEngineHttpResultsHost({ baseUrl: server.url, token });
    const document = structuredClone(edgeValuesFixtureDocument);
    const designBefore = structuredClone(document);
    const onDocumentChange = vi.fn();

    const testRun = async (exportDate: string) => {
      const started = await runs.startTestRun({
        documentId: "edge-values",
        workflow: compileWorkflowEditorDocument(document),
        input: { exportDate, seed: 3 },
        mode: "real",
      });
      await waitFor(async () =>
        expect(["succeeded", "failed"]).toContain((await results.results(started.runId)).state),
      );
      // The host started the run from this design, so it passes it as the run's document.
      return { ...(await results.snapshot(started.runId)), runDocument: document };
    };
    const view = (
      edgeId: string,
      execution: WorkflowExecutionSnapshot,
      access?: WorkflowWorkbenchArtifactAccess,
      shown: WorkflowEditorDocument = document,
    ) => (
      <WorkflowWorkbench
        document={shown}
        execution={execution}
        {...(access ? { artifactAccess: access } : {})}
        selectedEdgeId={edgeId}
        onDocumentChange={onDocumentChange}
      />
    );

    try {
      // 1. A real test run of the design; the editor reads its results from the host.
      const succeeded = await testRun("2026-12-17");
      expect(succeeded.state).toBe("succeeded");
      expect(succeeded.evidence).toBe("real");
      const access = results.artifactAccess();
      const { rerender } = render(view("e-count", succeeded, access));
      const show = screen.queryAllByRole("button", { name: "Show Inspector" });
      if (show.length) fireEvent.click(show[0]!);

      // 2. Typed values with fan-in, as the runner reported them.
      let section = valueSection();
      expect(section.dataset).toMatchObject({
        availability: "value",
        typeCheck: "match",
        evidence: "real",
        stale: "false",
      });
      expect(section.querySelector("pre")?.textContent).toBe("2");
      expect(section.textContent).toContain("One of 2 connections into this input");
      rerender(view("e-records", succeeded, access));
      expect(valueSection().querySelector("pre")?.textContent).toContain('"region": "north"');
      rerender(view("e-report", succeeded, access));
      expect(valueSection().querySelector("pre")?.textContent).toBe('"totals 2, 4096"');

      // 3. A large value is bounded; a secret-like value is withheld and never rendered.
      rerender(view("e-heights", succeeded, access));
      expect(valueSection().dataset.availability).toBe("truncated");
      rerender(view("e-token", succeeded, access));
      expect(valueSection().dataset.availability).toBe("redacted");
      expect(window.document.body.textContent).not.toContain("wh-live-secret");

      // 4. The mesh the host retained: real receipt, provenance, consumers and exact bytes.
      rerender(view("e-mesh-inspect", succeeded, access));
      section = valueSection();
      expect(section.dataset.valueKind).toBe("artifact");
      const sha256 = createHash("sha256").update(meshBytes).digest("hex");
      for (const text of ["model/gltf-binary", "16 B", sha256, "Terrain · mesh · attempt 1"]) {
        expect(section.textContent).toContain(text);
      }
      const lineage = within(section).getByRole("group", { name: "Lineage" });
      expect(
        within(lineage)
          .getAllByRole("listitem")
          .map((item) => item.textContent),
      ).toEqual(["→ Inspect mesh · Mesh(Succeeded)this connection", "→ Results · Mesh(Succeeded)"]);
      fireEvent.click(within(section).getByRole("button", { name: /^Download / }));
      await waitFor(() => expect(downloads).toHaveLength(1));
      expect(await blobBytes(downloads[0]!)).toEqual(meshBytes);

      // 5. A failing run: the connection out of the failed node says so.
      const failed = await testRun("refuse");
      expect(failed.state).toBe("failed");
      rerender(view("e-receipt", failed, access));
      expect(valueSection().dataset.availability).toBe("failed");
      expect(within(valueSection()).getByRole("alert").textContent).toContain(
        "The warehouse refused an empty batch.",
      );
      rerender(view("e-records", failed, access));
      expect(valueSection().querySelector("pre")?.textContent).toBe("[]");

      // 6. Editing the design after the run marks dependent values stale, others stay current.
      const edited: WorkflowEditorDocument = {
        ...document,
        nodes: document.nodes.map((node) =>
          node.id === "terrain" ? { ...node, data: { resolution: 128 } } : node,
        ),
      };
      rerender(view("e-mesh-inspect", succeeded, access, edited));
      expect(valueSection().dataset.stale).toBe("true");
      expect(valueSection().textContent).toContain("Terrain changed since this run.");
      rerender(view("e-records", succeeded, access, edited));
      expect(valueSection().dataset.stale).toBe("false");

      // 7. Inspection never changed the design.
      expect(onDocumentChange).not.toHaveBeenCalled();
      expect(document).toEqual(designBefore);
      expect(errors).toEqual([]);
    } finally {
      await server.close();
    }
  }, 60_000);
});
