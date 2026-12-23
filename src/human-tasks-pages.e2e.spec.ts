import { expect, test, type Page, type Route } from "@playwright/test";

import { readWorkbenchUrl } from "../test-environment";

// Pages acceptance for human tasks (#105): the Approval Checklist example authors an approval with
// approve/reject branches and a typed correction step; static Pages compiles it (and the Incident
// Escalation workflow that references it) without claiming to run a task.

const workbench = readWorkbenchUrl(process.env);

async function openDocument(page: Page, id: string, name: string) {
  await page.getByRole("button", { name: "Sales Data Pipeline", exact: true }).click();
  await page.getByLabel("Workflow document", { exact: true }).selectOption(id);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
}

async function compile(page: Page) {
  await page.getByRole("button", { name: "Compile workflow", exact: true }).click();
  const region = page.getByRole("region", { name: "Compiled contract" });
  await expect(region).toBeVisible();
  const text = await region.innerText();
  await page.getByRole("button", { name: "Close compiled contract" }).click();
  return text;
}

test("authors and compiles approval and typed-input tasks on Pages", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop Pages acceptance");
  await page.goto(workbench);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();

  await openDocument(page, "approval-checklist", "Approval Checklist");
  for (const port of ["Approve checklist Approved", "Approve checklist Rejected"]) {
    await expect(page.getByRole("button", { name: `Start ${port}`, exact: true })).toBeAttached();
  }
  await expect(
    page.locator('[data-slot="workflow-node-select"][aria-label="Request correction"]').first(),
  ).toBeAttached();
  expect(await compile(page)).toContain("Compiled contract v1");

  // The checklist's start/end interface matches the reference in Incident Escalation.
  await page.getByRole("button", { name: "Approval Checklist", exact: true }).click();
  await page.getByLabel("Workflow document", { exact: true }).selectOption("incident-escalation");
  await page.keyboard.press("Escape");
  expect(await compile(page)).toContain("Compiled contract v3");
});

test("says on Pages that no host runs or answers tasks", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop Pages acceptance");
  await page.goto(workbench);
  await page.evaluate(() => window.sessionStorage.clear());
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await openDocument(page, "approval-checklist", "Approval Checklist");
  await showInspector(page);

  const inputs = page.getByRole("region", { name: "Inputs" });
  await expect(inputs).toContainText("No workflow host is connected, so runs are unavailable");
  await expect(inputs.getByRole("button", { name: "Run with these inputs" })).toHaveCount(0);
  await expect(page.locator('[data-slot="workflow-pending-human-task"]')).toHaveCount(0);

  await selectNode(page, "Approve checklist");
  await expect(page.locator('[data-slot="workflow-human-task-host-state"]')).toContainText(
    "No workflow host is connected, so this task never waits for a person here.",
  );
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
});

