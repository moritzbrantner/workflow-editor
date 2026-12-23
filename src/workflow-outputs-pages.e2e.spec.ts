import { expect, test, type Page } from "@playwright/test";

import { readWorkbenchUrl } from "../test-environment";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// Pages acceptance for typed workflow outputs (#102, Decision Atlas 5.15): the data pipeline's End
// node declares named, typed outputs that are shown and authored in document settings. Static
// Pages has no workflow host, so it reports no run results and offers no file downloads.

const workbench = readWorkbenchUrl(process.env);
const storageKey = "moritzbrantner.workflow-editor.examples.v1";

async function storedOutputs(page: Page) {
  return page.evaluate((key) => {
    const library = JSON.parse(window.localStorage.getItem(key) ?? "null");
    const entry = library?.documents.find((item: { id: string }) => item.id === "data-pipeline");
    const end = entry?.document?.nodes.find((node: { id: string }) => node.id === "results");
    return (end?.inputs as Array<{ id: string; type: unknown }> | undefined)?.map((port) => [
      port.id,
      port.type,
    ]);
  }, storageKey);
}

test("shows and authors typed outputs on Pages without claiming a run", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop Pages acceptance");
  await page.goto(workbench);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();

  const outputs = page.getByRole("region", { name: "Outputs" });
  if (!(await outputs.isVisible())) {
    await page.getByRole("button", { name: "Show Inspector" }).click();
  }
  await expect(outputs).toBeVisible();
  await expect(outputs.getByRole("listitem", { name: "Output Records" })).toContainText(
    "SalesRecord[]",
  );
  await expect(outputs.getByRole("listitem", { name: "Output Valid" })).toContainText("boolean");
  await expect(outputs).toContainText("No run results.");
  await expect(outputs.getByRole("button", { name: /^Download/u })).toHaveCount(0);

  // A new output is checked with the document's TypeScript declarations before it is added.
  await outputs.getByLabel("New output name").fill("rejected");
  await outputs.getByLabel("New output TypeScript type").fill("SalesRecrod[]");
  await expect(outputs.getByRole("alert")).toContainText("SalesRecrod");
  await expect(outputs.getByRole("button", { name: "Add output" })).toBeDisabled();
  await outputs.getByLabel("New output TypeScript type").fill("SalesRecord[]");
  await outputs.getByRole("button", { name: "Add output" }).click();
  await expect(outputs.getByRole("listitem", { name: "Output rejected" })).toContainText(
    "SalesRecord[]",
  );
  await expect
    .poll(() => storedOutputs(page))
    .toEqual([
      ["records", { kind: "typescript", source: "SalesRecord[]" }],
      ["valid", { kind: "boolean" }],
      ["rejected", { kind: "typescript", source: "SalesRecord[]" }],
    ]);

  // Compiling the contract still says nothing was executed.
  await page.getByRole("button", { name: "Compile workflow", exact: true }).click();
  await expect(page.getByRole("region", { name: "Compiled contract" })).toContainText(
    "not executed",
  );
});

