import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { appendFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { useEffect, useRef, useState } from "react";

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { createWorkflowEngine, createWorkflowEngineHost } from "workflow-engine-source";
import { createWorkflowRunner } from "workflow-runner-source";

import {
  WorkflowEditor,
  createWorkflowEditorEntry,
  createWorkflowEditorLibrary,
  createWorkflowEngineHttpRunHost,
  createWorkflowEngineHttpTriggerHost,
  type WorkflowEditorDocument,
  type WorkflowEditorLibrary,
  type WorkflowEditorLibraryLoadResult,
  type WorkflowEngineHttpRunFollower,
  type WorkflowEngineHttpRunHost,
  type WorkflowEngineHttpTriggerHost,
  type WorkflowExecutionSnapshot,
} from "@moritzbrantner/workflow-editor";
import {
  createDataPipelineMockExecutors,
  createDataPipelineRealExecutors,
  createTestModeDispatcher,
  dataPipelineInternalExecutors,
  type DataPipelineMockCall,
  type ExampleSalesRecord,
} from "../examples/workbench/src/data-pipeline-host";
import { describeTestRun } from "../examples/workbench/src/engine-host";
import {
  dataPipelineDocument,
  dataPipelineExampleId,
  dataPipelineInputProfiles,
} from "../examples/workbench/src/reference-examples";
import { compileWorkflowEditorDocument } from "./compiler";

// Real connected acceptance for #107 (Decision Atlas 5.17): Editor -> Workflow Engine's connected
// host (engine #74: `mode` and `maxWorkers` on manual runs) -> Workflow Runner, all from source
// checkouts and in-process. The host's dispatcher is the example workbench's composition
// (examples/workbench/src/data-pipeline-host.ts): the runner gets the data pipeline's real
// external executors for `real` runs and its registered deterministic mocks for `simulated` ones.
// The "real" services are a local fixture: a CSV export and a JSON-lines warehouse in a temporary
// directory. The editor reaches the host only through createWorkflowEngineHttpRunHost and
// createWorkflowEngineHttpTriggerHost. Workflow Engine and Workflow Runner are private packages
// without a git-install build, so this test runs only where both sources are present:
// WORKFLOW_ENGINE_SOURCE / WORKFLOW_RUNNER_SOURCE, or the sibling checkouts ../workflow-engine and
// ../workflow-runner (see vitest.config.ts). CI has neither and skips it.
//
// Journey: open the data-pipeline example with its sample input profile and a daily schedule ->
// activate the schedule on the host (version 1) -> Test from the toolbar -> isolated test with 2
// workers: the unchanged design reuses version 1, deterministic simulated output from the mocks,
// no real service touched, node outcomes and simulated provenance shown -> the same isolated test
// again gives the same output -> real test of the same version with 1 worker: the fixture export
// is read and the warehouse file written, real provenance -> worker counts reached the dispatcher
// and the runner -> the trigger registry, the activation and the design never changed -> edit the
// source's export path in the inspector -> isolated and real tests register and run the edited
// design as version 2 without activating it (#271) -> the trigger registry and activation are
// unchanged, and the schedule still fires version 1 with the old export path.

const token = "test-runs-acceptance-token";

function memoryStorage() {
  let saved: WorkflowEditorLibrary | undefined;
  return {
    get saved() {
      return saved;
    },
    storage: {
      loadLibrary: async (): Promise<WorkflowEditorLibraryLoadResult> =>
        saved ? { status: "loaded", library: structuredClone(saved) } : { status: "empty" },
      saveLibrary: vi.fn(async (library: WorkflowEditorLibrary) => {
        saved = structuredClone(library);
      }),
    },
  };
}

/** What a reload would restore of the design: documents and their version history. */
const designOf = (library: WorkflowEditorLibrary | undefined) =>
  library?.documents.map((entry) => ({
    id: entry.id,
    document: entry.document,
    versions: entry.versions,
  }));

const compile = (document: WorkflowEditorDocument<unknown, unknown>) =>
  compileWorkflowEditorDocument(document as WorkflowEditorDocument);

/** The data pipeline with a live daily schedule that runs the sample day's inputs. */
function scheduledPipeline() {
  const document = dataPipelineDocument();
  document.triggers = [
    { id: "daily", type: "cron", cron: "0 6 * * *", inputProfileId: "sample-day" },
  ];
  return document;
}

/** Lets the inspector edit the CSV source's export path, as a host's node template would. */
const nodeTemplates = [
  {
    id: "sales-csv",
    label: "Sales CSV",
    kind: "data.source.csv",
    inspectorFields: [{ path: "path", label: "Export path", kind: "text" as const }],
  },
];

/** The example workbench's composition: Test starts through the run host and is followed. */
function ConnectedEditor({
  library,
  storage,
  triggers,
  runs,
}: {
  library: WorkflowEditorLibrary;
  storage: ReturnType<typeof memoryStorage>["storage"];
  triggers: WorkflowEngineHttpTriggerHost;
  runs: WorkflowEngineHttpRunHost;
}) {
  const [execution, setExecution] = useState<WorkflowExecutionSnapshot>();
  const follower = useRef<WorkflowEngineHttpRunFollower | undefined>(undefined);
  useEffect(() => () => follower.current?.stop(), []);
  return (
    <WorkflowEditor
      initialLibrary={library}
      storage={storage}
      nodeTemplates={nodeTemplates}
      triggerActivation={triggers}
      execution={execution}
      onTestWorkflow={async (values, _profile, options, { documentId, document }) => {
        const started = await runs.startTestRun({
          documentId,
          workflow: compile(document),
          input: values,
          ...options,
        });
        follower.current?.stop();
        follower.current = runs.follow(started.runId, {
          intervalMs: 20,
          onUpdate: (update) => setExecution(update.snapshot),
        });
        return describeTestRun(started, options);
      }}
    />
  );
}

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class ResizeObserver {
      disconnect() {}
      observe() {}
      unobserve() {}
    },
  );
});

