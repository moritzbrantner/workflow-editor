import { expect, test, type Page } from "@playwright/test";

import { readWorkbenchUrl } from "../test-environment";

// Pages acceptance for workflow triggers (#91, Decision Atlas 5.11 / 5.23): with nothing selected
// the inspector's document settings show a Triggers panel. Static Pages has no workflow host, so
// triggers are authored, validated and saved, and activation is reported as unavailable.

const workbench = readWorkbenchUrl(process.env);
const storageKey = "moritzbrantner.workflow-editor.examples.v1";

async function storedTriggers(page: Page) {
  return page.evaluate((key) => {
    const library = JSON.parse(window.localStorage.getItem(key) ?? "null");
    return library?.documents.find((entry: { id: string }) => entry.id === "data-pipeline")
      ?.document?.triggers as unknown;
  }, storageKey);
}

async function openTriggers(page: Page) {
  const triggers = page.getByRole("region", { name: "Triggers" });
  if (!(await triggers.isVisible())) {
    await page.getByRole("button", { name: "Show Inspector" }).click();
  }
  await expect(triggers).toBeVisible();
  return triggers;
}

test("authors and reloads triggers on Pages and reports activation as unavailable", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop Pages acceptance");
  await page.goto(workbench);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();

  const triggers = await openTriggers(page);
  await expect(triggers).toContainText("Activation unavailable: no workflow host is connected.");
  await expect(triggers.getByRole("button", { name: "Activate triggers" })).toHaveCount(0);

  await triggers.getByRole("button", { name: "Add trigger" }).click();
  await triggers.getByLabel("Trigger 1 type").selectOption({ label: "Schedule (cron)" });
  await triggers.getByLabel("Trigger 1 schedule").fill("every night");
  await expect(triggers.getByRole("alert")).toContainText("not a five-field cron expression");
  await triggers.getByLabel("Trigger 1 schedule").fill("0 2 * * *");
  // The pipeline's required export date has no value for a scheduled run without a profile.
  await expect(triggers.getByRole("alert")).toContainText("choose an input profile");
  await expect(triggers.getByRole("button", { name: "Apply triggers" })).toBeDisabled();

  await triggers.getByLabel("Trigger 1 type").selectOption({ label: "File arrival" });
  await triggers.getByLabel("Trigger 1 filter").fill("exports/*.csv");
  await triggers.getByRole("button", { name: "Apply triggers" }).click();
  await expect
    .poll(() => storedTriggers(page))
    .toEqual([
      { id: "manual-1", type: "event", source: "file", event: "created", filter: "exports/*.csv" },
    ]);

  await page.reload();
  const reloaded = await openTriggers(page);
  await expect(reloaded.getByLabel("Trigger 1 type")).toHaveValue("event:file");
  await expect(reloaded.getByLabel("Trigger 1 filter")).toHaveValue("exports/*.csv");
  await expect(reloaded).toContainText("Activation unavailable");
});

test("connects the workbench to a Workflow Engine host given in the URL", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop Pages acceptance");
  // The host's HTTP API (workflow-engine `createWorkflowEngineHost`), answered in the browser.
  const requests: Array<{ method: string; url: string; auth?: string; body?: unknown }> = [];
  let activated: Array<{ triggerId: string; state: string; runCount: number }> = [];
  await page.route("http://engine.test/**", async (route) => {
    const request = route.request();
    requests.push({
      method: request.method(),
      url: request.url(),
      auth: request.headers().authorization,
      body: request.postDataJSON() ?? undefined,
    });
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-allow-methods": "GET, PUT, OPTIONS",
    };
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }
    if (request.method() === "PUT") {
      const { deployment } = request.postDataJSON() as {
        deployment: { triggers: Array<{ trigger: { id: string } }> };
      };
      activated = deployment.triggers.map(({ trigger }) => ({
        triggerId: trigger.id,
        state: "active",
        runCount: 0,
      }));
    }
    await route.fulfill({
      status: 200,
      headers,
      contentType: "application/json",
      json: { workflowId: "data-pipeline", workflowVersion: 1, triggers: activated },
    });
  });

  await page.goto(workbench);
  await page.evaluate(() => window.localStorage.clear());
  await page.goto(`${workbench}?engineHost=http://engine.test&engineToken=local-token`);
  // The token leaves the address bar once it is read.
  await expect.poll(() => new URL(page.url()).searchParams.get("engineToken")).toBeNull();
  expect(new URL(page.url()).searchParams.get("engineHost")).toBe("http://engine.test");

  const triggers = await openTriggers(page);
  await expect(triggers).toContainText("Workflow Engine · engine.test");
  await expect(triggers).not.toContainText("Activation unavailable");
  await triggers.getByRole("button", { name: "Add trigger" }).click();
  await triggers.getByLabel("Trigger 1 type").selectOption({ label: "Webhook" });
  await triggers.getByLabel("Trigger 1 path").fill("/hooks/sales");
  await triggers.getByRole("button", { name: "Apply triggers" }).click();
  await triggers.getByRole("button", { name: "Activate triggers" }).click();
  await expect(triggers.getByRole("status")).toHaveText("Triggers activated.");
  await expect(triggers.getByLabel("Trigger 1 host status")).toHaveText("Active · 0 runs");

  const activation = requests.find((request) => request.method === "PUT");
  expect(activation?.url).toBe("http://engine.test/v1/workflows/data-pipeline/activation");
  expect(activation?.auth).toBe("Bearer local-token");
  expect(activation?.body).toMatchObject({
    workflow: { format: "@moritzbrantner/workflow/compiled" },
    deployment: {
      format: "workflow-editor.trigger-deployment",
      version: 1,
      triggers: [{ trigger: { id: "manual-1", type: "webhook", path: "/hooks/sales" } }],
    },
  });
  expect(
    requests.some(
      (request) =>
        request.method === "GET" &&
        request.url === "http://engine.test/v1/workflows/data-pipeline/triggers",
    ),
  ).toBe(true);
});
