import { expect, test, type Page } from "@playwright/test";

// Pages acceptance for typed workflow outputs (#102, Decision Atlas 5.15): the data pipeline's End
// node declares named, typed outputs that are shown and authored in document settings. Static
// Pages has no workflow host, so it reports no run results and offers no file downloads.

const workbench = "http://127.0.0.1:4175/";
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