afterEach(() => cleanup());

const first = (elements: HTMLElement[]) => elements[0]!;
const inputsRegion = () => first(screen.getAllByRole("region", { name: "Inputs" }));
const outputsRegion = () => first(screen.getAllByRole("region", { name: "Outputs" }));
const testSection = () => within(inputsRegion()).getByRole("group", { name: "Test run" });
const startedRunId = async (kind: "isolated" | "real", previous?: string, version = 1) => {
  let runId = "";
  await waitFor(() => {
    const text = within(testSection()).getByRole("status").textContent ?? "";
    const match = new RegExp(
      `Started ${kind} test run (\\S+) of data-pipeline v${version} `,
      "u",
    ).exec(text);
    expect(match?.[1]).toBeTruthy();
    expect(match![1]).not.toBe(previous);
    runId = match![1]!;
  });
  return runId;
};
/** Selects the CSV source on the canvas, which opens its inspector. */
const selectSalesSource = () => {
  const node = document.querySelector<HTMLElement>(
    "[data-slot='workflow-builder-node'][data-node-id='sales-source']",
  );
  fireEvent.click(within(node!).getByRole("button", { name: "Sales CSV" }));
};
const runResults = () =>
  outputsRegion().querySelector<HTMLElement>("[data-slot='workflow-run-results']");

const available = Boolean(createWorkflowEngine && createWorkflowEngineHost && createWorkflowRunner);

