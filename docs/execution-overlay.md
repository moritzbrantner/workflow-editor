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
