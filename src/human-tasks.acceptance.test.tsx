import { useEffect, useRef, useState } from "react";

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import {
  createWorkflowEngine,
  createWorkflowEngineHost,
  type WorkflowRunDispatcher,
} from "workflow-engine-source";
import { createWorkflowRunner } from "workflow-runner-source";

import {
  WorkflowEditor,
  WorkflowWorkbench,
  createWorkflowEditorEntry,
  createWorkflowEditorLibrary,
  createWorkflowEngineHttpRunHost,
  createWorkflowEngineHttpTriggerHost,
  normalizeWorkflowEditorDocument,
  validateWorkflowEditorHumanTaskResponse,
  workflowEditorHumanTaskNodeTemplates,
  type CompiledWorkflowHumanTask,
  type WorkflowEditorLibrary,
  type WorkflowEditorLibraryLoadResult,
  type WorkflowEngineHttpRunFollower,
  type WorkflowEngineHttpRunHost,
  type WorkflowEngineHttpTriggerHost,
  type WorkflowExecutionSnapshot,
  type WorkflowWorkbenchPendingHumanTask,
} from "@moritzbrantner/workflow-editor";
import { compileWorkflowEditorDocument } from "./compiler";

// Real connected acceptance for #105: Editor -> Workflow Engine's connected host (engine #74,
// #76) -> Workflow Runner, all from source checkouts and in-process. The runner's built-in
// human task steps suspend the run with a continuation checkpoint; the engine persists the wait,
// lists the task, validates the answer (with the editor's typed check) and resumes the same run
// from the checkpoint. The editor reaches the host only through createWorkflowEngineHttpRunHost
// and createWorkflowEngineHttpTriggerHost. Node executors are deterministic test code.
// Workflow Engine and Workflow Runner are private packages without a git-install build, so this
// test runs only where both sources are present: WORKFLOW_ENGINE_SOURCE / WORKFLOW_RUNNER_SOURCE,
// or the sibling checkouts ../workflow-engine and ../workflow-runner (see vitest.config.ts). CI
// has neither and skips it.
//
// Journey: author an expense workflow from the Approval and Human input templates -> save and
// reopen -> compile -> activate on the host -> run with typed inputs from the Inputs panel ->
// the approval waits with its context -> approve: the same run pays -> a stale second answer is
// refused -> run again, reject: the same run waits for a typed correction -> an ill-typed value
// is refused by editor and host -> the corrected amount is recorded on the same run -> the saved
// design and history are unchanged -> with the host gone the editor says so.

const token = "human-tasks-acceptance-token";
const ts = (source: string) => ({ kind: "typescript" as const, source });
const [approvalTemplate, inputTemplate] = workflowEditorHumanTaskNodeTemplates;

const expenseApproval = normalizeWorkflowEditorDocument({
  typeDeclarations: "type Expense = { id: string; amount: number };",
  nodes: [
    {
      id: "expense",
      label: "Expense",
      kind: "control.start",
      x: 0,
      y: 0,
      outputs: [{ id: "expense", label: "Expense", type: ts("Expense") }],
    },
    {
      ...approvalTemplate!,
      id: "review",
      label: "Manager review",
      x: 300,
      y: 0,
      data: { prompt: "Approve this expense?" },
    },
    {
      id: "pay",
      label: "Pay",
      kind: "finance.pay",
      x: 600,
      y: -120,
      inputs: [{ id: "expense", label: "Expense", type: ts("Expense") }],
    },
    {
      ...inputTemplate!,
      id: "correct",
      label: "Corrected amount",
      x: 600,
      y: 120,
      outputs: [{ id: "value", label: "Amount", type: ts("number") }],
      data: { prompt: "Enter the corrected amount." },
    },
    {
      id: "record",
      label: "Record",
      kind: "finance.record",
      x: 900,
      y: 120,
      inputs: [{ id: "amount", label: "Amount", type: ts("number") }],
    },
  ],
  edges: [
    edge("expense", "expense", "review", "request"),
    edge("review", "approved", "pay", "expense"),
    edge("review", "rejected", "correct", "context"),
    edge("correct", "value", "record", "amount"),
  ],
  // A manual trigger lets the host register the workflow without anything firing it.
  triggers: [{ id: "manual-1", type: "manual" }],
}).document;

