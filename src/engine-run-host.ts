import type { CompiledWorkflow } from "./compiler";
import type { CompiledWorkflowHumanTask } from "./core-human-tasks";
import { createWorkflowExecutionSnapshotFromLiveRun } from "./core-execution-events";
import type { WorkflowExecutionSnapshot } from "./core-execution";
import {
  createWorkflowEngineHttpClient,
  isRecord,
  isWorkflowEngineWorkflowId,
  toWorkflowEngineWorkflowId,
  workflowEngineHttpErrorOf,
  type WorkflowEngineHttpConnection,
} from "./engine-http";
import {
  createWorkflowExecutionSnapshotFromEngineResults,
  type WorkflowEngineHttpRunResults,
} from "./engine-results-host";
import type {
  WorkflowWorkbenchHumanTaskResponse,
  WorkflowWorkbenchPendingHumanTask,
} from "./react/human-task-panel";

/** `POST /v1/workflows/:workflowId/runs` answer: the run the host started (engine #74). */
export type WorkflowEngineHttpStartedRun = {
  runId: string;
  workflowId: string;
  workflowVersion: number;
  mode: "real" | "simulated";
};

/** What to run: a workflow by engine id or by the library entry id the editor passes. */
export type WorkflowEngineHttpRunRequest = {
  /** Engine workflow id; defaults to the one derived from `documentId`. */
  workflowId?: string;
  /** Library entry id, as `WorkflowEditor`'s `onRunWorkflow` context passes it. */
  documentId?: string;
  /** Typed input values, for example the Inputs panel's validated values. */
  input?: Record<string, unknown>;
  mode?: "real" | "simulated";
  maxWorkers?: number;
  /** Pins a registered version; otherwise the host runs the version it last activated. */
  workflowVersion?: number;
};

/**
 * One test run of the open document (Decision Atlas 5.17, #107). The host must already have the
 * document's exact compiled workflow registered; the test pins that version and never activates
 * or fires triggers.
 */
export type WorkflowEngineHttpTestRunRequest = Omit<
  WorkflowEngineHttpRunRequest,
  "mode" | "workflowVersion"
> & {
  /** `simulated` runs registered mock external operations; `real` the actual services. */
  mode: "real" | "simulated";
  /** The open document compiled as it was for activation; compared with the registered digest. */
  workflow: CompiledWorkflow;
};

/**
 * `GET /v1/runs/:runId/live` (engine #76): node states of the run. `live` is true while the host
 * dispatches it; otherwise the status is the persisted one and a waiting task's node is
 * `suspended`.
 */
export type WorkflowEngineHttpLiveRunStatus = {
  runId: string;
  workflowId: string;
  workflowVersion: number;
  status: string;
  nodes: Record<string, { state: string; attempt?: number; updatedAt?: string }>;
  observations?: number;
  live: boolean;
};

/** `POST /v1/runs/:runId/tasks/:taskId/response` answer: the same run, resuming. */
export type WorkflowEngineHttpTaskResponseResult = {
  runId: string;
  taskId: string;
  workflowId: string;
  workflowVersion: number;
  status: string;
};

/** One state of a followed run. */
export type WorkflowEngineHttpRunUpdate = {
  status: WorkflowEngineHttpLiveRunStatus;
  /** The run for the execution overlay: live node states, or the persisted results. */
  snapshot: WorkflowExecutionSnapshot;
  /** The run's pending human tasks; empty unless it is waiting. */
  tasks: WorkflowWorkbenchPendingHumanTask[];
  /** True once the run can no longer change on its own; following has stopped. */
  finished: boolean;
};

/** A run being followed; `refresh` polls at once, for example after answering a task. */
export type WorkflowEngineHttpRunFollower = {
  refresh(): Promise<void>;
  stop(): void;
};

/** Options of `createWorkflowEngineHttpRunHost`. */
export type WorkflowEngineHttpRunHostOptions = WorkflowEngineHttpConnection & {
  /** Names the host in messages. */
  label?: string;
};