test("shows a connected host's latest triggered run and downloads its file", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop Pages acceptance");
  // Workflow Engine's connected host (engine #71), answered in the browser: the media pipeline's
  // webhook started run-42, whose End output `variant` is a retained image.
  const bytes = Buffer.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const artifact = {
    kind: "artifact",
    artifactId: "art-42",
    mediaType: "image/webp",
    byteLength: bytes.byteLength,
    sha256,
    name: "variant.webp",
    provenance: {
      runId: "run-42",
      nodeId: "publish",
      portId: "artifact",
      attempt: 1,
      workflowId: "media-pipeline",
      workflowVersion: 1,
      workflowDigest: "digest",
      producedAt: "2026-12-13T09:00:03.000Z",
    },
  };
  let activated = false;
  let runStarted = false;
  const requested: string[] = [];
  const headers = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "authorization, content-type",
    "access-control-allow-methods": "GET, PUT, OPTIONS",
    "access-control-expose-headers": "content-disposition, x-artifact-sha256, etag",
  };
  await page.route("http://engine.test/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }
    requested.push(`${request.method()} ${path}`);
    if (path === "/v1/artifacts/art-42") {
      await route.fulfill({
        status: 200,
        headers: { ...headers, "x-artifact-sha256": sha256 },
        contentType: "image/webp",
        body: bytes,
      });
      return;
    }
    if (request.method() === "PUT") activated = true;
    const triggers = !activated
      ? []
      : runStarted
        ? [
            {
              triggerId: "manual-1",
              state: "active",
              runCount: 1,
              lastRunId: "run-42",
              lastOccurrenceAt: "2026-12-13T09:00:00.000Z",
            },
          ]
        : [{ triggerId: "manual-1", state: "active", runCount: 0 }];
    const json =
      path === "/v1/runs/run-42/results"
        ? {
            runId: "run-42",
            workflowId: "media-pipeline",
            workflowVersion: 1,
            workflowDigest: "digest",
            state: "succeeded",
            mode: "historical",
            evidence: "real",
            outputs: { variant: artifact },
            artifacts: [artifact],
            events: [
              { type: "run.started", runId: "run-42", timestamp: "2026-12-13T09:00:00.000Z" },
              {
                type: "node.succeeded",
                runId: "run-42",
                nodeId: "publish",
                attempt: 1,
                timestamp: "2026-12-13T09:00:03.000Z",
                outputs: { artifact },
              },
              { type: "run.succeeded", runId: "run-42", timestamp: "2026-12-13T09:00:04.000Z" },
            ],
          }
        : path === "/v1/artifacts"
          ? { artifacts: [artifact] }
          : { workflowId: "media-pipeline", workflowVersion: 1, triggers };
    await route.fulfill({ status: 200, headers, contentType: "application/json", json });
  });

  await page.goto(workbench);
  await page.evaluate(() => window.localStorage.clear());
  await page.goto(`${workbench}?engineHost=http://engine.test&engineToken=local-token`);
  await page.getByRole("button", { name: "Sales Data Pipeline", exact: true }).click();
  await page.getByLabel("Workflow document", { exact: true }).selectOption("media-pipeline");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Product Image Generation", exact: true }),
  ).toBeVisible();
  const outputs = page.getByRole("region", { name: "Outputs" });
  if (!(await outputs.isVisible())) {
    await page.getByRole("button", { name: "Show Inspector" }).click();
  }
  await expect(outputs).toContainText("No run results.");

  const triggersPanel = page.getByRole("region", { name: "Triggers" });
  await triggersPanel.getByRole("button", { name: "Add trigger" }).click();
  await triggersPanel.getByLabel("Trigger 1 type").selectOption({ label: "Webhook" });
  await triggersPanel.getByLabel("Trigger 1 path").fill("/hooks/media");
  await triggersPanel.getByRole("button", { name: "Apply triggers" }).click();
  await triggersPanel.getByRole("button", { name: "Activate triggers" }).click();
  await expect(triggersPanel.getByRole("status")).toHaveText("Triggers activated.");
  const designBefore = await storedDocument(page, "media-pipeline");

  // Meanwhile the host's webhook starts run-42; the next inspection reports it.
  runStarted = true;
  await triggersPanel.getByRole("button", { name: "Refresh status" }).click();
  await expect(triggersPanel.getByLabel("Trigger 1 host status")).toContainText("run-42");
  await expect(outputs).toContainText("Results reported by the connected host.");
  const file = outputs.getByLabel("Result Variant");
  await expect(file).toContainText("· artifact · attempt 1");
  const metadata = await file.textContent();
  for (const text of [
    "variant.webp",
    "image/webp",
    "12 B",
    sha256,
    "run-42",
    "media-pipeline v1",
  ]) {
    expect(metadata).toContain(text);
  }

  const download = page.waitForEvent("download");
  await file.getByRole("button", { name: "Download variant.webp" }).click();
  const saved = await download;
  expect(saved.suggestedFilename()).toBe("variant.webp");
  expect(readFileSync(await saved.path())).toEqual(bytes);
  await expect(file.getByRole("status")).toHaveText("Downloaded variant.webp.");
  expect(requested).toContain("GET /v1/artifacts/art-42");
  // Results never become design changes.
  expect(await storedDocument(page, "media-pipeline")).toEqual(designBefore);
});

async function storedDocument(page: Page, id: string) {
  return page.evaluate(
    ([key, documentId]) =>
      JSON.parse(window.localStorage.getItem(key) ?? "null")?.documents.find(
        (entry: { id: string }) => entry.id === documentId,
      )?.document as unknown,
    [storageKey, id] as const,
  );
}
