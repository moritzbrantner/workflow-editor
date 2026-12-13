# Execution overlay

Hosts can show a workflow run over the canvas without changing the authored document. Pass a controlled `execution` snapshot to `WorkflowWorkbench` or `WorkflowEditor`:

```ts
const execution: WorkflowExecutionSnapshot = {
  runId: "run-42",
  mode: "live", // or "historical" for a finished run
  nodes: {
    fetch: { state: "succeeded", durationMs: 820, outputSummary: "120 rows" },
    transform: { state: "running", progress: 0.4, attempt: 2, nodeRunId: "nr-7" },
  },
  edges: { "fetch-transform": { state: "transferred" } },
};

<WorkflowEditor execution={execution} renderExecutionDetails={({ node }) => <RetryButton node={node} />} />;
```

- **Snapshot fields.**
  - A run has `runId`, an optional run `state` and a `mode` (`live` or `historical`).
  - Each node entry has a `state`, plus optional `nodeRunId`, `attemptId`, `attempt`, `progress` (0–1), `startedAt`/`endedAt`, `durationMs`, `outputSummary` and `errorSummary`.
  - Node states are `queued`, `running`, `waiting`, `succeeded`, `failed`, `skipped`, `cancelled` and `unknown`. Any other string is shown as a custom state.
  - Edge states are `idle`, `active`, `transferred` and `blocked`. They are independent of edge metadata.
- **Precedence.** While a snapshot is shown, a node's runtime state replaces its design-time `status`, `tone` and header label. Nodes without an entry keep their design-time presentation. Passing `null` clears the overlay.
- **Isolation.** The overlay is layered over the derived canvas nodes only. Updating a node's state never rebuilds or re-normalizes the document. Edits made while the overlay is shown, such as moving a node, keep the design-time `status`, `tone` and `eyebrow`. The snapshot never enters history, saved versions, serialization or dirty tracking.
- **Customization.** `formatExecutionLabel(snapshot, node)` replaces the status text shown on a node. `renderExecutionDetails({ execution, node, snapshot })` adds host content, such as inspect, retry or cancel actions, to the selected node's run details in the inspector.

The editor does not transport, poll or execute runs. Hosts and runners supply the snapshots (ADR 0002, Decision Atlas 5.7).

## From runner events

