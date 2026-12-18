// #257: one breadcrumb trail for workflow references, iteration bodies and compositions. Opening
// a level by keyboard, menu or inspector and returning by crumb, ↑ or Alt+↑ restores the level's
// selection (the instance it was left through) and its view; reloading follows the library's
// persistence contract. Fixture: `?fixture=nested` in the Playwright app (Order Pipeline with two
// references to "Enrich", whose lookup is another document also named "Enrich", a missing
// reference, an iteration body and a composition).
import { mkdirSync } from "node:fs";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

const reviewDir = path.join(process.cwd(), "docs/review/257-nested-navigation");

/** Review captures are written only on request, so ordinary runs leave the tree clean. */
async function captureReview(page: Page, testInfo: TestInfo, name: string) {
  if (process.env.WORKFLOW_EDITOR_REVIEW_CAPTURES !== "1") {
    return;
  }
  mkdirSync(reviewDir, { recursive: true });
  const bottom = await page
    .locator("[data-slot='workflow-builder-surface']")
    .first()
    .evaluate((surface) => surface.getBoundingClientRect().bottom + window.scrollY + 8);
  const width = page.viewportSize()!.width;
  await page.screenshot({
    path: path.join(reviewDir, `${testInfo.project.name}-${name}.png`),
    fullPage: true,
    clip: { x: 0, y: 0, width, height: Math.ceil(bottom) },
  });
}

async function gotoFixture(page: Page, testInfo: TestInfo) {
  const key = `nested-${testInfo.titlePath.join("-").replace(/[^a-z0-9]+/gi, "-")}`;
  await page.goto(`/?fixture=nested&storageKey=${key}&clearStorageKey=1`);
  await expect(page.getByTestId("active-document-name")).toHaveText("Order Pipeline");
  await expect(page.getByTestId("node-count")).toHaveText("6");
}

const trail = (page: Page) => page.getByRole("navigation", { name: "Workflow hierarchy" });
const crumbs = (page: Page) => trail(page).getByRole("listitem");
const nodeTitle = (page: Page, label: string) =>
  page.locator(`[data-slot="workflow-node-select"][aria-label="${label}"]:visible`).first();

async function documentPath(page: Page) {
  return JSON.parse((await page.getByTestId("document-path-json").textContent()) ?? "[]");
}

/**
 * Chooses a node menu item by keyboard. A pointer press on a node menu item is taken by
 * GraphCanvas's surface as an empty-canvas press (the portaled menu bubbles through React), so
 * items are chosen by keyboard until graph-editor ignores presses from outside its surface.
 */
async function chooseFromNodeMenu(page: Page, nodeLabel: string, item: string | RegExp) {
  await page.getByRole("button", { name: `Open ${nodeLabel} menu`, exact: true }).focus();
  await page.keyboard.press("Enter");
  const menuItem = page.getByRole("menuitem", { name: item });
  await expect(menuItem).toBeVisible();
  return menuItem;
}

async function selectNode(page: Page, label: string) {
  // A programmatic click, like the other workbench specs: it selects without starting a drag.
  await nodeTitle(page, label).evaluate((element) => (element as HTMLElement).click());
  await expect(page.getByTestId("selection-json")).toContainText(`"label":"${label}"`);
}

async function titleBox(page: Page, label: string) {
  const box = (await nodeTitle(page, label).boundingBox())!;
  return { x: Math.round(box.x), y: Math.round(box.y) };
}

/**
 * Pans the canvas with the wheel so a restored view is distinguishable from the default one, and
 * returns where `label` ends up once the pan has landed.
 */
async function panCanvas(page: Page, dx: number, label: string) {
  const before = await titleBox(page, label);
  const surface = page.locator("[data-slot='workflow-builder-surface']").first();
  const box = (await surface.boundingBox())!;
  await page.mouse.move(box.x + box.width - 40, box.y + box.height - 40);
  await page.mouse.wheel(dx, 0);
  await expect.poll(async () => (await titleBox(page, label)).x).not.toBe(before.x);
  return titleBox(page, label);
}

