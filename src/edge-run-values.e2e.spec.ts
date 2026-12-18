import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page, type TestInfo } from "@playwright/test";

// Connection values (#258): selecting a Connection after a run shows what flowed through it,
// with real or simulated evidence, failure, a bounded large value, a withheld secret and a file's
// lineage and verified download. The runs are the fixture app's deterministic, test-only
// engine-shaped results (`?fixture=edge-values`); inspection never changes the document.

const reviewDir = path.join(process.cwd(), "docs/review/258-edge-values");

/** Review captures are written only on request, so ordinary runs leave the tree clean. */
async function captureReview(page: Page, testInfo: TestInfo, name: string) {
  if (process.env.WORKFLOW_EDITOR_REVIEW_CAPTURES !== "1") return;
  mkdirSync(reviewDir, { recursive: true });
  await page.screenshot({ path: path.join(reviewDir, `${testInfo.project.name}-${name}`) });
}

async function selectEdge(page: Page, id: string) {
  const edge = page
    .locator(`[data-slot="workflow-builder-edge-hit"][aria-label="Connection ${id}"]`)
    .first();
  await edge.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("selected-edge-id")).toHaveText(JSON.stringify(id));
  const show = page.getByRole("button", { name: "Show Inspector", exact: true });
  if (await show.isVisible()) await show.click();
}

const valueSection = (page: Page) =>
  page.locator('[data-slot="workflow-edge-run-value"]:visible').first();

async function showRun(page: Page, key: string) {
  // On a phone the inspector drawer covers the fixture's run controls; reach them by keyboard.
  const button = page.getByRole("button", { name: `Show ${key} run`, exact: true });
  await button.focus();
  await page.keyboard.press("Enter");
}

test("shows what flowed through a connection, read-only", async ({ page }, testInfo) => {
  await page.goto(
    `/?fixture=edge-values&execution=1&storageKey=edge-values-${testInfo.project.name}-${testInfo.retry}&clearStorageKey=1`,
  );
  await expect(page.getByTestId("edge-count")).toHaveText("12");
  const documentBefore = await page.getByTestId("document-json").textContent();

  // No run: the editor says it executes nothing.
  await selectEdge(page, "e-count");
  await expect(valueSection(page)).toHaveAttribute("data-availability", "no-run");
  await expect(valueSection(page)).toContainText("No run value.");

  // A real run: a typed scalar with fan-in.
  await showRun(page, "succeeded");
  await selectEdge(page, "e-count");
  const section = valueSection(page);
  await expect(section).toHaveAttribute("data-availability", "value");
  await expect(section).toHaveAttribute("data-evidence", "real");
  await expect(section).toContainText("Connection values reported by the connected host.");
  await expect(section).toContainText("Load sales · Count: number");
  await expect(section).toContainText("One of 2 connections into this input");
  await expect(section.locator("pre")).toHaveText("2");

  // A large value is a bounded preview; a secret-like one is withheld.
  await selectEdge(page, "e-heights");
  await expect(section).toHaveAttribute("data-availability", "truncated");
  await selectEdge(page, "e-token");
  await expect(section).toHaveAttribute("data-availability", "redacted");
  await expect(page.locator("body")).not.toContainText("wh-secret");

  // The retained mesh: receipt, provenance, consumers and a verified download.
  await selectEdge(page, "e-mesh-out");
  await expect(section).toHaveAttribute("data-value-kind", "artifact");
  await expect(section).toContainText("model/gltf-binary");
  await expect(section).toContainText("Terrain · mesh · attempt 2");
  const lineage = section.getByRole("group", { name: "Lineage" });
  await expect(lineage.getByRole("listitem")).toHaveText([
    /Inspect mesh · Mesh\s*\(Succeeded\)/u,
    /Results · Mesh\s*\(Succeeded\)\s*this connection/u,
  ]);
  await section.scrollIntoViewIfNeeded();
  await captureReview(page, testInfo, "artifact-lineage.png");
  const download = page.waitForEvent("download");
  // The phone fixture page pans its visual viewport, so pointer hit checks miss; use the keyboard.
  await section.getByRole("button", { name: "Download mesh.glb" }).focus();
  await page.keyboard.press("Enter");
  const file = await download;
  expect(file.suggestedFilename()).toBe("mesh.glb");
  expect(readFileSync((await file.path())!).byteLength).toBe(24);
  await expect(section.getByRole("status")).toHaveText("Downloaded mesh.glb.");

  // A failed run reports the failure on the connection; its bytes were never retained.
  await showRun(page, "failed");
  await selectEdge(page, "e-receipt");
  await expect(section).toHaveAttribute("data-availability", "failed");
  await expect(section.getByRole("alert")).toHaveText(
    "Publish failed: The warehouse refused the batch.",
  );
  await section.scrollIntoViewIfNeeded();
  await captureReview(page, testInfo, "failed.png");

  // An isolated test is labelled simulated, never as real execution.
  await showRun(page, "simulated");
  await selectEdge(page, "e-mesh-out");
  await expect(section).toHaveAttribute("data-evidence", "simulated");
  await expect(section).toContainText(
    "Simulated connection values from an isolated test with mocked operations.",
  );
  await section.scrollIntoViewIfNeeded();
  await captureReview(page, testInfo, "simulated.png");

  // A live run has no values yet.
  await showRun(page, "running");
  await selectEdge(page, "e-seed");
  await expect(section).toHaveAttribute("data-availability", "unavailable");

  expect(await page.getByTestId("document-json").textContent()).toBe(documentBefore);
});