/**
 * Manual runs, live run status and human tasks of a Workflow Engine connected host over HTTP
 * (#105). The host owns waiting, task authorization and resumption; the adapter never executes.
 */
export type WorkflowEngineHttpRunHost = {
  label: string;
  /**
   * Starts one run of a registered workflow without touching its triggers. Without a pinned
   * `workflowVersion` the host runs the version it last activated.
   */
  startRun(request: WorkflowEngineHttpRunRequest): Promise<WorkflowEngineHttpStartedRun>;
  /**
   * Starts one isolated (`simulated`) or real test run of the open document. It runs only when
   * the version the host last registered has the same digest as `workflow`, and pins that
   * version; it rejects with a message that says so otherwise, and when the host reports another
   * mode than requested. Triggers are never touched.
   */
  startTestRun(request: WorkflowEngineHttpTestRunRequest): Promise<WorkflowEngineHttpStartedRun>;
  liveStatus(runId: string): Promise<WorkflowEngineHttpLiveRunStatus>;
  /** Pending human tasks, oldest first, optionally narrowed to one workflow or run. */
  listTasks(filter?: {
    workflowId?: string;
    runId?: string;
  }): Promise<WorkflowWorkbenchPendingHumanTask[]>;
  /**
   * Answers a pending task; the host validates it and resumes the same run. Rejects with a message
   * that says so when the task was already answered or the answer is invalid.
   */
  respond(
    task: Pick<WorkflowWorkbenchPendingHumanTask, "runId" | "taskId">,
    response: WorkflowWorkbenchHumanTaskResponse,
  ): Promise<WorkflowEngineHttpTaskResponseResult>;
  /** The run's current state for the overlay and its pending tasks, once. */
  update(runId: string): Promise<WorkflowEngineHttpRunUpdate>;
  /** Polls a run until it finishes, reporting each state; errors are reported, polling goes on. */
  follow(
    runId: string,
    options: {
      onUpdate: (update: WorkflowEngineHttpRunUpdate) => void;
      onError?: (error: unknown) => void;
      intervalMs?: number;
    },
  ): WorkflowEngineHttpRunFollower;
};

const humanTaskKinds = new Set(["approval", "input"]);
/** Engine run states after which a run can still change: it is dispatched or waits for a person. */
const unfinishedStates = new Set(["queued", "running", "waiting"]);

