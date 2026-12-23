import { expect, test, type Page, type Route } from "@playwright/test";

import { readWorkbenchUrl } from "../test-environment";
import { createHash } from "node:crypto";

// Pages acceptance for isolated and real test runs (#107, Decision Atlas 5.17). The toolbar's Test
// command opens document settings at the Test section. Static Pages has no runner, so it says so
// and never claims a test ran. With a connected Workflow Engine host (answered in the browser),
// the data pipeline is tested isolated and for real by keyboard, with an exact worker count, without
// activating it first: each test registers the open document as a version (#271). The results say
// whether they are simulated. The real engine and runner journey is
// src/test-runs.acceptance.test.tsx.

const workbench = readWorkbenchUrl(process.env);
const storageKey = "moritzbrantner.workflow-editor.examples.v1";

async function storedPipeline(page: Page) {
  return page.evaluate(
    (key) =>
      JSON.parse(window.localStorage.getItem(key) ?? "null")?.documents.find(
        (entry: { id: string }) => entry.id === "data-pipeline",
      )?.document as unknown,
    storageKey,
  );
}

async function openTestByKeyboard(page: Page) {
  const command = page.getByRole("button", { name: "Test", exact: true });
  await command.focus();
  await page.keyboard.press("Enter");
  const section = page.getByRole("group", { name: "Test run" });
  await expect(section).toBeVisible();
  return section;
}

test("says on Pages that no runner tests the workflow", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop Pages acceptance");
  await page.goto(workbench);
  await page.evaluate(() => window.sessionStorage.clear());
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();

  const section = await openTestByKeyboard(page);
  await expect(section).toBeFocused();
  await expect(section).toContainText("No workflow runner is connected, so nothing is tested");
  await expect(section.getByRole("button")).toHaveCount(0);
  await expect(page.locator("[data-slot='workflow-run-results']")).toHaveCount(0);
  // The sample input profile is offered for the typed form.
  await expect(
    page.getByRole("region", { name: "Inputs" }).getByLabel("Input Export date"),
  ).toHaveValue("2026-10-18");
});

test("opens Test from the Actions sheet on a phone without claiming a run", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chrome", "Narrow-viewport entry path");
  await page.addInitScript(() => window.localStorage.clear());
  await page.goto(workbench);

  const layout = page.locator('[data-slot="workbench-layout"]');
  await layout
    .locator("[data-mobile-workbench-dock]")
    .getByRole("button", { name: "Actions", exact: true })
    .click();
  await layout
    .locator(':scope > [data-slot="workbench-toolbar"]')
    .getByRole("button", { name: "Test", exact: true })
    .click();
  const section = page.getByRole("group", { name: "Test run" });
  await expect(section).toBeInViewport();
  await expect(section).toBeFocused();
  await expect(section).toContainText("No workflow runner is connected, so nothing is tested");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
});

