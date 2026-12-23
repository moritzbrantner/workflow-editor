// Issue #94 / Decision Atlas 5.25 in the real Pages workbench: an iteration body opens as its own
// tab "<workflow> › <iteration> body" with "↑ Parent", is rebuilt from scratch with ordinary graph
// gestures, gets its boundaries in the body's document settings, and survives a reload and compile.
import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "@playwright/test";

import { readWorkbenchUrl } from "../test-environment";

const workbench = readWorkbenchUrl(process.env);
const storageKey = "moritzbrantner.workflow-editor.examples.v1";
const exampleName = "Bounded Approximation (Newton √2)";
const iterationLabel = "Refine square root";
const bodyTab = `${exampleName} › ${iterationLabel} body`;

type Boundary = { wrapperPortId: string; nodeId: string; portId: string };
type StoredBody = {
  nodes: Array<{ id: string; kind?: string }>;
  edges: Array<{ sourceNodeId: string; targetNodeId: string }>;
  inputBoundaries: Boundary[];
  outputBoundaries: Boundary[];
};

async function storedBody(page: Page): Promise<StoredBody | undefined> {
  return page.evaluate(
    ({ key, name }) => {
      const library = JSON.parse(window.localStorage.getItem(key) ?? "null");
      const entry = library?.documents.find(
        (candidate: { name: string }) => candidate.name === name,
      );
      return entry?.document.nodes.find(
        (node: { kind?: string }) => node.kind === "control.iterate",
      )?.composition;
    },
    { key: storageKey, name: exampleName },
  );
}

async function addFromPalette(page: Page, label: string) {
  const expand = page.getByRole("button", { name: "Show Node palette", exact: true });
  if (await expand.isVisible()) await expand.click();
  const search = page
    .getByRole("textbox", { name: "Search node palette" })
    .filter({ visible: true })
    .first();
  await search.fill(label);
  await page
    .locator('[data-slot="workflow-palette-overlay"], [data-slot="workflow-palette"]')
    .getByText(label, { exact: true })
    .filter({ visible: true })
    .first()
    .click();
  await page.getByRole("button", { name: "Hide Node palette", exact: true }).click();
}

async function connect(page: Page, sourcePort: string, target: string) {
  const port = page.getByRole("button", { name: sourcePort, exact: true });
  await port.focus();
  await port.press("Shift+F10");
  const choice = page
    .getByRole("menu", { name: /Possible inputs/ })
    .getByRole("menuitem", { name: target, exact: true });
  await expect(choice).toHaveAttribute("aria-disabled", "false");
  await choice.focus();
  await choice.press("Enter");
}

async function deleteNode(page: Page, label: string) {
  await page.getByRole("button", { name: label, exact: true }).first().click();
  // The workbench keeps routine selection counts out of its toolbar (#250): the inspector shows it.
  await page.getByText("Node details", { exact: true }).click();
  await expect(
    page.locator('[data-workflow-pane="inspector"]').getByLabel("Label", { exact: true }),
  ).toHaveValue(label);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("button", { name: label, exact: true })).toHaveCount(0);
}

async function boundaries(page: Page) {
  await page.keyboard.press("Escape");
  const region = page.getByRole("region", { name: "Iteration boundaries" });
  if (!(await region.isVisible())) {
    await page.getByRole("button", { name: "Show Inspector" }).click();
  }
  await expect(region).toBeVisible();
  return region;
}

