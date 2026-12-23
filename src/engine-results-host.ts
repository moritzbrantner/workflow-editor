import {
  createWorkflowExecutionSnapshotFromRunnerEvents,
  type WorkflowRunnerLifecycleEvent,
} from "./core-execution-events";
import type {
  WorkflowExecutionArtifact,
  WorkflowExecutionEvidence,
  WorkflowExecutionSnapshot,
} from "./core-execution";
import { createWorkflowExecutionPortValues } from "./core-execution-values";
import { isWorkflowExecutionArtifact } from "./core-workflow-outputs";
import { createWorkflowEngineHttpClient, type WorkflowEngineHttpConnection } from "./engine-http";
import { isRecord } from "./is-record";
import type { WorkflowWorkbenchArtifactAccess } from "./react/outputs-panel";

/**
 * A run's results as Workflow Engine's connected host serves them (`GET /v1/runs/:runId/results`,
 * engine `WorkflowRunResults`): named outputs keyed by End node port id, with file outputs as
 * artifact references, never bytes.
 */
export type WorkflowEngineHttpRunResults = {
  runId: string;
  workflowId: string;
  workflowVersion: number;
  workflowDigest: string;
  /** Engine run status: `queued`, `running`, `waiting`, `succeeded`, `failed`, `cancelled` or `interrupted`. */
  state: string;
  /** `historical` once the run can no longer change on its own. */
  mode: "live" | "historical";
  evidence: WorkflowExecutionEvidence;
  outputs: Record<string, unknown>;
  /** Every artifact the run retained, also those nested inside outputs. */
  artifacts: WorkflowExecutionArtifact[];
  /** Workflow Runner lifecycle events of the run; binaries are references or summaries. */
  events?: readonly unknown[];
  error?: unknown;
  finishedAt?: string;
};

/** Options of `createWorkflowEngineHttpResultsHost`. */
export type WorkflowEngineHttpResultsHostOptions = WorkflowEngineHttpConnection & {
  /** Names the host in messages. */
  label?: string;
};

/**
 * Run results and retained artifacts of a Workflow Engine connected host over HTTP (#102). The
 * host keeps the bytes; the editor reads them only when the user downloads one.
 */
export type WorkflowEngineHttpResultsHost = {
  label: string;
  /** The host's results of one run. */
  results(runId: string): Promise<WorkflowEngineHttpRunResults>;
  /** The run as an editor execution snapshot: node states, named outputs and evidence. */
  snapshot(runId: string): Promise<WorkflowExecutionSnapshot>;
  /** Every artifact the host retains (`GET /v1/artifacts`), oldest first. */
  listArtifacts(): Promise<WorkflowExecutionArtifact[]>;
  /**
   * The exact bytes of a retained artifact (`GET /v1/artifacts/:artifactId`). Rejects when the
   * host serves an artifact whose recorded SHA-256 differs from the reference.
   */
  read(artifact: WorkflowExecutionArtifact): Promise<Uint8Array>;
  /**
   * The workbench's `artifactAccess`: downloads through `read`, and `available` (for example the
   * last `listArtifacts()` answer) offered as typed inputs of compatible workflows.
   */
  artifactAccess(available?: readonly WorkflowExecutionArtifact[]): WorkflowWorkbenchArtifactAccess;
};

function parseResults(value: unknown, runId: string): WorkflowEngineHttpRunResults {
  if (
    !isRecord(value) ||
    value.runId !== runId ||
    typeof value.workflowId !== "string" ||
    typeof value.state !== "string" ||
    !isRecord(value.outputs) ||
    !Array.isArray(value.artifacts) ||
    (value.events !== undefined && !Array.isArray(value.events))
  ) {
    throw new Error(`The Workflow Engine host answered with unexpected results for run ${runId}.`);
  }
  return value as WorkflowEngineHttpRunResults;
}

/**
 * The editor execution snapshot of a Workflow Engine run's results: node states folded from the
 * runner events, the named outputs (artifact references included) and real/simulated evidence.
 */
export function createWorkflowExecutionSnapshotFromEngineResults(
  results: WorkflowEngineHttpRunResults,
): WorkflowExecutionSnapshot {
  const nodes = results.events
    ? createWorkflowExecutionSnapshotFromRunnerEvents(
        results.events.filter(
          (event): event is WorkflowRunnerLifecycleEvent =>
            isRecord(event) && typeof event.type === "string",
        ),
      )
    : undefined;
  return {
    ...nodes,
    runId: results.runId,
    evidence: results.evidence === "simulated" ? "simulated" : "real",
    outputs: results.outputs,
    // What each node output port produced (#258), bounded; retained files replace byte summaries.
    ...(results.events
      ? {
          portValues: createWorkflowExecutionPortValues(results.events, {
            artifacts: results.artifacts.filter(isWorkflowExecutionArtifact),
          }),
        }
      : {}),
    // Engine and editor share the state vocabulary; `interrupted` is shown as reported.
    state: results.state,
    mode: results.mode === "live" ? "live" : "historical",
    nodes: nodes?.nodes ?? {},
  };
}

/**
 * Connects run inspection and artifact downloads to a Workflow Engine host
 * (`createWorkflowEngineHost`, engine #71) over HTTP: `GET /v1/runs/:runId/results`,
 * `GET /v1/artifacts` and `GET /v1/artifacts/:artifactId`. The host retains the bytes and serves
 * them on demand; the editor stores no files (Decision Atlas 5.15).
 */
export function createWorkflowEngineHttpResultsHost(
  options: WorkflowEngineHttpResultsHostOptions,
): WorkflowEngineHttpResultsHost {
  const client = createWorkflowEngineHttpClient(options);

  const results = async (runId: string) =>
    parseResults(await client.json(`/v1/runs/${encodeURIComponent(runId)}/results`), runId);

  const read = async (artifact: WorkflowExecutionArtifact) => {
    const response = await client.send(`/v1/artifacts/${encodeURIComponent(artifact.artifactId)}`);
    const served = response.headers.get("x-artifact-sha256");
    if (served && artifact.sha256 && served.toLowerCase() !== artifact.sha256.toLowerCase()) {
      throw new Error(
        `The Workflow Engine host serves a different file as ${artifact.name ?? artifact.artifactId}.`,
      );
    }
    return new Uint8Array(await response.arrayBuffer());
  };

  return {
    label: options.label ?? "Workflow Engine",
    results,
    async snapshot(runId) {
      return createWorkflowExecutionSnapshotFromEngineResults(await results(runId));
    },
    async listArtifacts() {
      const body = await client.json("/v1/artifacts");
      if (!isRecord(body) || !Array.isArray(body.artifacts)) {
        throw new Error("The Workflow Engine host answered with an unexpected artifact list.");
      }
      return body.artifacts.filter(isWorkflowExecutionArtifact);
    },
    read,
    artifactAccess(available = []) {
      return { read, available };
    },
  };
}