test("tests the data pipeline isolated and for real on a connected host by keyboard", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop Pages acceptance");
  const host = fakePipelineHost();
  await page.route("http://engine.test/**", (route) => host.handle(route));

  await page.goto(workbench);
  await page.evaluate(() => window.localStorage.clear());
  await page.goto(`${workbench}?engineHost=http://engine.test&engineToken=local-token`);
  await expect(
    page.getByRole("button", { name: "Sales Data Pipeline", exact: true }),
  ).toBeVisible();
  const designBefore = await storedPipeline(page);

  // The command lands on the mode choice; isolated is the default. Nothing was registered before.
  const section = await openTestByKeyboard(page);
  const isolated = section.getByRole("radio", { name: /^Isolated/u });
  await expect(isolated).toBeFocused();
  await expect(isolated).toBeChecked();
  await expect(section.getByText(/may cost money/u)).toHaveCount(0);

  await page.keyboard.press("Tab");
  await expect(section.getByLabel("Test workers")).toBeFocused();
  await page.keyboard.type("2");
  await page.keyboard.press("Tab");
  await expect(section.getByRole("button", { name: "Run isolated test" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(section.getByRole("status")).toHaveText(
    "Started isolated test run run-1 of data-pipeline v1 with 2 workers requested: external operations are mocked and results are simulated.",
  );
  const results = page.locator("[data-slot='workflow-run-results']");
  await expect(results).toHaveAttribute("data-run-id", "run-1");
  await expect(results).toHaveAttribute("data-evidence", "simulated");
  await expect(results).toContainText("Simulated results from an isolated test");
  await expect(results).toContainText("Effective workers: up to 2 at once");
  await expect(results.getByRole("listitem", { name: "Result Records" })).toContainText("north");

  // Real mode warns before launch; the same registered version runs with one worker.
  await isolated.focus();
  await page.keyboard.press("ArrowDown");
  const real = section.getByRole("radio", { name: /^Real/u });
  await expect(real).toBeChecked();
  await expect(section).toContainText("it may cost money and change external systems");
  await page.keyboard.press("Tab");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("1");
  await page.keyboard.press("Tab");
  await expect(section.getByRole("button", { name: "Run real test" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(section.getByRole("status")).toContainText("Started real test run run-2");
  await expect(results).toHaveAttribute("data-run-id", "run-2");
  await expect(results).toHaveAttribute("data-evidence", "real");
  await expect(results).not.toContainText("Simulated results");
  await expect(results).toContainText("Effective workers: up to 1 at once");

  expect(host.started).toEqual([
    {
      input: { exportDate: "2026-10-18", currency: "EUR" },
      mode: "simulated",
      maxWorkers: 2,
      workflowVersion: 1,
    },
    {
      input: { exportDate: "2026-10-18", currency: "EUR" },
      mode: "real",
      maxWorkers: 1,
      workflowVersion: 1,
    },
  ]);
  // Each test registered the unchanged document (one version), nothing was activated, and the
  // design is unchanged.
  expect(host.versions).toHaveLength(2);
  expect(host.versions[1]).toEqual(host.versions[0]);
  expect(host.activations).toHaveLength(0);
  expect(await storedPipeline(page)).toEqual(designBefore);
});

/** Workflow Engine's canonical JSON digest of a registered workflow (engine `digest.ts`). */
function digestOf(workflow: unknown) {
  const stable = (value: unknown): string => {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable(record[key])}`)
      .join(",")}}`;
  };
  return createHash("sha256").update(stable(workflow)).digest("hex");
}

/**
 * An in-browser stand-in for the engine host's activation, version, run, live and results routes.
 * It holds one version; registering the same digest again returns it (`created: false`).
 */
function fakePipelineHost() {
  const headers = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "authorization, content-type",
    "access-control-allow-methods": "GET, PUT, POST, OPTIONS",
  };
  const activations: unknown[] = [];
  const versions: unknown[] = [];
  const started: Array<{ mode?: string; maxWorkers?: number }> = [];
  let registered: { workflowVersion: number; workflowDigest: string } | undefined;
  const records = {
    simulated: [{ region: "north", amountCents: 12050, currency: "EUR" }],
    real: [{ region: "west", amountCents: 4210, currency: "EUR" }],
  };
  return {
    activations,
    versions,
    started,
    async handle(route: Route) {
      const call = route.request();
      const path = new URL(call.url()).pathname;
      const reply = (status: number, json: unknown) =>
        route.fulfill({ status, headers, contentType: "application/json", json });
      if (call.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (path === "/v1/workflows/data-pipeline/versions" && call.method() === "POST") {
        const body = call.postDataJSON() as { workflow: unknown };
        versions.push(body.workflow);
        const digest = digestOf(body.workflow);
        const created = registered?.workflowDigest !== digest;
        registered = { workflowVersion: 1, workflowDigest: digest };
        return reply(created ? 201 : 200, { workflowId: "data-pipeline", ...registered, created });
      }
      if (path === "/v1/workflows/data-pipeline/activation" && call.method() === "PUT") {
        const body = call.postDataJSON() as { workflow: unknown };
        activations.push(body);
        registered = { workflowVersion: 1, workflowDigest: digestOf(body.workflow) };
        return reply(200, { workflowId: "data-pipeline", ...registered, triggers: [] });
      }
      if (path === "/v1/workflows/data-pipeline/triggers") {
        return reply(200, { workflowId: "data-pipeline", ...registered, triggers: [] });
      }
      if (path === "/v1/workflows/data-pipeline/runs" && call.method() === "POST") {
        const body = call.postDataJSON() as { mode?: string };
        started.push(body);
        return reply(202, {
          runId: `run-${started.length}`,
          workflowId: "data-pipeline",
          workflowVersion: 1,
          mode: body.mode ?? "real",
        });
      }
      const run = /^\/v1\/runs\/(run-\d+)\/(live|results)$/u.exec(path);
      const request = run ? started[Number(run[1]!.slice(4)) - 1] : undefined;
      if (run && request) {
        const runId = run[1]!;
        const identity = { runId, workflowId: "data-pipeline", workflowVersion: 1 };
        if (run[2] === "live") {
          return reply(200, { ...identity, status: "succeeded", nodes: {}, live: false });
        }
        const simulated = request.mode === "simulated";
        const at = "2026-12-13T09:00:00.000Z";
        return reply(200, {
          ...identity,
          workflowDigest: registered?.workflowDigest,
          state: "succeeded",
          mode: "historical",
          evidence: simulated ? "simulated" : "real",
          outputs: {
            results: { records: records[simulated ? "simulated" : "real"], valid: true },
            warehouse: {},
          },
          artifacts: [],
          events: [
            { type: "run.started", runId, maxWorkers: request.maxWorkers ?? 4, timestamp: at },
            { type: "node.started", runId, nodeId: "sales-source", attempt: 1, timestamp: at },
            {
              type: "node.succeeded",
              runId,
              nodeId: "sales-source",
              attempt: 1,
              timestamp: at,
              outputs: { rows: [] },
            },
            { type: "node.skipped", runId, nodeId: "quarantine", timestamp: at },
            { type: "run.succeeded", runId, timestamp: at },
          ],
        });
      }
      if (path === "/v1/artifacts") return reply(200, { artifacts: [] });
      if (path === "/v1/tasks") return reply(200, { tasks: [] });
      return reply(404, { error: `No route for ${call.method()} ${path}.` });
    },
  };
}
