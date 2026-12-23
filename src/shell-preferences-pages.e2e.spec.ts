// Hosted Pages dogfooding of the shared settings and input-bindings foundations (#191).
//
// S1 One shared setting (read-only canvas, settings-browser user scope) changes actual canvas
//    behavior: a node drags while editable and stays put while read-only, across a reload.
// S2 A remapped shell shortcut (input-bindings runtime + portable profile) dispatches after the
//    preferences panel closes and survives a reload; while the panel is open — including while the
//    recorder captures keys — no shell command dispatches.
// S3 Shell shortcuts never take keys from text entry or from editor-owned shortcuts.
// S4 Malformed persisted state falls back to defaults without breaking the workbench.
//
// Dispatch counts are read from `main[data-shell-dispatches]`, which the workbench increments
// once per shell command the runtime dispatches.
import { expect, test, type Locator, type Page } from "@playwright/test";

import { readWorkbenchUrl } from "../test-environment";

const workbench = readWorkbenchUrl(process.env);
const settingsKey = "moritzbrantner.workflow-editor.examples.shared-settings.v1";
const bindingsKey = "moritzbrantner.workflow-editor.examples.input-bindings.v1";

async function openFresh(page: Page) {
  await page.goto(workbench);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await waitForWorkbench(page);
}

async function waitForWorkbench(page: Page) {
  await expect(page.locator('[data-slot="workflow-builder-node"]').first()).toBeVisible();
  // Preference commands (F9) apply once the shared settings session has loaded.
  await expect(page.locator("main[data-shell-dispatches]")).toHaveAttribute(
    "data-shared-settings",
    "ready",
  );
}

const shell = (page: Page) => page.locator("main[data-shell-dispatches]");
const dispatches = async (page: Page) =>
  Number(await shell(page).getAttribute("data-shell-dispatches"));

async function openPreferences(page: Page, isMobile: boolean) {
  if (isMobile) {
    const layout = page.locator('[data-slot="workbench-layout"]');
    if ((await layout.getAttribute("data-mobile-sheet")) !== "actions") {
      await page
        .locator("[data-mobile-workbench-dock]")
        .getByRole("button", { name: "Actions", exact: true })
        .click();
    }
  }
  await page.getByRole("button", { name: /^Preferences/ }).click();
  const panel = page.getByRole("region", { name: "Workbench preferences" });
  await expect(panel).toBeVisible();
  return panel;
}

async function closePreferences(page: Page, isMobile: boolean) {
  await page.getByRole("button", { name: "Close preferences" }).click();
  await expect(page.getByRole("region", { name: "Workbench preferences" })).toBeHidden();
  if (isMobile) {
    // Dismiss the Actions sheet the panel was opened from, uncovering the canvas.
    await page
      .locator("[data-mobile-workbench-dock]")
      .getByRole("button", { name: "Actions", exact: true })
      .click();
    await expect(page.locator('[data-slot="workbench-layout"]')).toHaveAttribute(
      "data-mobile-sheet",
      "none",
    );
  }
}

/** The id of a node whose header is on screen and not covered by palette or chrome. */
async function uncoveredNodeId(page: Page) {
  const id = await page.evaluate(() => {
    for (const node of document.querySelectorAll<HTMLElement>(
      '[data-slot="workflow-builder-node"]',
    )) {
      const box = node.getBoundingClientRect();
      const x = box.left + Math.min(48, box.width / 3);
      const y = box.top + 14;
      if (x < 0 || y < 0 || x + 80 > window.innerWidth || y + 60 > window.innerHeight) continue;
      if (node.contains(document.elementFromPoint(x, y))) return node.dataset.nodeId ?? null;
    }
    return null;
  });
  if (!id) throw new Error("no uncovered node to drag");
  return id;
}

/** Drags a node by its header and returns how far it moved on screen. */
async function dragNode(page: Page, node: Locator, dx: number, dy: number) {
  const before = await node.boundingBox();
  if (!before) throw new Error("node must be visible");
  const x = before.x + Math.min(48, before.width / 3);
  const y = before.y + 14;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
  // Let a committed move render before measuring.
  await page.waitForTimeout(150);
  const after = await node.boundingBox();
  return { x: (after?.x ?? before.x) - before.x, y: (after?.y ?? before.y) - before.y };
}