test("builds an iteration body from scratch in its own tab, then reloads and compiles", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === "mobile-chrome", "desktop canvas gestures");
  await page.goto(workbench);
  await expect(page.locator('[data-slot="workflow-builder-node"]').first()).toBeVisible();
  await page.getByRole("button", { name: "Sales Data Pipeline", exact: true }).click();
  const exampleId = await page.evaluate(
    ({ key, name }) =>
      JSON.parse(window.localStorage.getItem(key) ?? "null")?.documents.find(
        (entry: { name: string }) => entry.name === name,
      )?.id,
    { key: storageKey, name: exampleName },
  );
  await page.getByLabel("Workflow document", { exact: true }).selectOption(exampleId);
  await page.keyboard.press("Escape");
  // Give the imported example the full canvas width.
  await page.getByRole("button", { name: "Hide Node palette", exact: true }).click();

  // Open the body from the selected iteration node.
  await page.getByRole("button", { name: iterationLabel, exact: true }).first().click();
  await page.getByRole("button", { name: "Open body", exact: true }).click();
  await expect(page.getByRole("button", { name: `Switch to ${bodyTab}` })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(
    page.getByRole("button", { name: `Open parent workflow: ${exampleName}` }),
  ).toBeVisible();

  // Start from scratch: remove the shipped body nodes, including the composed stop predicate.
  for (const label of [
    "Newton step",
    "Within tolerance",
    "Square",
    "Absolute difference",
    "Epsilon",
    "Less than",
    "Both true",
  ]) {
    await deleteNode(page, label);
  }
  const settings = await boundaries(page);
  await expect(settings).toContainText("iteration-body-missing");

  // Rebuild it with ordinary palette and connection gestures.
  await addFromPalette(page, "Newton step");
  await addFromPalette(page, "Within tolerance");
  await connect(page, "Start Newton step Next", "Within tolerance Next");

  const region = await boundaries(page);
  await region.getByLabel("State feeds Newton step · Estimate", { exact: true }).check();
  await region.getByLabel("State feeds Within tolerance · Previous", { exact: true }).check();
  await region.getByLabel("Target feeds Newton step · Target", { exact: true }).check();
  await region
    .getByLabel("Next state", { exact: true })
    .selectOption({ label: "Newton step · Next" });
  await region
    .getByLabel("Converged (stop condition)", { exact: true })
    .selectOption({ label: "Within tolerance · Converged" });
  await expect(region.getByRole("status")).toHaveText("The iteration is valid.");

  // The body is saved inside the parent document and survives a reload.
  await expect.poll(async () => (await storedBody(page))?.outputBoundaries.length ?? 0).toBe(2);
  await page.reload();
  await expect(page.locator('[data-slot="workflow-builder-node"]').first()).toBeVisible();
  const body = (await storedBody(page))!;
  expect(body.nodes.map((node) => node.kind).sort()).toEqual([
    "math.compare.withinTolerance",
    "math.sqrt.newtonStep",
  ]);
  expect(body.edges).toHaveLength(1);
  expect(body.inputBoundaries).toHaveLength(3);
  expect(body.outputBoundaries.map((boundary) => boundary.wrapperPortId).sort()).toEqual([
    "converged",
    "next",
  ]);

  // The rebuilt workflow compiles to the v2 contract.
  await page.getByRole("button", { name: "Compile workflow", exact: true }).click();
  const contract = page.getByRole("region", { name: "Compiled contract" });
  await expect(contract).toContainText("v2");
  await expect(contract).toContainText(/max 10, stops when converged/i);
});

