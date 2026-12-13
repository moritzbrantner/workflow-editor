/**
 * Host composition for testing the data pipeline example (#107, Decision Atlas 5.17). It belongs
 * to the workflow host, not the editor: Workflow Runner executes the compiled workflow, and this
 * module only chooses which executors the runner gets for a run.
 *
 * The pipeline's external operations are its CSV source and its two sinks. A `real` run uses the
 * host's actual services for them; a `simulated` (isolated) run swaps them for registered
 * deterministic mocks that never contact or change anything outside the run. Pure steps
 * (normalize, validate) and the runner's built-in control nodes run the same in both modes. The
 * runner is injected, so this file needs no Workflow Runner build: the example's engine dispatcher
 * (`examples/workbench/engine-dispatcher.ts`) and the connected acceptance test both pass
 * `createWorkflowRunner` from a source checkout.
 */

export type ExampleSalesCsvRow = { region: string; amount: string; currency: string };
export type ExampleSalesRecord = { region: string; amountCents: number; currency: string };

/** The part of Workflow Runner's executor context these executors use. */
export type ExampleNodeExecutorContext = {
  runId: string;
  node: { id: string; kind: string; data?: Record<string, unknown> };
  inputs: Readonly<Record<string, unknown>>;
};
export type ExampleNodeExecutor = (
  context: ExampleNodeExecutorContext,
) => { outputs: Record<string, unknown> } | Promise<{ outputs: Record<string, unknown> }>;
type Executors = Record<string, ExampleNodeExecutor>;

/** The external services a real run reaches: a sales export store and the warehouse. */
export type DataPipelineServices = {
  /** CSV text of the export at the source node's configured path. */
  readSalesExport(path: string): Promise<string>;
  appendToWarehouse(records: ExampleSalesRecord[]): Promise<void>;
  quarantine(records: ExampleSalesRecord[]): Promise<void>;
};

/** One mocked external effect an isolated run recorded instead of performing it. */
export type DataPipelineMockCall = {
  runId: string;
  kind: string;
  nodeId: string;
  records?: number;
};

/** Node kinds of the pipeline that reach outside the run. */
export const dataPipelineExternalKinds = [
  "data.source.csv",
  "data.sink.warehouse",
  "data.sink.quarantine",
] as const;

/** The deterministic rows every isolated run reads instead of the real export. */
export const dataPipelineSampleRows: readonly ExampleSalesCsvRow[] = [
  { region: "north", amount: "120.50", currency: "EUR" },
  { region: "south", amount: "80.00", currency: "EUR" },
];

/** Parses `region,amount,currency` CSV with a header row. */
export function parseSalesCsv(text: string): ExampleSalesCsvRow[] {
  const [, ...lines] = text.trim().split(/\r?\n/u);
  return lines
    .filter((line) => line.trim())
    .map((line) => {
      const [region = "", amount = "", currency = ""] = line.split(",").map((cell) => cell.trim());
      return { region, amount, currency };
    });
}

const recordsOf = (value: unknown) => (Array.isArray(value) ? value : []) as ExampleSalesRecord[];

/** Normalize and validate: pure steps that run the same in isolated and real runs. */
export const dataPipelineInternalExecutors: Executors = {
  "data.transform.map": ({ inputs }) => ({
    outputs: {
      records: (Array.isArray(inputs.rows) ? (inputs.rows as ExampleSalesCsvRow[]) : []).map(
        (row) => ({
          region: row.region,
          amountCents: Math.round(Number(row.amount) * 100),
          currency: row.currency || String(inputs.currency ?? "EUR"),
        }),
      ),
    },
  }),
  "data.validate": ({ inputs }) => {
    const records = recordsOf(inputs.records);
    return {
      outputs: {
        records,
        valid: records.every(
          (record) =>
            (record.currency === "EUR" || record.currency === "USD") &&
            Number.isSafeInteger(record.amountCents) &&
            record.amountCents >= 0,
        ),
      },
    };
  },
};