const readOnlySwitch = (panel: Locator) => panel.getByRole("switch", { name: /Read-only canvas/ });

test("S1 the shared read-only setting locks node dragging and survives reload", async ({
  page,
  isMobile,
}) => {
  await openFresh(page);
  const node = page.locator(
    `[data-slot="workflow-builder-node"][data-node-id="${await uncoveredNodeId(page)}"]`,
  );
  await expect(shell(page)).toHaveAttribute("data-canvas-read-only", "false");

  // Editable canvas: a node manipulation is owned by graph-editor and moves the node.
  const moved = await dragNode(page, node, 60, 40);
  expect(Math.abs(moved.x) + Math.abs(moved.y)).toBeGreaterThan(20);

  let panel = await openPreferences(page, isMobile);
  await expect(readOnlySwitch(panel)).toBeEnabled();
  await expect(readOnlySwitch(panel)).not.toBeChecked();
  await readOnlySwitch(panel).click();
  await expect(readOnlySwitch(panel)).toBeChecked();
  await closePreferences(page, isMobile);
  await expect(shell(page)).toHaveAttribute("data-canvas-read-only", "true");
  expect(await page.evaluate((key) => window.localStorage.getItem(key), settingsKey)).toContain(
    "workflow.canvas.readOnly",
  );

  const locked = await dragNode(page, node, 60, 40);
  expect(Math.abs(locked.x) + Math.abs(locked.y)).toBeLessThan(2);

  await page.reload();
  await waitForWorkbench(page);
  await expect(shell(page)).toHaveAttribute("data-canvas-read-only", "true");
  const stillLocked = await dragNode(page, node, 60, 40);
  expect(Math.abs(stillLocked.x) + Math.abs(stillLocked.y)).toBeLessThan(2);

  panel = await openPreferences(page, isMobile);
  await expect(readOnlySwitch(panel)).toBeChecked();
  await expect(panel.getByRole("link", { name: "Graph Editor" })).toHaveAttribute(
    "href",
    "https://moritzbrantner.github.io/graph-editor/",
  );
  await expect(panel.getByRole("link", { name: "Timeline Editor" })).toHaveAttribute(
    "href",
    "https://moritzbrantner.github.io/timeline-editor/",
  );
  await panel.getByRole("button", { name: "Reset preferences" }).click();
  await expect(readOnlySwitch(panel)).not.toBeChecked();
  await closePreferences(page, isMobile);
  await expect(shell(page)).toHaveAttribute("data-canvas-read-only", "false");
  const unlocked = await dragNode(page, node, 60, 40);
  expect(Math.abs(unlocked.x) + Math.abs(unlocked.y)).toBeGreaterThan(20);
  // No shell shortcut was pressed in this flow.
  expect(await dispatches(page)).toBe(0);
});