A connected host can turn Workflow Runner lifecycle events (runner #26, engine #24) into the
overlay snapshot:

```ts
import { applyWorkflowRunnerEventToSnapshot } from "@moritzbrantner/workflow-editor/core";

let execution: WorkflowExecutionSnapshot | undefined;
runner.onEvent((event) => {
  execution = applyWorkflowRunnerEventToSnapshot(execution, event);
  render(<WorkflowEditor execution={execution} />);
});
```

`createWorkflowExecutionSnapshotFromRunnerEvents(events, { mode: "historical" })` folds a stored
event list for a past run. Snapshots record states, attempts, retries, timestamps, durations,
failures and waiting tasks. Node outputs are summarized by port name only, so output values (and
anything secret in them) never enter the snapshot.

## Live runs from Workflow Engine (#20, Engine #24)

A connected host that dispatches through Workflow Engine can show a run while it executes:

```ts
const unsubscribe = engine.observeRun(runId, (status) =>
  setExecution(createWorkflowExecutionSnapshotFromLiveRun(status)),
);
```

- Retrying nodes show as running, with their attempt.
- Suspended nodes, such as a pending human task (#105), show as **Waiting**.
- The final notification carries the persisted terminal status and is shown as a past run.

Live state has no payloads, so these snapshots have no output summaries. Use the persisted run
record for results. A host that receives Runner lifecycle events directly (Runner #26) uses
`createWorkflowExecutionSnapshotFromRunnerEvents` / `applyWorkflowRunnerEventToSnapshot` instead.

## Run results and artifacts (#102)

A Workflow Document's named outputs are the input ports of its End (`control.end`) nodes. A port's id is the output's name, its TypeScript type is the output's type, and `payload.mediaType` is the media type expected of a file output. Document settings list the outputs and can add or remove one. They are the same ports a Workflow Reference exposes (#95). The compiled contract keeps their ids, types and payloads on the End node's ports.

After a run, the host passes the run's JSON-safe named output values with the snapshot:

```ts
const record = engine.getRun(runId)!; // a Workflow Engine run record
setExecution({
  ...createWorkflowExecutionSnapshotFromRunnerEvents(record.events, { mode: "historical" }),
  outputs: record.output, // keyed by End port id
  evidence: "real", // or "simulated" for an isolated test with mocked operations (5.17)
});

<WorkflowEditor execution={execution} artifactAccess={{ read: (artifact) => host.readArtifact(artifact), available }} />;
```

- **Values.** Document settings and the End node's run details show every output with its declared type and its value. The value is checked against the type with the editor's TypeScript checker. Structured values can be copied.
- **Files.** Workflow Runner moves bytes, and the host retains them. In `outputs` a file is a `WorkflowExecutionArtifact`: `{ kind: "artifact", artifactId, mediaType, byteLength, sha256?, name?, provenance }`. `provenance` names the run, the producing node and port, the attempt and the workflow version, and marks mocked files as `simulated`. The editor shows this metadata. **Download** reads the bytes through `artifactAccess.read` and saves them only if they match `byteLength` and `sha256`. Without `artifactAccess`, downloads are reported as unavailable.
- **Not shown.** Raw `Uint8Array` values and the runner's `{ payload: "binary" | "stream" }` summaries mean the host retained no artifact. They are reported as unavailable, never rendered or stored.
- **Reuse.** The Inputs panel offers the shown run's artifacts and `artifactAccess.available` as input values. An artifact fits an input when its media type matches the input's `payload.mediaType` and the input's TypeScript type accepts either the reference or its bytes (`Uint8Array`). Artifacts that don't fit are listed but disabled. `validateWorkflowEditorInputValues` reports them as `invalid-input-type`. The run seam receives the reference, and the host resolves it.
- **Truthfulness.** `evidence: "simulated"` and `provenance.simulated` are labelled as not being evidence of real execution. Without a snapshot, the editor says there are no run results. Results never enter the document, its history or its saved versions.

`src/workflow-results-host.test.tsx` runs the whole path against a deterministic test host. That host mirrors the Runner dispatch result and keeps a JSON-safe, Engine-style run record. Real Editor → Engine → Runner acceptance belongs to the connected integration fixture (asset-tooling #294).

## Runs and human tasks on a Workflow Engine host (#105)

`createWorkflowEngineHttpRunHost({ baseUrl, token })` connects the Inputs panel's **Run with these inputs** and pending human tasks to Workflow Engine's connected host (engine #74, #76). The host persists each wait, authorizes the answer with its bearer token and resumes the **same** run from Workflow Runner's checkpoint. The adapter starts no executor and stores no task.

```tsx
const runs = createWorkflowEngineHttpRunHost({ baseUrl, token });
let follower: WorkflowEngineHttpRunFollower | undefined;

<WorkflowEditor
  execution={execution}
  humanTasks={{
    pending, // WorkflowWorkbenchPendingHumanTask[] of the followed run
    respond: async (task, response) => {
      await runs.respond(task, response); // POST /v1/runs/:runId/tasks/:taskId/response
      void follower?.refresh();
    },
    error, // e.g. "The Workflow Engine host at … is not reachable"
  }}
  onRunWorkflow={async (values, _profile, { documentId }) => {
    const started = await runs.startRun({ documentId, input: values }); // POST /v1/workflows/:id/runs
    follower = runs.follow(started.runId, {
      onUpdate: ({ snapshot, tasks }) => {
        setExecution(snapshot);
        setPending(tasks);
      },
      onError: (reason) => setError(String(reason)),
    });
    return `Started run ${started.runId}.`; // shown as the Inputs panel's status
  }}
/>;
```

- **Running.** `startRun` runs the version the host last activated, never a trigger. The workflow id is derived from the library entry id, as for trigger activation. An unregistered workflow is reported with the advice to activate it first.
- **Following.** `follow` polls `GET /v1/runs/:runId/live`, `GET /v1/tasks?runId=` while the run waits and `GET /v1/runs/:runId/results` while it is not dispatched. It stops once the run succeeded, failed, was cancelled or interrupted; a waiting run is followed until it is answered.
- **Tasks.** Each pending task carries its compiled `humanTask` and, as context, the value that reached it: the approval's `request` or the input's `context`. The inspector shows the selected node's task, or every pending task while nothing is selected, with **Approve**/**Reject** or a typed value form checked by `validateWorkflowEditorHumanTaskResponse`. A sent answer disables the form until the next poll.
- **Refusals.** A stale or duplicate answer (`409`) says the task was already answered. An answer the host rejects (`400`) shows its problems. An unreachable host is reported, not shown as "no tasks".
- **Static Pages.** Without `humanTasks`, a selected human task node says that no workflow host is connected and the task is only authored, validated and compiled. The Inputs panel says runs are unavailable.

Waiting, answering and resuming never change the document, its undo history or its saved versions. `src/human-tasks.acceptance.test.tsx` runs the whole path against Workflow Engine's real host and Workflow Runner from source checkouts (skipped where they are absent).

## Isolated and real test runs (#107)

The toolbar's **Test** command opens document settings at the Test section (Decision Atlas 5.17). It takes the Inputs panel's validated values (a named profile such as the data pipeline's **Sample day**, or the typed form). Before anything starts, the user chooses a mode:

- **Isolated** (`mode: "simulated"`): the host runs the compiled workflow through its Workflow Runner with registered mock executors for external operations. Results are labelled simulated and are not evidence of real execution.
- **Real** (`mode: "real"`): the connected runner and the actual services. The section warns that a real test may cost money and change external systems.

An optional **Workers** value is an exact concurrent worker limit (Runner TECH-012). The results show the limit the runner reports in its `run.started` event as `WorkflowExecutionSnapshot.maxWorkers`.

```tsx
<WorkflowEditor
  execution={execution}
  onTestWorkflow={async (values, _profile, options, { documentId, document }) => {
    const started = await runs.startTestRun({
      documentId,
      workflow: compile(document), // compiled as for activation
      input: values,
      ...options, // { mode: "simulated" | "real", maxWorkers? }
    });
    follower = runs.follow(started.runId, { onUpdate: ({ snapshot }) => setExecution(snapshot) });
    return `Started ${options.mode} test run ${started.runId}.`;
  }}
/>
```

- **The open design, no automation.** `startTestRun` registers the compiled open document as a version of its workflow (`POST /v1/workflows/:id/versions`, #271). The host returns the existing version when it already has the same digest, so testing an unchanged design adds no version. It then starts a run pinned to that version (`POST /v1/workflows/:id/runs` with `mode`, `maxWorkers`, `workflowVersion`). An edited design is therefore tested as it is, without activating it first. Registering a version leaves trigger registrations, their pinned versions and the activation as they are: a live schedule keeps firing the version last activated. A test never sends an activation and never fires a trigger. A workflow the host refuses is reported with its diagnostics, and a host without the version route is reported as unable to test without activation.
- **Run and activation.** **Run with these inputs** (`startRun`) still runs the version last activated (before any activation, the host runs the latest registered version). **Activate triggers** in the Triggers panel makes the design live, and **Register workflow** registers a document without triggers as the version Run uses; neither is needed before a test.
- **Mocks belong to the host.** The editor doesn't execute or simulate anything. The host's dispatcher chooses the executors for each run. `examples/workbench/src/data-pipeline-host.ts` is the example composition: it gives Workflow Runner the data pipeline's real source and sink executors for `real` runs and registered deterministic mocks for `simulated` ones. It refuses an external operation that lacks either one. `examples/workbench/engine-dispatcher.ts` loads that composition into the engine's demo host (`WORKFLOW_ENGINE_DISPATCHER`).
- **Static Pages.** Without `onTestWorkflow` the Test section says no runner is connected and nothing is tested; Pages still validates and compiles.

`src/test-runs.acceptance.test.tsx` runs the whole path with Workflow Engine's real host and Workflow Runner from source checkouts. It tests the data pipeline isolated (mocks only, deterministic simulated output) and for real against a local fixture (CSV export and JSON-lines warehouse). The pipeline has an active daily schedule. The test checks that the worker counts reach the dispatcher and the runner, and that the unchanged design reuses the activated version. It then edits the source's export path and tests the edited design isolated and for real as a new version, without activating it. The trigger registry and the activation stay unchanged, and the schedule still fires the activated version. CI has no checkouts and skips it.