test("runs the checklist on a connected host and answers its tasks by keyboard", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop Pages acceptance");
  // Workflow Engine's connected host (engine #74, #76), answered in the browser: the run waits at
  // the approval; a rejection takes it to the typed correction; the answer finishes the same run.
  const host = fakeChecklistHost();
  await page.route("http://engine.test/**", (route) => host.handle(route));

  await page.goto(workbench);
  await page.evaluate(() => window.localStorage.clear());
  await page.goto(`${workbench}?engineHost=http://engine.test&engineToken=local-token`);
  await openDocument(page, "approval-checklist", "Approval Checklist");
  await showInspector(page);
  const designBefore = await storedDocument(page, "approval-checklist");

  const triggers = page.getByRole("region", { name: "Triggers" });
  await triggers.getByRole("button", { name: "Activate triggers" }).click();
  await expect(triggers.getByRole("status")).toHaveText("Triggers activated.");

  const inputs = page.getByRole("region", { name: "Inputs" });
  await inputs.getByLabel("Input Request").fill('{"checklist":"incident-7"}');
  await inputs.getByRole("button", { name: "Run with these inputs" }).focus();
  await page.keyboard.press("Enter");
  await expect(inputs.getByRole("status")).toHaveText(
    "Started run run-7 of approval-checklist v1, the version last activated on the host.",
  );
  expect(host.started).toEqual([{ input: { request: { checklist: "incident-7" } } }]);

  // Nothing is selected, so the inspector lists the waiting task with its context.
  const approval = page.getByRole("region", { name: "Pending task Approve checklist" });
  await expect(approval).toContainText("Is the incident checklist complete?");
  await expect(approval).toContainText("run run-7");
  await expect(approval.getByLabel("Task context")).toContainText('"checklist": "incident-7"');
  await approval.getByRole("button", { name: "Reject" }).focus();
  await page.keyboard.press("Enter");

  const correction = page.getByRole("region", { name: "Pending task Request correction" });
  await expect(correction).toContainText("Which checklist step is missing?");
  await correction.getByLabel("Task value").focus();
  await page.keyboard.type("Notify on-call");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(correction.getByRole("button", { name: "Submit value" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(correction).toHaveCount(0);
  expect(host.responses).toEqual([
    { taskId: "approval", body: { decision: "rejected" } },
    { taskId: "correction", body: { value: "Notify on-call" } },
  ]);
  expect(host.runs).toEqual(["run-7"]);
  // Waiting and answering never became design changes.
  expect(await storedDocument(page, "approval-checklist")).toEqual(designBefore);
});

async function showInspector(page: Page) {
  const inputs = page.getByRole("region", { name: "Inputs" });
  if (!(await inputs.isVisible())) {
    await page.getByRole("button", { name: "Show Inspector" }).click();
  }
  await expect(inputs).toBeVisible();
}

async function selectNode(page: Page, label: string) {
  await page
    .locator(`[data-slot="workflow-node-select"][aria-label="${label}"]`)
    .first()
    .evaluate((element) => (element as HTMLElement).click());
}

async function storedDocument(page: Page, id: string) {
  return page.evaluate(
    (documentId) =>
      JSON.parse(
        window.localStorage.getItem("moritzbrantner.workflow-editor.examples.v1") ?? "null",
      )?.documents.find((entry: { id: string }) => entry.id === documentId)?.document as unknown,
    id,
  );
}

/** An in-browser stand-in for the engine host's run, task and live routes. */
function fakeChecklistHost() {
  const headers = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "authorization, content-type",
    "access-control-allow-methods": "GET, PUT, POST, OPTIONS",
  };
  const started: unknown[] = [];
  const responses: Array<{ taskId: string; body: unknown }> = [];
  const runs: string[] = [];
  let waitingAt: "approval" | "correction" | undefined;
  let state = "none";
  const humanTasks = {
    approval: {
      kind: "approval",
      prompt: "Is the incident checklist complete?",
      outcomes: ["approved", "rejected"],
    },
    correction: {
      kind: "input",
      prompt: "Which checklist step is missing?",
      responseType: { kind: "typescript", source: "string" },
    },
  };
  const request = { checklist: "incident-7" };
  const run = { runId: "run-7", workflowId: "approval-checklist", workflowVersion: 1 };
  return {
    started,
    responses,
    runs,
    async handle(route: Route) {
      const call = route.request();
      const url = new URL(call.url());
      const path = url.pathname;
      const reply = (status: number, json: unknown) =>
        route.fulfill({ status, headers, contentType: "application/json", json });
      if (call.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (path === "/v1/workflows/approval-checklist/runs" && call.method() === "POST") {
        started.push(call.postDataJSON());
        runs.push(run.runId);
        state = "waiting";
        waitingAt = "approval";
        return reply(202, { ...run, mode: "real" });
      }
      if (path === "/v1/runs/run-7/live") {
        return reply(200, {
          ...run,
          status: state,
          nodes: {
            request: { state: "succeeded" },
            ...(waitingAt ? { [waitingAt]: { state: "suspended" } } : {}),
          },
          live: false,
        });
      }
      if (path === "/v1/tasks") {
        return reply(200, {
          tasks: waitingAt
            ? [
                {
                  ...run,
                  nodeId: waitingAt,
                  taskId: waitingAt,
                  humanTask: humanTasks[waitingAt],
                  request:
                    waitingAt === "approval"
                      ? { humanTask: humanTasks.approval, request }
                      : { humanTask: humanTasks.correction, context: request },
                  since: "2026-12-13T09:00:00.000Z",
                },
              ]
            : [],
        });
      }
      const answer = /^\/v1\/runs\/run-7\/tasks\/([^/]+)\/response$/u.exec(path);
      if (answer) {
        if (answer[1] !== waitingAt) {
          return reply(409, { error: "Task is not pending.", code: "WORKFLOW_TASK_NOT_PENDING" });
        }
        responses.push({ taskId: answer[1]!, body: call.postDataJSON() });
        waitingAt = waitingAt === "approval" ? "correction" : undefined;
        state = waitingAt ? "waiting" : "succeeded";
        return reply(202, { ...run, taskId: answer[1], status: "running" });
      }
      if (path === "/v1/runs/run-7/results") {
        return reply(200, {
          ...run,
          workflowDigest: "digest",
          state,
          mode: "historical",
          evidence: "real",
          outputs: {},
          artifacts: [],
          events: [],
        });
      }
      if (path === "/v1/artifacts") return reply(200, { artifacts: [] });
      // Activation and trigger status.
      return reply(200, {
        workflowId: "approval-checklist",
        workflowVersion: 1,
        triggers: call.method() === "PUT" ? [{ triggerId: "manual-1", state: "active" }] : [],
      });
    },
  };
}