test("S2 a remapped shell shortcut dispatches only after the panel closes and survives reload", async ({
  page,
  isMobile,
}, testInfo) => {
  await openFresh(page);
  const compiled = page.getByRole("region", { name: "Compiled contract" });
  const events: string[] = [];

  // Default F8 compiles the open workflow: expected 1 dispatch.
  await page.keyboard.press("F8");
  await expect(compiled).toBeVisible();
  expect(await dispatches(page)).toBe(1);
  events.push("F8 default -> compile");
  await page.getByRole("button", { name: "Close compiled contract" }).click();

  const panel = await openPreferences(page, isMobile);
  // The runtime is suspended while the panel is open: expected 0 new dispatches.
  await page.keyboard.press("F8");
  await page.keyboard.press("F9");
  await expect(compiled).toBeHidden();
  await expect(shell(page)).toHaveAttribute("data-canvas-read-only", "false");
  expect(await dispatches(page)).toBe(1);

  // Record F4 for "Compile workflow". The recorder captures F8 and F4 without dispatching.
  const compileRow = panel.getByRole("row").filter({ hasText: "Compile workflow" });
  await compileRow.getByRole("button", { name: "Edit", exact: true }).click();
  const recorder = panel.getByLabel(/Shortcut recorder/);
  await recorder.focus();
  await page.keyboard.press("F8");
  await panel.getByRole("button", { name: "Clear", exact: true }).first().click();
  await recorder.focus();
  await page.keyboard.press("F4");
  await expect(recorder).toContainText("F4");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(compileRow).toContainText("F4");
  await expect(compiled).toBeHidden();
  expect(await dispatches(page)).toBe(1);
  if (!isMobile) {
    await page.screenshot({ path: testInfo.outputPath("workbench-preferences.png") });
  }
  await closePreferences(page, isMobile);

  // The old key no longer dispatches; the new one does: expected 1 new dispatch.
  await page.keyboard.press("F8");
  await expect(compiled).toBeHidden();
  expect(await dispatches(page)).toBe(1);
  await page.keyboard.press("F4");
  await expect(compiled).toBeVisible();
  expect(await dispatches(page)).toBe(2);
  events.push("F8 after remap -> none", "F4 remapped -> compile");

  const stored = JSON.parse(
    (await page.evaluate((key) => window.localStorage.getItem(key), bindingsKey)) ?? "null",
  );
  expect(stored).toMatchObject({ schemaVersion: 1, registryVersion: 1 });

  await page.reload();
  await waitForWorkbench(page);
  expect(await dispatches(page)).toBe(0);
  await page.keyboard.press("F8");
  await expect(compiled).toBeHidden();
  await page.keyboard.press("F4");
  await expect(compiled).toBeVisible();
  expect(await dispatches(page)).toBe(1);
  events.push("reload: F8 -> none", "reload: F4 -> compile");
  testInfo.annotations.push({
    type: "shell dispatches",
    description: `expected 2 before reload and 1 after; observed ${events.join("; ")}`,
  });
});

test("S3 shell shortcuts leave text entry and editor shortcuts alone", async ({
  page,
  isMobile,
}) => {
  await openFresh(page);
  const nodes = page.locator('[data-slot="workflow-builder-node"]');

  // F9 toggles the shared read-only preference: 2 presses, 2 dispatches.
  await page.keyboard.press("F9");
  await expect(shell(page)).toHaveAttribute("data-canvas-read-only", "true");
  await page.keyboard.press("F9");
  await expect(shell(page)).toHaveAttribute("data-canvas-read-only", "false");
  expect(await dispatches(page)).toBe(2);

  // Text entry keeps its keys: no dispatch while typing in the node search.
  if (isMobile) {
    await page
      .locator("[data-mobile-workbench-dock]")
      .getByRole("button", { name: "Nodes", exact: true })
      .click();
  }
  const search = page.getByPlaceholder("Search nodes").first();
  await search.focus();
  await page.keyboard.press("F9");
  await page.keyboard.press("F8");
  expect(await dispatches(page)).toBe(2);
  await expect(shell(page)).toHaveAttribute("data-canvas-read-only", "false");
  await search.blur();
  if (isMobile) {
    await page
      .locator("[data-mobile-workbench-dock]")
      .getByRole("button", { name: "Nodes", exact: true })
      .click();
  }

  // Editor-owned Delete still removes the selected node while the shell runtime is attached.
  const count = await nodes.count();
  await nodes
    .nth(1)
    .locator('[data-slot="workflow-node-select"]')
    .first()
    .evaluate((element) => (element as HTMLElement).click());
  await page.locator("body").focus();
  await page.keyboard.press("Delete");
  await expect(nodes).toHaveCount(count - 1);
  expect(await dispatches(page)).toBe(2);
});

test("S4 malformed stored preferences fall back to defaults", async ({ page }) => {
  await page.goto(workbench);
  await page.evaluate(
    ([settings, bindings]) => {
      window.localStorage.setItem(settings, "{not a snapshot");
      window.localStorage.setItem(bindings, JSON.stringify({ registryVersion: "x" }));
    },
    [settingsKey, bindingsKey],
  );
  await page.reload();
  await waitForWorkbench(page);
  await expect(page.locator("[data-shell-status]")).toContainText("could not be restored");
  await expect(shell(page)).toHaveAttribute("data-canvas-read-only", "false");
  await page.keyboard.press("F8");
  await expect(page.getByRole("region", { name: "Compiled contract" })).toBeVisible();
  expect(await dispatches(page)).toBe(1);
});