/** The external operations backed by the host's actual services. */
export function createDataPipelineRealExecutors(services: DataPipelineServices): Executors {
  return {
    "data.source.csv": async ({ node }) => ({
      outputs: { rows: parseSalesCsv(await services.readSalesExport(String(node.data?.path))) },
    }),
    "data.sink.warehouse": async ({ inputs }) => {
      await services.appendToWarehouse(recordsOf(inputs.records));
      return { outputs: {} };
    },
    "data.sink.quarantine": async ({ inputs }) => {
      await services.quarantine(recordsOf(inputs.records));
      return { outputs: {} };
    },
  };
}

/**
 * Registered mocks for the external operations: the source returns the sample rows and the sinks
 * only report what they would have written. Nothing outside the run is contacted or changed.
 */
export function createDataPipelineMockExecutors(
  onCall: (call: DataPipelineMockCall) => void = () => {},
): Executors {
  return {
    "data.source.csv": ({ runId, node }) => {
      onCall({ runId, kind: node.kind, nodeId: node.id });
      return { outputs: { rows: structuredClone(dataPipelineSampleRows) } };
    },
    "data.sink.warehouse": ({ runId, node, inputs }) => {
      onCall({
        runId,
        kind: node.kind,
        nodeId: node.id,
        records: recordsOf(inputs.records).length,
      });
      return { outputs: {} };
    },
    "data.sink.quarantine": ({ runId, node, inputs }) => {
      onCall({
        runId,
        kind: node.kind,
        nodeId: node.id,
        records: recordsOf(inputs.records).length,
      });
      return { outputs: {} };
    },
  };
}

/** The part of Workflow Engine's dispatch request this dispatcher reads. */
export type ExampleDispatchRequest = {
  runId: string;
  workflow: unknown;
  input?: Record<string, unknown>;
  context?: Record<string, unknown>;
  mode?: "real" | "simulated";
  maxWorkers?: number;
  resume?: unknown;
};

type ExampleRunner = { dispatch(request: Record<string, unknown>): Promise<unknown> };

/**
 * A Workflow Engine dispatcher that runs every attempt through Workflow Runner, with the external
 * operations' real executors for `real` runs and their registered mocks for `simulated` ones. Each
 * external kind must have both, so an isolated run can never fall back to a real service. The
 * run's `maxWorkers` goes to the runner unchanged; simulated results are reported as such.
 */
export function createTestModeDispatcher({
  createRunner,
  internal = {},
  real,
  mock,
  onDispatch,
}: {
  createRunner: (options: { executors: Executors }) => ExampleRunner;
  internal?: Executors;
  real: Executors;
  mock: Executors;
  onDispatch?: (request: {
    runId: string;
    mode: "real" | "simulated";
    maxWorkers?: number;
  }) => void;
}) {
  const unmocked = Object.keys(real).filter((kind) => !mock[kind]);
  const unbacked = Object.keys(mock).filter((kind) => !real[kind]);
  if (unmocked.length || unbacked.length) {
    throw new Error(
      `Every external operation needs a real executor and a registered mock: ${[...unmocked, ...unbacked].join(", ")}.`,
    );
  }
  const connected = createRunner({ executors: { ...internal, ...real } });
  const isolated = createRunner({ executors: { ...internal, ...mock } });
  return {
    async dispatch(
      request: ExampleDispatchRequest,
      observer?: { onEvent(event: unknown): void },
    ): Promise<never> {
      const simulated = request.mode === "simulated";
      onDispatch?.({
        runId: request.runId,
        mode: simulated ? "simulated" : "real",
        ...(request.maxWorkers === undefined ? {} : { maxWorkers: request.maxWorkers }),
      });
      const result = await (simulated ? isolated : connected).dispatch({
        runId: request.runId,
        workflow: request.workflow,
        ...(request.input ? { input: request.input } : {}),
        ...(request.context ? { context: request.context } : {}),
        ...(request.maxWorkers === undefined ? {} : { maxWorkers: request.maxWorkers }),
        ...(request.resume ? { resume: request.resume } : {}),
        onEvent: (event: unknown) => observer?.onEvent(event),
      });
      return (simulated ? { ...(result as object), simulated: true } : result) as never;
    },
  };
}
