import { describe, expect, test, vi } from "vitest";

import { createWorkflowEngineHttpRunHost } from "@moritzbrantner/workflow-editor";

// The HTTP run/task adapter for Workflow Engine's connected host (#105, engine #74 and #76)
// against a recorded fetch. The real host journey is src/human-tasks.acceptance.test.tsx.

const approvalTask = { kind: "approval", prompt: "Approve?", outcomes: ["approved", "rejected"] };
const inputTask = {
  kind: "input",
  prompt: "Corrected amount?",
  responseType: { kind: "typescript", source: "number" },
};

function host(routes: Record<string, (init?: RequestInit) => { status: number; body: unknown }>) {
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const key = `${init?.method ?? "GET"} ${url.pathname}${url.search}`;
    const route = routes[key];
    if (!route) return new Response(JSON.stringify({ error: `No route ${key}` }), { status: 404 });
    const { status, body } = route(init);
    return new Response(JSON.stringify(body), { status });
  });
  return {
    fetch,
    runs: createWorkflowEngineHttpRunHost({ baseUrl: "http://engine.test/", token: "t", fetch }),
  };
}

describe("createWorkflowEngineHttpRunHost", () => {
  test("starts a run of the library entry's workflow with typed inputs", async () => {
    const { runs, fetch } = host({
      "POST /v1/workflows/expense-1/runs": () => ({
        status: 202,
        body: { runId: "run-1", workflowId: "expense-1", workflowVersion: 2, mode: "real" },
      }),
    });
    await expect(
      runs.startRun({ documentId: "expense 1", input: { amount: 120 } }),
    ).resolves.toEqual({
      runId: "run-1",
      workflowId: "expense-1",
      workflowVersion: 2,
      mode: "real",
    });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("http://engine.test/v1/workflows/expense-1/runs");
    expect(JSON.parse(String(init?.body))).toEqual({ input: { amount: 120 } });
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer t");
  });

  test("says to activate first when the host has no registered workflow", async () => {
    const { runs } = host({
      "POST /v1/workflows/draft/runs": () => ({
        status: 404,
        body: { error: "Workflow draft is not registered." },
      }),
    });
    await expect(runs.startRun({ documentId: "draft" })).rejects.toThrow(
      /no registered version of workflow draft\. Activate its triggers first/u,
    );
  });

  test("lists pending tasks with the runner request unwrapped as context", async () => {
    const { runs } = host({
      "GET /v1/tasks?runId=run-1": () => ({
        status: 200,
        body: {
          tasks: [
            {
              runId: "run-1",
              workflowId: "expense",
              workflowVersion: 1,
              nodeId: "review",
              taskId: "review",
              humanTask: approvalTask,
              request: { humanTask: approvalTask, request: { amount: 120 } },
              since: "2026-12-13T09:00:00.000Z",
            },
            {
              runId: "run-1",
              workflowId: "expense",
              workflowVersion: 1,
              nodeId: "correct",
              taskId: "correct",
              request: { humanTask: inputTask },
              since: "2026-12-13T09:00:01.000Z",
            },
            // A waiting step without an editor human task has no form to offer.
            { runId: "run-1", nodeId: "wait", taskId: "wait", request: { anything: true } },
          ],
        },
      }),
    });
    await expect(runs.listTasks({ runId: "run-1" })).resolves.toEqual([
      {
        runId: "run-1",
        nodeId: "review",
        taskId: "review",
        humanTask: approvalTask,
        request: { amount: 120 },
        since: "2026-12-13T09:00:00.000Z",
      },
      {
        runId: "run-1",
        nodeId: "correct",
        taskId: "correct",
        humanTask: inputTask,
        since: "2026-12-13T09:00:01.000Z",
      },
    ]);
  });

  test("answers a task and explains duplicate and invalid answers", async () => {
    let answered = false;
    const { runs } = host({
      "POST /v1/runs/run-1/tasks/review/response": () => {
        if (answered) {
          return {
            status: 409,
            body: { error: "Task review is not pending.", code: "WORKFLOW_TASK_NOT_PENDING" },
          };
        }
        answered = true;
        return {
          status: 202,
          body: {
            runId: "run-1",
            taskId: "review",
            workflowId: "expense",
            workflowVersion: 1,
            status: "running",
          },
        };
      },
      "POST /v1/runs/run-1/tasks/correct/response": () => ({
        status: 400,
        body: {
          error: "Invalid task response.",
          code: "WORKFLOW_TASK_RESPONSE_INVALID",
          problems: ["The response value does not match the requested type."],
        },
      }),
    });
    const task = { runId: "run-1", taskId: "review" };
    await expect(runs.respond(task, { decision: "approved" })).resolves.toMatchObject({
      runId: "run-1",
      status: "running",
    });
    await expect(runs.respond(task, { decision: "approved" })).rejects.toThrow(
      /already answered or is no longer waiting/u,
    );
    await expect(
      runs.respond({ runId: "run-1", taskId: "correct" }, { value: "eighty" }),
    ).rejects.toThrow(
      "Invalid task response. The response value does not match the requested type.",
    );
  });

  test("follows a run from waiting to its persisted results and stops", async () => {
    let state: "waiting" | "succeeded" = "waiting";
    const { runs } = host({
      "GET /v1/runs/run-1/live": () => ({
        status: 200,
        body: {
          runId: "run-1",
          workflowId: "expense",
          workflowVersion: 1,
          status: state,
          nodes:
            state === "waiting"
              ? { review: { state: "suspended", updatedAt: "2026-12-13T09:00:00.000Z" } }
              : { review: { state: "succeeded" }, pay: { state: "succeeded" } },
          live: false,
        },
      }),
      "GET /v1/tasks?runId=run-1": () => ({
        status: 200,
        body: {
          tasks: [
            {
              runId: "run-1",
              nodeId: "review",
              taskId: "review",
              humanTask: approvalTask,
              request: { humanTask: approvalTask, request: { amount: 120 } },
            },
          ],
        },
      }),
      "GET /v1/runs/run-1/results": () => ({
        status: 200,
        body: {
          runId: "run-1",
          workflowId: "expense",
          workflowVersion: 1,
          workflowDigest: "d",
          state,
          // A waiting run cannot change on its own, so the engine reports it historical.
          mode: "historical",
          evidence: "real",
          outputs: state === "waiting" ? {} : { paid: true },
          artifacts: [],
          events: [],
        },
      }),
    });
    const updates: Array<{ state?: string; tasks: number; review?: string; finished: boolean }> =
      [];
    const follower = runs.follow("run-1", {
      intervalMs: 60_000,
      onUpdate: ({ snapshot, tasks, finished }) =>
        updates.push({
          state: snapshot.state,
          tasks: tasks.length,
          review: snapshot.nodes.review?.state,
          finished,
        }),
    });
    await follower.refresh();
    expect(updates[0]).toEqual({ state: "waiting", tasks: 1, review: "waiting", finished: false });
    state = "succeeded";
    await follower.refresh();
    expect(updates.at(-1)).toEqual({
      state: "succeeded",
      tasks: 0,
      review: undefined,
      finished: true,
    });
    const count = updates.length;
    await follower.refresh();
    expect(updates).toHaveLength(count);
    follower.stop();
  });

  test("reports an unreachable host", async () => {
    const runs = createWorkflowEngineHttpRunHost({
      baseUrl: "http://engine.test",
      token: "t",
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
    });
    const errors: unknown[] = [];
    const follower = runs.follow("run-1", { onUpdate: () => {}, onError: (e) => errors.push(e) });
    await follower.refresh();
    follower.stop();
    expect(String(errors[0])).toContain("is not reachable");
  });
});