test.describe("nested workflow navigation", () => {
  test("opens two reference levels, edits the child, returns to an ancestor and reloads", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "desktop keyboard path");
    await gotoFixture(page, testInfo);

    await selectNode(page, "Enrich shipping");
    const parentView = await panCanvas(page, 120, "Enrich shipping");

    // Level 1 by keyboard: Enter on the selected node's title.
    await nodeTitle(page, "Enrich shipping").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("active-document-name")).toHaveText("Enrich");
    await expect(crumbs(page)).toHaveText(["Order Pipeline", "Enrich"]);
    await expect(trail(page)).toContainText("Shared by 2 nodes");

    // Level 2 from the node menu; both documents are called "Enrich".
    const openLookup = await chooseFromNodeMenu(page, "Lookup address", "Open workflow");
    await openLookup.focus();
    await page.keyboard.press("Enter");
    await expect(crumbs(page)).toHaveText([
      "Order Pipeline",
      "Enrich (via Enrich shipping)",
      "Enrich (via Lookup address)",
    ]);
    expect(await documentPath(page)).toEqual([
      { documentId: "orders" },
      { documentId: "enrich", referenceNodeId: "enrich-shipping" },
      { documentId: "lookup", referenceNodeId: "lookup" },
    ]);
    await expect(page.getByTestId("node-count")).toHaveText("2");
    await captureReview(page, testInfo, "two-levels");
    const axe = await new AxeBuilder({ page })
      .include("[data-slot='workflow-document-breadcrumbs']")
      .analyze();
    expect(axe.violations).toEqual([]);

    // An authorized edit in the child document.
    const deleteScore = await chooseFromNodeMenu(page, "Score", "Delete");
    await deleteScore.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("node-count")).toHaveText("1");

    // Direct return to the top-level ancestor restores its instance and view.
    await trail(page).getByRole("button", { name: "Order Pipeline", exact: true }).click();
    await expect(page.getByTestId("active-document-name")).toHaveText("Order Pipeline");
    await expect(trail(page)).toHaveCount(0);
    await expect(page.getByTestId("selected-node-id")).toHaveText('"enrich-shipping"');
    expect(await titleBox(page, "Enrich shipping")).toEqual(parentView);
    // Keyboard focus stays on the canvas, so Enter opens the same level again.
    await expect(page.locator("[data-slot='workflow-builder-surface']").first()).toBeFocused();

    // The child edit was saved to the referenced document, not to the parent.
    await expect(page.getByTestId("save-state")).toHaveText("Saved");
    await page.reload();
    await expect(page.getByTestId("active-document-name")).toHaveText("Order Pipeline");
    const library = JSON.parse((await page.getByTestId("library-json").textContent()) ?? "{}");
    const documents = Object.fromEntries(
      library.documents.map((entry: { id: string; document: { nodes: unknown[] } }) => [
        entry.id,
        entry.document.nodes.length,
      ]),
    );
    expect(documents).toEqual({ orders: 6, enrich: 2, lookup: 1 });
  });

  test("returns with Alt+↑ to the instance it was opened from and restores a body's view", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "desktop keyboard path");
    await gotoFixture(page, testInfo);

    await selectNode(page, "Enrich billing");
    await page.keyboard.press("Enter");
    await expect(crumbs(page)).toHaveText(["Order Pipeline", "Enrich"]);
    expect((await documentPath(page))[1]).toEqual({
      documentId: "enrich",
      referenceNodeId: "enrich-billing",
    });
    await page.keyboard.press("Alt+ArrowUp");
    await expect(trail(page)).toHaveCount(0);
    await expect(page.getByTestId("selected-node-id")).toHaveText('"enrich-billing"');

    // An iteration body keeps no stored viewport; it returns to the view it last showed.
    await selectNode(page, "Retry until valid");
    await page.keyboard.press("Enter");
    await expect(crumbs(page)).toHaveText(["Order Pipeline", "Retry until valid body"]);
    await expect(trail(page)).toContainText("Embedded");
    const bodyView = await panCanvas(page, 160, "Validate");
    await page.keyboard.press("Alt+ArrowUp");
    await expect(page.getByTestId("selected-node-id")).toHaveText('"retry"');
    await page.keyboard.press("Enter");
    await expect(crumbs(page)).toHaveText(["Order Pipeline", "Retry until valid body"]);
    expect(await titleBox(page, "Validate")).toEqual(bodyView);
  });

  test("opens a composition read-only and explains a missing reference", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "desktop menus");
    await gotoFixture(page, testInfo);
    const before = await page.getByTestId("library-json").textContent();

    const openComposition = await chooseFromNodeMenu(page, "Normalize", "Open composition");
    await openComposition.focus();
    await page.keyboard.press("Enter");
    await expect(crumbs(page)).toHaveText(["Order Pipeline", "Normalize"]);
    await expect(trail(page)).toContainText("Read-only");
    await expect(nodeTitle(page, "Trim")).toBeVisible();
    await captureReview(page, testInfo, "composition");
    // The read-only view offers no edits: its nodes have no Rename or Delete menu.
    await expect(page.getByRole("button", { name: "Open Trim menu", exact: true })).toHaveCount(0);
    await page.locator("[data-slot='workflow-builder-surface']").first().focus();
    await page.keyboard.press("Alt+ArrowUp");
    await expect(page.getByTestId("selected-node-id")).toHaveText('"normalize"');
    expect(await page.getByTestId("library-json").textContent()).toBe(before);

    // A missing reference stays listed, disabled with its state, and the inspector explains it.
    const missing = await chooseFromNodeMenu(page, "Legacy step", /Open workflow/);
    await expect(missing).toContainText("Missing document");
    await expect(missing).toBeDisabled();
    await page.keyboard.press("Escape");
    await selectNode(page, "Legacy step");
    await expect(page.locator("[data-slot='workflow-reference-unavailable']")).toContainText(
      "“archived-step” is not in the library",
    );
    await page.keyboard.press("Enter");
    await expect(trail(page)).toHaveCount(0);
    await captureReview(page, testInfo, "missing-reference");
  });

  test("navigates down and up by touch on the phone workbench", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile-chrome", "touch path");
    await page.addInitScript(() => window.localStorage.clear());
    await page.goto("http://127.0.0.1:4175/");
    await page.getByRole("button", { name: "Sales Data Pipeline", exact: true }).tap();
    await page.getByLabel("Workflow document", { exact: true }).selectOption("lead-intake");
    await page.keyboard.press("Escape");
    const dock = page.locator("[data-mobile-workbench-dock]");
    const inspector = page.locator('[data-workflow-pane="inspector"]');
    const enrich = page.locator('[data-slot="workflow-builder-node"][data-node-id="enrich"]');

    // Tap the reference node, then Open workflow in the inspector sheet.
    await nodeTitle(page, "Enrich lead").tap();
    await expect(enrich).toHaveAttribute("data-selected", "true");
    await dock.getByRole("button", { name: "Info", exact: true }).tap();
    await inspector.getByRole("button", { name: "Open workflow", exact: true }).tap();

    // The trail leads the one-row phone header.
    await expect(crumbs(page)).toHaveText(["Lead Intake Automation", "Enrich Lead"]);
    await expect(trail(page)).toBeInViewport();
    await expect(
      trail(page).getByRole("button", { name: /^Open parent workflow/ }),
    ).toBeInViewport();
    if (await inspector.isVisible()) {
      await dock.getByRole("button", { name: "Info", exact: true }).tap();
    }
    await captureReview(page, testInfo, "phone-trail");

    // Tapping the ancestor crumb returns with the opening instance selected.
    await trail(page).getByRole("button", { name: "Lead Intake Automation", exact: true }).tap();
    await expect(trail(page)).toHaveCount(0);
    await expect(enrich).toHaveAttribute("data-selected", "true");
  });
});
