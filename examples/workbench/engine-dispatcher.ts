/**
 * Workflow Engine dispatcher for the example workbench (#107): Workflow Runner with the data
 * pipeline's executors, real services for `real` runs and registered mocks for isolated
 * (`simulated`) test runs. Start the engine's demo host from a workflow-engine checkout with
 *
 *   WORKFLOW_ENGINE_HOST_TOKEN=<token> \
 *   WORKFLOW_ENGINE_DISPATCHER=../workflow-editor/examples/workbench/engine-dispatcher.ts \
 *   bun run host
 *
 * and open the workbench with `?engineHost=http://127.0.0.1:8790&engineToken=<token>`.
 *
 *   WORKFLOW_RUNNER_SOURCE      workflow-runner checkout, default ../workflow-runner next to this
 *                               repository (Workflow Runner has no git-install build)
 *   EXAMPLE_PIPELINE_DATA_DIR   the "real" services: the source reads `<dir>/<path>` (the node's
 *                               configured path, e.g. exports/sales-2026-10-18.csv); the sinks
 *                               append JSON lines to `<dir>/warehouse.jsonl` and
 *                               `<dir>/quarantine.jsonl`. Default ./example-pipeline-data
 */
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  createDataPipelineMockExecutors,
  createDataPipelineRealExecutors,
  createTestModeDispatcher,
  dataPipelineInternalExecutors,
  type ExampleSalesRecord,
} from "./src/data-pipeline-host";

const log = (message: string) => process.stdout.write(`[example-dispatcher] ${message}\n`);

export async function createDispatcher() {
  const runnerSource = resolve(
    process.env.WORKFLOW_RUNNER_SOURCE ??
      fileURLToPath(new URL("../../../workflow-runner", import.meta.url)),
  );
  const { createWorkflowRunner } = (await import(
    pathToFileURL(join(runnerSource, "src/index.ts")).href
  )) as { createWorkflowRunner: Parameters<typeof createTestModeDispatcher>[0]["createRunner"] };
  const dataDir = resolve(process.env.EXAMPLE_PIPELINE_DATA_DIR ?? "./example-pipeline-data");
  const append = async (file: string, records: ExampleSalesRecord[]) => {
    await mkdir(dataDir, { recursive: true });
    await appendFile(
      join(dataDir, file),
      records.map((record) => `${JSON.stringify(record)}\n`).join(""),
    );
  };
  log(`runner ${runnerSource}; real services in ${dataDir}`);
  return createTestModeDispatcher({
    createRunner: createWorkflowRunner,
    internal: dataPipelineInternalExecutors,
    real: createDataPipelineRealExecutors({
      readSalesExport: (path) => readFile(join(dataDir, path), "utf8"),
      appendToWarehouse: (records) => append("warehouse.jsonl", records),
      quarantine: (records) => append("quarantine.jsonl", records),
    }),
    mock: createDataPipelineMockExecutors((call) =>
      log(`mock ${call.kind} (${call.nodeId}) in ${call.runId}`),
    ),
    onDispatch: ({ runId, mode, maxWorkers }) =>
      log(
        `dispatch ${runId} ${mode}${maxWorkers === undefined ? "" : ` maxWorkers=${maxWorkers}`}`,
      ),
  });
}