describe.skipIf(!available)(
  "isolated and real test runs (#107, real engine host and runner)",
  () => {
    test("tests the data pipeline isolated with mocks and for real against a local fixture", async () => {
      let tick = 0;
      const now = () => new Date(Date.UTC(2026, 11, 13, 9, 0, 0, tick++));
      let nextId = 0;

      // The "real" external services: a local export store and warehouse in a temporary directory.
      const fixture = mkdtempSync(join(tmpdir(), "workflow-editor-test-runs-"));
      mkdirSync(join(fixture, "exports"));
      writeFileSync(
        join(fixture, "exports/sales-2026-10-18.csv"),
        "region,amount,currency\nwest,42.10,EUR\neast,7.25,USD\n",
      );
      const warehouseFile = join(fixture, "warehouse.jsonl");
      const quarantineFile = join(fixture, "quarantine.jsonl");
      const realCalls: string[] = [];
      const mockCalls: DataPipelineMockCall[] = [];
      const dispatches: Array<{ runId: string; mode: string; maxWorkers?: number }> = [];
      const runnerWorkers: Array<{ runId: string; maxWorkers: number }> = [];
      const dispatcher = createTestModeDispatcher({
        createRunner: (options) => {
          const runner = createWorkflowRunner!({ ...options, now } as Parameters<
            NonNullable<typeof createWorkflowRunner>
          >[0]);
          return {
            dispatch: (request) =>
              runner.dispatch({
                ...(request as Parameters<typeof runner.dispatch>[0]),
                onEvent: (event) => {
                  if (event.type === "run.started") {
                    runnerWorkers.push({ runId: event.runId, maxWorkers: event.maxWorkers });
                  }
                  (request.onEvent as ((event: unknown) => void) | undefined)?.(event);
                },
              }),
          };
        },
        internal: dataPipelineInternalExecutors,
        real: createDataPipelineRealExecutors({
          readSalesExport: async (path) => {
            realCalls.push(`read ${path}`);
            return readFile(join(fixture, path), "utf8");
          },
          appendToWarehouse: async (records: ExampleSalesRecord[]) => {
            realCalls.push(`warehouse ${records.length}`);
            await appendFile(warehouseFile, records.map((r) => `${JSON.stringify(r)}\n`).join(""));
          },
          quarantine: async (records: ExampleSalesRecord[]) => {
            realCalls.push(`quarantine ${records.length}`);
            await appendFile(quarantineFile, records.map((r) => `${JSON.stringify(r)}\n`).join(""));
          },
        }),
        mock: createDataPipelineMockExecutors((call) => mockCalls.push(call)),
        onDispatch: (request) => dispatches.push(request),
      });
      const errors: unknown[] = [];
      const engine = createWorkflowEngine!({
        dispatcher: dispatcher as never,
        now,
        createId: () => `id-${String(++nextId).padStart(3, "0")}`,
      });
      const host = createWorkflowEngineHost!({
        engine,
        token,
        now,
        onError: (error) => errors.push(error),
      });
      const server = await host.listen({ port: 0 });
      const triggers = createWorkflowEngineHttpTriggerHost({
        baseUrl: server.url,
        token,
        label: "Local Workflow Engine",
        compile,
      });
      const runs = createWorkflowEngineHttpRunHost({ baseUrl: server.url, token });

      try {
        // 1. Open the data-pipeline example (#22) with its sample input profile, as Pages seeds it,
        // and a daily schedule that runs the sample day.
        const store = memoryStorage();
        const library = createWorkflowEditorLibrary({
          activeDocumentId: dataPipelineExampleId,
          documents: [
            createWorkflowEditorEntry({
              id: dataPipelineExampleId,
              name: "Sales Data Pipeline",
              document: scheduledPipeline(),
              inputProfiles: dataPipelineInputProfiles,
            }),
          ],
        });
        render(
          <ConnectedEditor
            library={library}
            storage={store.storage}
            triggers={triggers}
            runs={runs}
          />,
        );
        await waitFor(() => expect(store.storage.saveLibrary).toHaveBeenCalled());
        const designBefore = structuredClone(designOf(store.saved));

        // 2. Activate the daily schedule: the host registers version 1 and pins the trigger to it.
        const test = await screen.findByRole("button", { name: "Test" });
        fireEvent.click(test);
        const triggersPanel = first(screen.getAllByRole("region", { name: "Triggers" }));
        await act(async () => {
          fireEvent.click(within(triggersPanel).getByRole("button", { name: "Activate triggers" }));
        });
        await waitFor(() =>
          expect(within(triggersPanel).getByText("Triggers activated.")).toBeTruthy(),
        );
        const triggerRegistry = structuredClone(engine.listTriggers());
        const activation = structuredClone(host.inspect(dataPipelineExampleId));
        expect(triggerRegistry).toEqual([
          expect.objectContaining({
            type: "cron",
            cron: "0 6 * * *",
            workflowId: dataPipelineExampleId,
            workflowVersion: 1,
            enabled: true,
          }),
        ]);
        expect(activation).toMatchObject({
          workflowVersion: 1,
          triggers: [{ triggerId: "daily", state: "active" }],
        });
        expect(engine.listRuns()).toEqual([]);

        // 3. The toolbar's Test command lands on the mode choice; isolated is the default.
        fireEvent.click(screen.getByRole("button", { name: "Test" }));
        const isolated = within(testSection()).getByRole("radio", { name: /^Isolated/u });
        await waitFor(() => expect(document.activeElement).toBe(isolated));
        expect((isolated as HTMLInputElement).checked).toBe(true);
        // The sample profile fills the typed form.
        fireEvent.change(within(inputsRegion()).getByLabelText("Input profile"), {
          target: { value: "sample-day" },
        });
        expect(
          (within(inputsRegion()).getByLabelText("Input Export date") as HTMLInputElement).value,
        ).toBe("2026-10-18");

        // 4. Isolated test with an exact worker count: mocks only, simulated provenance.
        fireEvent.change(within(testSection()).getByLabelText("Test workers"), {
          target: { value: "2" },
        });
        fireEvent.click(within(testSection()).getByRole("button", { name: "Run isolated test" }));
        const isolatedRun = await startedRunId("isolated");
        await waitFor(() => expect(runResults()?.dataset.runId).toBe(isolatedRun), {
          timeout: 5000,
        });
        await waitFor(() => expect(runResults()?.dataset.evidence).toBe("simulated"));
        expect(runResults()!.textContent).toContain(
          "Simulated results from an isolated test with mocked operations.",
        );
        expect(runResults()!.textContent).toContain("Effective workers: up to 2 at once");
        const isolatedResults = engine.getRunResults(isolatedRun)!;
        expect(isolatedResults).toMatchObject({ state: "succeeded", evidence: "simulated" });
        // Deterministic output from the registered mock source.
        expect(isolatedResults.outputs.results).toEqual({
          records: [
            { region: "north", amountCents: 12050, currency: "EUR" },
            { region: "south", amountCents: 8000, currency: "EUR" },
          ],
          valid: true,
        });
        // The editor shows the End node's named outputs, type-checked, for the simulated run.
        const shownRecords = within(runResults()!).getByRole("listitem", {
          name: "Result Records",
        });
        expect(shownRecords.textContent).toContain('"amountCents": 12050');
        expect(
          within(runResults()!).getByRole("listitem", { name: "Result Valid" }).textContent,
        ).toContain("true");
        expect(
          within(runResults()!).queryByRole("listitem", { name: "Result warehouse" }),
        ).toBeNull();
        // The mock executors ran; no real service was touched.
        expect(mockCalls).toEqual([
          { runId: isolatedRun, kind: "data.source.csv", nodeId: "sales-source" },
          { runId: isolatedRun, kind: "data.sink.warehouse", nodeId: "warehouse", records: 2 },
        ]);
        expect(realCalls).toEqual([]);
        expect(existsSync(warehouseFile)).toBe(false);
        // Node outcomes are shown on the canvas: the valid batch skipped quarantine.
        expect(screen.getAllByText("Succeeded").length).toBeGreaterThan(0);
        expect(screen.getAllByText("Skipped").length).toBeGreaterThan(0);

        // 5. The same isolated test again: the same output.
        fireEvent.click(within(testSection()).getByRole("button", { name: "Run isolated test" }));
        const repeatRun = await startedRunId("isolated", isolatedRun);
        await waitFor(() => expect(engine.getRunResults(repeatRun)?.state).toBe("succeeded"), {
          timeout: 5000,
        });
        expect(engine.getRunResults(repeatRun)!.outputs).toEqual(isolatedResults.outputs);
        expect(realCalls).toEqual([]);

        // 6. Real test of the same registered version with 1 worker, after the explicit warning.
        fireEvent.click(within(testSection()).getByRole("radio", { name: /^Real/u }));
        const runReal = within(testSection()).getByRole("button", { name: "Run real test" });
        const warning = document.getElementById(runReal.getAttribute("aria-describedby") ?? "");
        expect(warning?.textContent).toContain("it may cost money and change external systems");
        fireEvent.change(within(testSection()).getByLabelText("Test workers"), {
          target: { value: "1" },
        });
        fireEvent.click(runReal);
        const realRun = await startedRunId("real");
        await waitFor(() => expect(runResults()?.dataset.runId).toBe(realRun), { timeout: 5000 });
        await waitFor(() => expect(runResults()?.dataset.evidence).toBe("real"));
        expect(runResults()!.textContent).toContain("Results reported by the connected host.");
        expect(runResults()!.textContent).not.toContain("Simulated results");
        expect(runResults()!.textContent).toContain("Effective workers: up to 1 at once");
        const realResults = engine.getRunResults(realRun)!;
        expect(realResults).toMatchObject({
          state: "succeeded",
          evidence: "real",
          workflowVersion: isolatedResults.workflowVersion,
          workflowDigest: isolatedResults.workflowDigest,
        });
        expect(realResults.outputs.results).toEqual({
          records: [
            { region: "west", amountCents: 4210, currency: "EUR" },
            { region: "east", amountCents: 725, currency: "USD" },
          ],
          valid: true,
        });
        // Actual invocation, evidenced independently by the fixture's files.
        expect(realCalls).toEqual(["read exports/sales-2026-10-18.csv", "warehouse 2"]);
        expect(
          readFileSync(warehouseFile, "utf8")
            .trim()
            .split("\n")
            .map((line) => JSON.parse(line) as unknown),
        ).toEqual((realResults.outputs.results as { records: unknown }).records);
        expect(existsSync(quarantineFile)).toBe(false);
        expect(mockCalls).toHaveLength(4);

        // 7. The worker counts reached the dispatcher and the runner applied them.
        expect(dispatches).toEqual([
          { runId: isolatedRun, mode: "simulated", maxWorkers: 2 },
          { runId: repeatRun, mode: "simulated", maxWorkers: 2 },
          { runId: realRun, mode: "real", maxWorkers: 1 },
        ]);
        expect(runnerWorkers).toEqual([
          { runId: isolatedRun, maxWorkers: 2 },
          { runId: repeatRun, maxWorkers: 2 },
          { runId: realRun, maxWorkers: 1 },
        ]);

        // 8. Tests never touched automation or the design; the unchanged design reused version 1.
        expect(engine.listTriggers()).toEqual(triggerRegistry);
        expect(host.inspect(dataPipelineExampleId)).toEqual(activation);
        expect(engine.listWorkflowVersions(dataPipelineExampleId)).toHaveLength(1);
        expect(engine.listRuns().every((run) => run.triggerId === undefined)).toBe(true);
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(designOf(store.saved)).toEqual(designBefore);
        for (const undo of screen.getAllByRole("button", { name: "Undo" })) {
          expect((undo as HTMLButtonElement).disabled).toBe(true);
        }

        // 9. Edit the design: the source now reads another export. Nothing is activated.
        writeFileSync(
          join(fixture, "exports/sales-2026-10-19.csv"),
          "region,amount,currency\nnorth,3.00,EUR\n",
        );
        selectSalesSource();
        const exportPath = await waitFor(() => first(screen.getAllByLabelText("Export path")));
        expect((exportPath as HTMLInputElement).value).toBe("exports/sales-2026-10-18.csv");
        fireEvent.change(exportPath, { target: { value: "exports/sales-2026-10-19.csv" } });
        fireEvent.click(first(screen.getAllByRole("button", { name: "Apply" })));
        await waitFor(() =>
          expect(
            store.saved?.documents[0]?.document.nodes.find((node) => node.id === "sales-source")
              ?.data,
          ).toEqual({ path: "exports/sales-2026-10-19.csv" }),
        );

        // 10. An isolated test of the edited design registers it as version 2 and runs exactly it.
        fireEvent.click(screen.getByRole("button", { name: "Test" }));
        fireEvent.click(within(testSection()).getByRole("radio", { name: /^Isolated/u }));
        fireEvent.click(within(testSection()).getByRole("button", { name: "Run isolated test" }));
        const editedIsolatedRun = await startedRunId("isolated", realRun, 2);
        await waitFor(
          () => expect(engine.getRunResults(editedIsolatedRun)?.state).toBe("succeeded"),
          { timeout: 5000 },
        );
        const versions = engine.listWorkflowVersions(dataPipelineExampleId);
        expect(versions.map((version) => version.version)).toEqual([1, 2]);
        const sourceOf = (version: number) =>
          (
            versions.find((definition) => definition.version === version)!.workflow as {
              nodes: Array<{ id: string; data?: unknown }>;
            }
          ).nodes.find((node) => node.id === "sales-source")?.data;
        expect(sourceOf(1)).toEqual({ path: "exports/sales-2026-10-18.csv" });
        expect(sourceOf(2)).toEqual({ path: "exports/sales-2026-10-19.csv" });
        expect(engine.getRunResults(editedIsolatedRun)).toMatchObject({
          evidence: "simulated",
          workflowVersion: 2,
          workflowDigest: versions[1]!.digest,
        });
        expect(realCalls).toHaveLength(2);

        // 11. A real test of the edited design runs version 2 too and reads the new export.
        fireEvent.click(within(testSection()).getByRole("radio", { name: /^Real/u }));
        fireEvent.click(within(testSection()).getByRole("button", { name: "Run real test" }));
        const editedRealRun = await startedRunId("real", editedIsolatedRun, 2);
        await waitFor(() => expect(engine.getRunResults(editedRealRun)?.state).toBe("succeeded"), {
          timeout: 5000,
        });
        expect(engine.getRunResults(editedRealRun)).toMatchObject({
          evidence: "real",
          workflowVersion: 2,
          outputs: {
            results: { records: [{ region: "north", amountCents: 300, currency: "EUR" }] },
          },
        });
        expect(realCalls.slice(2)).toEqual(["read exports/sales-2026-10-19.csv", "warehouse 1"]);
        expect(engine.listWorkflowVersions(dataPipelineExampleId)).toHaveLength(2);

        // 12. The trigger registry, its pinned version and the activation are unchanged, and the
        // daily schedule still fires version 1, which reads the old export.
        expect(engine.listTriggers()).toEqual(triggerRegistry);
        expect(host.inspect(dataPipelineExampleId)).toEqual(activation);
        const scheduled = await host.ticker.observe(new Date("2026-12-14T06:00:10.000Z"));
        expect(scheduled).toEqual([
          expect.objectContaining({
            triggerId: triggerRegistry[0]!.id,
            workflowVersion: 1,
          }),
        ]);
        await waitFor(
          () => expect(engine.getRunResults(scheduled[0]!.id)?.state).toBe("succeeded"),
          { timeout: 5000 },
        );
        expect(engine.getRunResults(scheduled[0]!.id)).toMatchObject({
          workflowVersion: 1,
          workflowDigest: versions[0]!.digest,
        });
        expect(realCalls.slice(4)).toEqual(["read exports/sales-2026-10-18.csv", "warehouse 2"]);

        expect(errors).toEqual([]);
      } finally {
        await server.close();
        rmSync(fixture, { recursive: true, force: true });
      }
    });
  },
);