function edge(
  sourceNodeId: string,
  sourcePortId: string,
  targetNodeId: string,
  targetPortId: string,
) {
  return {
    id: `${sourceNodeId}:${sourcePortId}->${targetNodeId}:${targetPortId}`,
    sourceNodeId,
    sourcePortId,
    targetNodeId,
    targetPortId,
  };
}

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

/**
 * The host composition the example workbench uses: Inputs runs start through the run host, the
 * started run is followed for the overlay and its pending tasks, and answers go back to the host.
 */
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
  const [pending, setPending] = useState<WorkflowWorkbenchPendingHumanTask[]>([]);
  const [error, setError] = useState<string>();
  const follower = useRef<WorkflowEngineHttpRunFollower | undefined>(undefined);
  useEffect(() => () => follower.current?.stop(), []);
  return (
    <WorkflowEditor
      initialLibrary={library}
      storage={storage}
      triggerActivation={triggers}
      execution={execution}
      humanTasks={{
        pending,
        respond: async (task, response) => {
          await runs.respond(task, response);
          void follower.current?.refresh();
        },
        ...(error ? { error } : {}),
      }}
      onRunWorkflow={async (values, _profile, { documentId }) => {
        const started = await runs.startRun({ documentId, input: values });
        follower.current?.stop();
        follower.current = runs.follow(started.runId, {
          intervalMs: 20,
          onUpdate: (update) => {
            setError(undefined);
            setExecution(update.snapshot);
            setPending(update.tasks);
          },
          onError: (reason) => setError(reason instanceof Error ? reason.message : String(reason)),
        });
        return `Started run ${started.runId} of ${started.workflowId} v${started.workflowVersion}.`;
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
const showInspector = () => {
  const show = screen.queryAllByRole("button", { name: "Show Inspector" });
  if (show.length) fireEvent.click(show[0]!);
};
const startedRunId = async () => {
  const status = await within(inputsRegion()).findByRole("status");
  return /Started run (\S+) of expense v1\./u.exec(status.textContent ?? "")![1]!;
};

const available = Boolean(createWorkflowEngine && createWorkflowEngineHost && createWorkflowRunner);

describe.skipIf(!available)("connected human tasks (#105, real engine host and runner)", () => {
  test("approves, rejects and corrects on the same run without changing the design", async () => {
    let tick = 0;
    const now = () => new Date(Date.UTC(2026, 11, 13, 9, 0, 0, tick++));
    let nextId = 0;
    const executed: Array<{ kind: string; runId: string; inputs: Record<string, unknown> }> = [];
    const runner = createWorkflowRunner!({
      now,
      executors: {
        "finance.pay": ({ runId, inputs }) => {
          executed.push({ kind: "finance.pay", runId, inputs: { ...inputs } });
          return { outputs: {} };
        },
        "finance.record": ({ runId, inputs }) => {
          executed.push({ kind: "finance.record", runId, inputs: { ...inputs } });
          return { outputs: {} };
        },
      },
    });
    const dispatches: Array<{ runId: string; resume: boolean }> = [];
    // Host composition root: Workflow Runner executes, suspends and resumes from the checkpoint.
    const dispatcher: WorkflowRunDispatcher = {
      async dispatch(request, observer) {
        dispatches.push({ runId: request.runId, resume: Boolean(request.resume) });
        const result = await runner.dispatch({
          runId: request.runId,
          workflow: request.workflow as never,
          ...(request.input ? { input: request.input } : {}),
          ...(request.context ? { context: request.context } : {}),
          ...(request.resume ? { resume: request.resume as never } : {}),
          onEvent: (event) => observer?.onEvent(event),
        });
        return result as never;
      },
    };
    const errors: unknown[] = [];
    const engine = createWorkflowEngine!({
      dispatcher,
      now,
      createId: () => `id-${String(++nextId).padStart(3, "0")}`,
      validateHumanTaskResponse: (humanTask, response, options) =>
        validateWorkflowEditorHumanTaskResponse(
          humanTask as CompiledWorkflowHumanTask,
          response,
          options,
        ),
    });
    const host = createWorkflowEngineHost!({
      engine,
      token,
      now,
      onError: (error) => errors.push(error),
    });
    const server = await host.listen({ port: 0 });
    let closed = false;
    const triggers = createWorkflowEngineHttpTriggerHost({
      baseUrl: server.url,
      token,
      label: "Local Workflow Engine",
    });
    const runs = createWorkflowEngineHttpRunHost({ baseUrl: server.url, token });
    const runStatus = async (runId: string) => (await runs.liveStatus(runId)).status;

    try {
      // 1. Author from the templates, save, and reopen from storage.
      const store = memoryStorage();
      const library = createWorkflowEditorLibrary({
        documents: [
          createWorkflowEditorEntry({
            id: "expense",
            name: "Expense approval",
            document: expenseApproval,
          }),
        ],
      });
      render(<WorkflowEditor initialLibrary={library} storage={store.storage} />);
      await waitFor(() => expect(store.storage.saveLibrary).toHaveBeenCalled());
      cleanup();
      const designBefore = structuredClone(designOf(store.saved));
      expect(store.saved?.documents[0]?.document).toEqual(expenseApproval);

      // 2. The reopened document compiles both task contracts.
      const compiled = compileWorkflowEditorDocument(store.saved!.documents[0]!.document as never);
      expect(compiled.nodes.find((node) => node.id === "review")?.humanTask).toEqual({
        kind: "approval",
        prompt: "Approve this expense?",
        outcomes: ["approved", "rejected"],
      });
      expect(compiled.nodes.find((node) => node.id === "correct")?.humanTask).toEqual({
        kind: "input",
        prompt: "Enter the corrected amount.",
        responseType: ts("number"),
      });

      render(
        <ConnectedEditor
          library={library}
          storage={store.storage}
          triggers={triggers}
          runs={runs}
        />,
      );
      await waitFor(() =>
        expect(screen.getAllByText("Expense approval").length).toBeGreaterThan(0),
      );
      showInspector();
      await waitFor(() =>
        expect(screen.getAllByRole("button", { name: "Activate triggers" }).length).toBe(1),
      );

      // 3. Register the workflow on the host; nothing fires a manual trigger.
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Activate triggers" }));
      });
      await waitFor(() => expect(screen.getByText("Triggers activated.")).toBeTruthy());
      expect(engine.listRuns()).toEqual([]);

      // 4. Run with typed inputs from the Inputs panel; the approval waits with its context.
      fireEvent.change(within(inputsRegion()).getByLabelText("Input Expense"), {
        target: { value: '{"id":"exp-1","amount":120}' },
      });
      fireEvent.click(
        within(inputsRegion()).getByRole("button", { name: "Run with these inputs" }),
      );
      const approvedRun = await startedRunId();
      const review = await screen.findByRole(
        "region",
        { name: "Pending task Manager review" },
        { timeout: 5000 },
      );
      expect(review.textContent).toContain("Approve this expense?");
      expect(review.textContent).toContain(`run ${approvedRun}`);
      expect(within(review).getByLabelText("Task context").textContent).toContain('"amount": 120');
      expect(await runStatus(approvedRun)).toBe("waiting");
      // The canvas overlay shows the approval node waiting; the design is untouched.
      await waitFor(() => expect(screen.getAllByText("Waiting").length).toBeGreaterThan(0));
      expect(executed).toEqual([]);
      const [staleTask] = await runs.listTasks({ runId: approvedRun });
      expect(staleTask).toMatchObject({ runId: approvedRun, nodeId: "review", taskId: "review" });

      // 5. Approve: the same run resumes and takes the approved branch.
      fireEvent.change(within(review).getByLabelText("Task comment"), {
        target: { value: "Within budget" },
      });
      fireEvent.click(within(review).getByRole("button", { name: "Approve" }));
      await waitFor(async () => expect(await runStatus(approvedRun)).toBe("succeeded"));
      await waitFor(() =>
        expect(screen.queryByRole("region", { name: "Pending task Manager review" })).toBeNull(),
      );
      expect(executed).toEqual([
        {
          kind: "finance.pay",
          runId: approvedRun,
          inputs: { expense: { id: "exp-1", amount: 120 } },
        },
      ]);
      expect(engine.listRuns().map((run) => run.id)).toEqual([approvedRun]);
      // The overlay shows the same run finished: nothing waits, and the approved branch ran.
      await waitFor(() => expect(screen.queryAllByText("Waiting")).toEqual([]));
      expect(screen.getAllByText("Succeeded").length).toBeGreaterThan(0);
      expect(dispatches).toEqual([
        { runId: approvedRun, resume: false },
        { runId: approvedRun, resume: true },
      ]);

      // 6. A second answer from a stale view is refused; the run is not resumed again.
      const stale = render(
        <WorkflowWorkbench
          document={expenseApproval}
          selectedNodeId="review"
          humanTasks={{
            pending: [staleTask!],
            respond: (task, response) => runs.respond(task, response),
          }}
        />,
      );
      fireEvent.click(within(stale.container).getByRole("button", { name: "Reject" }));
      await waitFor(() =>
        expect(within(stale.container).getByRole("alert").textContent).toContain(
          "This task was already answered or is no longer waiting",
        ),
      );
      stale.unmount();
      expect(dispatches).toHaveLength(2);
      expect(executed).toHaveLength(1);

      // 7. Run again and reject: the same run waits for a typed correction with the expense.
      fireEvent.click(
        within(inputsRegion()).getByRole("button", { name: "Run with these inputs" }),
      );
      await waitFor(async () => expect(await startedRunId()).not.toBe(approvedRun));
      const correctedRun = await startedRunId();
      const secondReview = await screen.findByRole(
        "region",
        { name: "Pending task Manager review" },
        { timeout: 5000 },
      );
      expect(secondReview.textContent).toContain(`run ${correctedRun}`);
      fireEvent.click(within(secondReview).getByRole("button", { name: "Reject" }));
      const correction = await screen.findByRole(
        "region",
        { name: "Pending task Corrected amount" },
        { timeout: 5000 },
      );
      expect(correction.textContent).toContain("Enter the corrected amount.");
      expect(correction.textContent).toContain(`run ${correctedRun}`);
      expect(within(correction).getByLabelText("Task context").textContent).toContain(
        '"amount": 120',
      );
      expect(await runStatus(correctedRun)).toBe("waiting");

      // 8. An ill-typed value: the editor refuses to send it, and the host refuses it too.
      const value = within(correction).getByLabelText("Task value");
      const submit = within(correction).getByRole("button", {
        name: "Submit value",
      }) as HTMLButtonElement;
      fireEvent.change(value, { target: { value: '"eighty"' } });
      expect(within(correction).getByRole("alert").textContent).toBe(
        "The response value does not match the requested type.",
      );
      expect(submit.disabled).toBe(true);
      await expect(
        runs.respond({ runId: correctedRun, taskId: "correct" }, { value: "eighty" }),
      ).rejects.toThrow("The response value does not match the requested type.");
      expect(await runStatus(correctedRun)).toBe("waiting");

      // 9. The corrected amount continues the same run on the rejected branch.
      fireEvent.change(value, { target: { value: "80" } });
      expect(submit.disabled).toBe(false);
      fireEvent.click(submit);
      await waitFor(async () => expect(await runStatus(correctedRun)).toBe("succeeded"));
      await waitFor(() =>
        expect(screen.queryByRole("region", { name: "Pending task Corrected amount" })).toBeNull(),
      );
      expect(executed.slice(1)).toEqual([
        { kind: "finance.record", runId: correctedRun, inputs: { amount: 80 } },
      ]);
      expect(engine.listRuns().map((run) => run.id)).toEqual([approvedRun, correctedRun]);
      expect(dispatches.slice(2)).toEqual([
        { runId: correctedRun, resume: false },
        { runId: correctedRun, resume: true },
        { runId: correctedRun, resume: true },
      ]);

      // 10. Waiting and answering never became design changes or history.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(designOf(store.saved)).toEqual(designBefore);
      expect(store.saved?.documents[0]?.document).toEqual(expenseApproval);
      for (const undo of screen.getAllByRole("button", { name: "Undo" })) {
        expect((undo as HTMLButtonElement).disabled).toBe(true);
      }

      // 11. Host gone: running says so instead of claiming a run.
      await server.close();
      closed = true;
      fireEvent.click(
        within(inputsRegion()).getByRole("button", { name: "Run with these inputs" }),
      );
      await waitFor(() =>
        expect(within(inputsRegion()).getByRole("alert").textContent).toContain(
          `The Workflow Engine host at ${server.url} is not reachable`,
        ),
      );
      await expect(runs.listTasks()).rejects.toThrow("is not reachable");

      expect(errors).toEqual([]);
    } finally {
      if (!closed) await server.close();
    }
  });
});
