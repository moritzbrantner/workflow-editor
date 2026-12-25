import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { readWorkbenchUrl } from "../test-environment";

// First visit to the Pages workbench: one line says what the page is, the guide explains the
// gestures and commands, and closing the line is remembered.

const workbench = readWorkbenchUrl(process.env);

test("introduces the page once and keeps the guide in the workflow menu", async ({ page }) => {
  await page.goto(workbench);
  const intro = page.getByRole("region", { name: "About this page" });
  const guide = page.getByRole("region", { name: "Guide" });
  await expect(intro).toBeVisible();
  await expect(page.locator('[data-slot="workflow-builder-node"]').first()).toBeVisible();

  const open = intro.getByRole("button", { name: "Open guide" });
  await open.click();
  await expect(guide.getByRole("button", { name: "Close guide" })).toBeFocused();
  await expect(guide.getByRole("link", { name: "Source code" })).toBeVisible();
  expect(
    (await new AxeBuilder({ page }).include('section[aria-label="Guide"]').analyze()).violations,
  ).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(guide).toBeHidden();
  await expect(open).toBeFocused();

  await intro.getByRole("button", { name: "Close this line" }).click();
  await expect(intro).toBeHidden();
  await page.reload();
  await expect(page.locator('[data-slot="workflow-builder-node"]').first()).toBeVisible();
  await expect(intro).toBeHidden();

  await page.getByRole("button", { name: "Sales Data Pipeline", exact: true }).click();
  await page.getByRole("button", { name: "Open guide" }).click();
  await expect(guide).toBeVisible();
});

test("shows the compile result on a phone instead of covering it with the Actions sheet", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chrome", "Phone layout");
  await page.goto(workbench);
  const layout = page.locator('[data-slot="workbench-layout"]');
  await expect(layout).toHaveAttribute("data-mobile-workbench", "true");
  await page.getByRole("button", { name: "Actions", exact: true }).click();
  await page.getByRole("button", { name: "Compile workflow", exact: true }).click();
  await expect(page.getByRole("region", { name: "Compiled contract" })).toBeVisible();
  await expect(layout).toHaveAttribute("data-mobile-sheet", "none");
});