/** Workflow Engine's canonical JSON: object keys sorted, as its `stableStringify`. */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(",")}}`;
}

/**
 * The digest Workflow Engine registers a compiled workflow under: SHA-256 (hex) of the canonical
 * JSON of the workflow as the host receives it.
 */
async function digestWorkflowEngineWorkflow(workflow: CompiledWorkflow): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Comparing the open document with the host's version needs Web Crypto.");
  }
  const canonical = stableStringify(JSON.parse(JSON.stringify(workflow)) as unknown);
  const hash = await subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function isCompiledHumanTask(value: unknown): value is CompiledWorkflowHumanTask {
  return (
    isRecord(value) && humanTaskKinds.has(value.kind as string) && typeof value.prompt === "string"
  );
}

/**
 * The context to show with a task. Workflow Runner's request is `{ humanTask, request }` for an
 * approval and `{ humanTask, context? }` for an input; other hosts' requests are shown as given.
 */
function contextOf(humanTask: CompiledWorkflowHumanTask, request: unknown) {
  if (!isRecord(request) || !("humanTask" in request)) return request;
  return humanTask.kind === "approval" ? request.request : request.context;
}

function parseTask(value: unknown): WorkflowWorkbenchPendingHumanTask | undefined {
  if (
    !isRecord(value) ||
    typeof value.runId !== "string" ||
    typeof value.nodeId !== "string" ||
    typeof value.taskId !== "string"
  ) {
    return undefined;
  }
  const humanTask = isCompiledHumanTask(value.humanTask)
    ? value.humanTask
    : isRecord(value.request) && isCompiledHumanTask(value.request.humanTask)
      ? value.request.humanTask
      : undefined;
  // A waiting step that is not an editor human task has no form the editor can offer.
  if (!humanTask) return undefined;
  const context = contextOf(humanTask, value.request);
  return {
    runId: value.runId,
    nodeId: value.nodeId,
    taskId: value.taskId,
    humanTask,
    ...(context === undefined || context === null ? {} : { request: context }),
    ...(typeof value.since === "string" ? { since: value.since } : {}),
  };
}

function parseLive(value: unknown, runId: string): WorkflowEngineHttpLiveRunStatus {
  if (
    !isRecord(value) ||
    value.runId !== runId ||
    typeof value.status !== "string" ||
    !isRecord(value.nodes)
  ) {
    throw new Error(
      `The Workflow Engine host answered with an unexpected status for run ${runId}.`,
    );
  }
  return value as WorkflowEngineHttpLiveRunStatus;
}

/**
 * Connects manual runs and human tasks to a Workflow Engine host (`createWorkflowEngineHost`) over
 * HTTP: `POST /v1/workflows/:workflowId/runs`, `GET /v1/runs/:runId/live`, `GET /v1/tasks` and
 * `POST /v1/runs/:runId/tasks/:taskId/response`, plus `GET /v1/runs/:runId/results` once a run is
 * not dispatched. Engine persists the wait and resumes the same run; Workflow Runner executes it.
 */
export function createWorkflowEngineHttpRunHost(
  options: WorkflowEngineHttpRunHostOptions,
): WorkflowEngineHttpRunHost {
  const client = createWorkflowEngineHttpClient(options);
  const label = options.label ?? "Workflow Engine";

  const listTasks: WorkflowEngineHttpRunHost["listTasks"] = async (filter = {}) => {
    const query = new URLSearchParams(
      Object.entries(filter).filter((entry): entry is [string, string] => Boolean(entry[1])),
    ).toString();
    const body = await client.json(`/v1/tasks${query ? `?${query}` : ""}`);
    if (!isRecord(body) || !Array.isArray(body.tasks)) {
      throw new Error("The Workflow Engine host answered with an unexpected task list.");
    }
    return body.tasks.flatMap((task) => parseTask(task) ?? []);
  };

  const liveStatus = async (runId: string) =>
    parseLive(await client.json(`/v1/runs/${encodeURIComponent(runId)}/live`), runId);

  const update = async (runId: string): Promise<WorkflowEngineHttpRunUpdate> => {
    const status = await liveStatus(runId);
    const tasks = status.status === "waiting" ? await listTasks({ runId }) : [];
    if (status.live) {
      return {
        status,
        snapshot: createWorkflowExecutionSnapshotFromLiveRun(status),
        tasks,
        finished: false,
      };
    }
    // Not dispatched: the persisted results carry node states, outputs and evidence.
    const results = await client.json(`/v1/runs/${encodeURIComponent(runId)}/results`);
    if (!isRecord(results) || results.runId !== runId || !isRecord(results.outputs)) {
      throw new Error(
        `The Workflow Engine host answered with unexpected results for run ${runId}.`,
      );
    }
    const snapshot = createWorkflowExecutionSnapshotFromEngineResults(
      results as WorkflowEngineHttpRunResults,
    );
    for (const [nodeId, node] of Object.entries(status.nodes)) {
      if (node.state === "suspended") {
        snapshot.nodes = {
          ...snapshot.nodes,
          [nodeId]: { ...snapshot.nodes[nodeId], state: "waiting" },
        };
      }
    }
    // A waiting run is "historical" (it cannot change on its own) but still goes on once answered.
    return { status, snapshot, tasks, finished: !unfinishedStates.has(status.status) };
  };

  const workflowIdOf = (
    request: Pick<WorkflowEngineHttpRunRequest, "workflowId" | "documentId">,
  ) => {
    const workflowId =
      request.workflowId ??
      (request.documentId ? toWorkflowEngineWorkflowId(request.documentId) : undefined);
    if (!workflowId || !isWorkflowEngineWorkflowId(workflowId)) {
      throw new Error("The Workflow Engine host needs a workflow id for this document.");
    }
    return workflowId;
  };

  const startRun: WorkflowEngineHttpRunHost["startRun"] = async (request) => {
    const workflowId = workflowIdOf(request);
    const body = {
      ...(request.input ? { input: request.input } : {}),
      ...(request.mode ? { mode: request.mode } : {}),
      ...(request.maxWorkers === undefined ? {} : { maxWorkers: request.maxWorkers }),
      ...(request.workflowVersion === undefined
        ? {}
        : { workflowVersion: request.workflowVersion }),
    };
    let started: unknown;
    try {
      started = await client.json(`/v1/workflows/${encodeURIComponent(workflowId)}/runs`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    } catch (error) {
      if (workflowEngineHttpErrorOf(error).status === 404) {
        throw new Error(
          `${label} has no registered version of workflow ${workflowId}. Activate its triggers first; a run uses the version last activated.`,
          { cause: error },
        );
      }
      throw error;
    }
    if (
      !isRecord(started) ||
      typeof started.runId !== "string" ||
      typeof started.workflowVersion !== "number"
    ) {
      throw new Error("The Workflow Engine host answered with an unexpected run.");
    }
    return started as WorkflowEngineHttpStartedRun;
  };

  return {
    label,
    startRun,
    async startTestRun(request) {
      const workflowId = workflowIdOf(request);
      // The version the host last registered for this workflow (its activation record).
      const registered = await client.json(
        `/v1/workflows/${encodeURIComponent(workflowId)}/triggers`,
      );
      const version = isRecord(registered) ? registered.workflowVersion : undefined;
      const digest = isRecord(registered) ? registered.workflowDigest : undefined;
      if (typeof version !== "number" || typeof digest !== "string") {
        throw new Error(
          `${label} has no registered version of workflow ${workflowId}. Register it from Triggers in document settings first; a test itself never activates triggers.`,
        );
      }
      if (digest !== (await digestWorkflowEngineWorkflow(request.workflow))) {
        throw new Error(
          `The open document differs from version ${version} of ${workflowId} registered on ${label}. Register the current design from Triggers first; a test itself never activates triggers.`,
        );
      }
      const started = await startRun({
        workflowId,
        ...(request.input ? { input: request.input } : {}),
        mode: request.mode,
        ...(request.maxWorkers === undefined ? {} : { maxWorkers: request.maxWorkers }),
        workflowVersion: version,
      });
      if (started.mode !== request.mode) {
        throw new Error(
          `${label} started run ${started.runId} as a ${started.mode} run although a ${request.mode} test was requested.`,
        );
      }
      return started;
    },
    liveStatus,
    listTasks,
    async respond(task, response) {
      try {
        const result = await client.json(
          `/v1/runs/${encodeURIComponent(task.runId)}/tasks/${encodeURIComponent(task.taskId)}/response`,
          { method: "POST", body: JSON.stringify(response) },
        );
        if (!isRecord(result) || result.runId !== task.runId) {
          throw new Error("The Workflow Engine host answered with an unexpected task response.");
        }
        return result as WorkflowEngineHttpTaskResponseResult;
      } catch (error) {
        if (workflowEngineHttpErrorOf(error).status === 409) {
          throw new Error(
            "This task was already answered or is no longer waiting; the run continues without this answer.",
            { cause: error },
          );
        }
        throw error;
      }
    },
    update,
    follow(runId, { onUpdate, onError, intervalMs = 1000 }) {
      let stopped = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let inFlight: Promise<void> | undefined;
      const poll = (): Promise<void> => {
        if (stopped) return Promise.resolve();
        if (inFlight) return inFlight.then(poll);
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
        inFlight = update(runId)
          .then(
            (next) => {
              if (stopped) return;
              onUpdate(next);
              if (next.finished) stopped = true;
            },
            (error: unknown) => {
              if (!stopped) onError?.(error);
            },
          )
          .finally(() => {
            inFlight = undefined;
            if (!stopped) timer = setTimeout(() => void poll(), intervalMs);
          });
        return inFlight;
      };
      void poll();
      return {
        refresh: poll,
        stop() {
          stopped = true;
          if (timer !== undefined) clearTimeout(timer);
        },
      };
    },
  };
}