// Issue #96 / TECH-004: the shipped body composes its stop predicate from ordinary nodes and
// exposes a numeric `residual` measurement; authors edit both in the body's boundaries settings.
test("authors a composed stop predicate and a typed measurement, then exports and imports it", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === "mobile-chrome", "desktop canvas gestures");
  await page.goto(workbench);
  await expect(page.locator('[data-slot="workflow-builder-node"]').first()).toBeVisible();
  await page.getByRole("button", { name: "Sales Data Pipeline", exact: true }).click();
  const exampleId = await page.evaluate(
    ({ key, name }) =>
      JSON.parse(window.localStorage.getItem(key) ?? "null")?.documents.find(
        (entry: { name: string }) => entry.name === name,
      )?.id,
    { key: storageKey, name: exampleName },
  );
  await page.getByLabel("Workflow document", { exact: true }).selectOption(exampleId);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Hide Node palette", exact: true }).click();

  // The iteration inspector lists the typed measurement.
  await page.getByRole("button", { name: iterationLabel, exact: true }).first().click();
  await expect(page.getByLabel("Measurements", { exact: true })).toHaveValue(
    "residual: number ← residual.difference",
  );
  await page.getByRole("button", { name: "Open body", exact: true }).click();
  await expect(page.getByRole("button", { name: `Switch to ${bodyTab}` })).toHaveAttribute(
    "aria-current",
    "page",
  );

  const region = await boundaries(page);
  await expect(region.getByLabel("Converged (stop condition)", { exact: true })).toHaveValue(
    "both\u001fresult",
  );
  await expect(region.getByRole("list", { name: "Measurements" })).toContainText(
    "residual ← Absolute difference · Difference",
  );
  await expect(region.getByRole("status")).toHaveText("The iteration is valid.");

  // A numeric stop condition is rejected; the composed boolean is accepted again.
  const converged = region.getByLabel("Converged (stop condition)", { exact: true });
  await converged.selectOption({ label: "Absolute difference · Difference" });
  await expect(region.getByLabel("Iteration diagnostics")).toContainText("iteration-stop-type");
  await converged.selectOption({ label: "Both true · Result" });
  await expect(region.getByRole("status")).toHaveText("The iteration is valid.");

  // Remove and re-add the measurement; an invalid name is diagnosed.
  await region.getByRole("button", { name: "Remove measurement residual", exact: true }).click();
  await expect
    .poll(async () => (await storedBody(page))?.outputBoundaries.map((b) => b.wrapperPortId))
    .toEqual(["next", "converged"]);
  await region.getByLabel("Measurement name", { exact: true }).fill("bad name");
  await region
    .getByLabel("Measurement source", { exact: true })
    .selectOption({ label: "Absolute difference · Difference" });
  await region.getByRole("button", { name: "Add measurement", exact: true }).click();
  await expect(region.getByLabel("Iteration diagnostics")).toContainText(
    "iteration-boundary-invalid",
  );
  await region.getByRole("button", { name: "Remove measurement bad name", exact: true }).click();
  await region.getByLabel("Measurement name", { exact: true }).fill("residual");
  await region
    .getByLabel("Measurement source", { exact: true })
    .selectOption({ label: "Absolute difference · Difference" });
  await region.getByRole("button", { name: "Add measurement", exact: true }).click();
  await expect(region.getByRole("status")).toHaveText("The iteration is valid.");
  await expect
    .poll(async () => (await storedBody(page))?.outputBoundaries)
    .toEqual([
      { wrapperPortId: "next", nodeId: "newton-step", portId: "next" },
      { wrapperPortId: "converged", nodeId: "both", portId: "result" },
      { wrapperPortId: "residual", nodeId: "residual", portId: "difference" },
    ]);

  // The compiled contract names the stop output and the typed measurement.
  await page.getByRole("button", { name: "Compile workflow", exact: true }).click();
  const contract = page.getByRole("region", { name: "Compiled contract" });
  await expect(contract).toContainText(/max 10, stops when converged, measures residual/i);
  await expect(contract).toContainText('"measurements"');
  await page.getByRole("button", { name: "Close compiled contract", exact: true }).click();

  // Export and re-import keep the predicate and the measurement.
  await page.getByRole("button", { name: `Open parent workflow: ${exampleName}` }).click();
  await page.getByRole("button", { name: exampleName, exact: true }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON", exact: true }).click();
  const exported = JSON.parse(await readFile((await (await downloadPromise).path())!, "utf8"));
  const exportedBody = exported.document.nodes.find(
    (node: { kind?: string }) => node.kind === "control.iterate",
  ).composition as StoredBody;
  expect(exportedBody.outputBoundaries).toContainEqual({
    wrapperPortId: "residual",
    nodeId: "residual",
    portId: "difference",
  });
  const importedName = "Imported Newton √2";
  await page.getByLabel("Import workflow JSON", { exact: true }).setInputFiles({
    name: "newton.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ ...exported, documentName: importedName })),
  });
  await page.keyboard.press("Escape");
  await expect
    .poll(() =>
      page.evaluate(
        ({ key, name }) =>
          JSON.parse(window.localStorage.getItem(key) ?? "null")
            ?.documents.find((entry: { name: string }) => entry.name === name)
            ?.document.nodes.find((node: { kind?: string }) => node.kind === "control.iterate")
            ?.composition.outputBoundaries,
        { key: storageKey, name: importedName },
      ),
    )
    .toEqual(exportedBody.outputBoundaries);
});
