import { expect, test, type Page } from "@playwright/test";

// Pages acceptance for workflow triggers (#91, Decision Atlas 5.11 / 5.23): with nothing selected
// the inspector's document settings show a Triggers panel. Static Pages has no workflow host, so
// triggers are authored, validated and saved, and activation is reported as unavailable.

const workbench = "http://127.0.0.1:4175/";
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
