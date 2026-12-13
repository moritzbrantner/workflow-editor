import { expect, test, type Page } from "@playwright/test";

// Exact numeric inspector fields (#249, UI-008) in the Pages workbench, with real keyboard focus
// and pointer interaction: the Score lead template's optional "Qualified at" field (0–100) keeps
// incomplete, invalid and out-of-range drafts out of the inspector values, and every Apply puts
// exactly the accepted value into the document history — never a spurious 0 or NaN.

const workbench = "http://127.0.0.1:4175/";
const storageKey = "moritzbrantner.workflow-editor.examples.v1";

async function storedThreshold(page: Page) {
  return page.evaluate((key) => {
    const library = JSON.parse(window.localStorage.getItem(key) ?? "null");
    const data = library?.documents
      .find((entry: { id: string }) => entry.id === "lead-intake")
      ?.document.nodes.find((node: { id: string }) => node.id === "score")?.data as
      | Record<string, unknown>
      | undefined;
    return data?.threshold;
  }, storageKey);
}

async function openScoreLead(page: Page) {
  const leadIntake = page.getByRole("button", { name: "Lead Intake Automation", exact: true });
  const anyTitle = page.locator('button[aria-haspopup="dialog"]').first();
  await expect(anyTitle).toBeVisible();
  if (!(await leadIntake.isVisible())) {
    await anyTitle.click();
    await page.getByLabel("Workflow document", { exact: true }).selectOption("lead-intake");
    await page.keyboard.press("Escape");
  }
  await expect(leadIntake).toBeVisible();
  await page
    .locator('[data-slot="workflow-node-select"][aria-label="Score lead"]:visible')
    .first()
    .evaluate((element) => (element as HTMLElement).click());
}

test("keeps numeric drafts out of the document and commits exact values", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop inspector coverage");
  await page.goto(workbench);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await openScoreLead(page);

  const threshold = page
    .getByRole("spinbutton", { name: "Qualified at", exact: true })
    .filter({ visible: true });
  const apply = page.getByRole("button", { name: "Apply" }).filter({ visible: true }).first();
  const selectAll = process.platform === "darwin" ? "Meta+A" : "Control+A";
  await expect(threshold).toHaveValue("70");
  await expect(threshold).toHaveAttribute("aria-valuemin", "0");
  await expect(threshold).toHaveAttribute("aria-valuemax", "100");

  // An incomplete sign is kept while focused; Escape reverts it, so nothing is pending.
  await threshold.click();
  await page.keyboard.press(selectAll);
  await page.keyboard.type("-");
  await expect(threshold).toHaveValue("-");
  await expect(threshold).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(threshold).toHaveValue("70");
  await expect(apply).toBeDisabled();

  // Clearing the optional value and retyping an exact fraction, then Enter and Apply.
  await page.keyboard.press(selectAll);
  await page.keyboard.press("Backspace");
  await expect(threshold).toHaveValue("");
  await page.keyboard.type("42.");
  await expect(threshold).toHaveValue("42.");
  await page.keyboard.type("5");
  await page.keyboard.press("Enter");
  await expect(threshold).toHaveValue("42.5");
  await apply.click();
  await expect.poll(() => storedThreshold(page)).toBe(42.5);

  // An invalid draft reverts when focus leaves; the document keeps the accepted value.
  await threshold.click();
  await page.keyboard.press(selectAll);
  await page.keyboard.type("abc");
  await expect(threshold).toHaveValue("abc");
  await page.keyboard.press("Tab");
  await expect(threshold).toHaveValue("42.5");
  await expect(apply).toBeDisabled();

  // An out-of-range draft is never committed while typing (the in-range prefix 15 was); Enter
  // commits the nearest bound.
  await threshold.click();
  await page.keyboard.press(selectAll);
  await page.keyboard.type("150");
  await expect(threshold).toHaveValue("150");
  await expect(threshold).toHaveAttribute("aria-valuenow", "15");
  await page.keyboard.press("Enter");
  await expect(threshold).toHaveValue("100");
  await apply.click();
  await expect.poll(() => storedThreshold(page)).toBe(100);

  // A typed exact value commits with the pointer: clicking Apply applies what the field shows.
  await threshold.click();
  await page.keyboard.press(selectAll);
  await page.keyboard.type("12.75");
  await apply.click();
  await expect.poll(() => storedThreshold(page)).toBe(12.75);
  await expect(threshold).toHaveValue("12.75");

  // History holds exactly the applied values: no intermediate 0, NaN or empty commit.
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await undo.click();
  await expect.poll(() => storedThreshold(page)).toBe(100);
  await undo.click();
  await expect.poll(() => storedThreshold(page)).toBe(42.5);
  await undo.click();
  await expect.poll(() => storedThreshold(page)).toBeUndefined();
  await expect(undo).toBeDisabled();
});
