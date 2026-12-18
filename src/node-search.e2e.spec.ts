// #255: create nodes at the cursor through a searchable menu, from the empty canvas, Tab, the
// toolbar or a port (which wires the new node), as one undoable edit.
import { mkdirSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page, type TestInfo } from "@playwright/test";

type Snapshot = {
  nodes: Array<{ id: string; label: string; x: number; y: number }>;
  edges: Array<{
    sourceNodeId: string;
    sourcePortId: string;
    targetNodeId: string;
    targetPortId: string;
  }>;
  viewport?: { x: number; y: number; zoom: number };
};

const reviewDir = path.join(process.cwd(), "docs/review/255-node-search");

/** Review captures are written only on request, so ordinary runs leave the tree clean. */
async function captureReview(page: Page, name: string) {
  if (process.env.WORKFLOW_EDITOR_REVIEW_CAPTURES !== "1") {
    return;
  }
  mkdirSync(reviewDir, { recursive: true });
  await page.screenshot({ path: path.join(reviewDir, name) });
}

async function readDocument(page: Page) {
  return JSON.parse((await page.getByTestId("document-json").textContent()) ?? "null") as Snapshot;
}

async function gotoFixture(page: Page, testInfo: TestInfo) {
  const key = `node-search-${testInfo.titlePath.join("-").replace(/[^a-z0-9]+/gi, "-")}`;
  await page.goto(`/?storageKey=${key}&clearStorageKey=1`);
  await expect(page.getByTestId("node-count")).toHaveText("3");
}

/** A point on the empty canvas, away from nodes, edges, overlays and canvas chrome. */
async function emptyCanvasPoint(page: Page, prefer: "right" | "left" = "right") {
  const point = await page
    .locator("[data-slot='workflow-builder-surface']")
    .first()
    .evaluate((surface, side) => {
      const rect = surface.getBoundingClientRect();
      const blocked =
        "[data-slot='workflow-builder-node'], [data-slot='workflow-builder-edge-hit'], [data-slot='workflow-builder-minimap'], [data-slot='workflow-builder-toolbar'], button";
      for (let fy = 0.55; fy < 0.95; fy += 0.05) {
        for (let step = 0; step < 16; step += 1) {
          const fx = side === "right" ? 0.85 - step * 0.04 : 0.15 + step * 0.04;
          const x = rect.left + rect.width * fx;
          const y = rect.top + rect.height * fy;
          const hit = document.elementFromPoint(x, y);
          if (hit && surface.contains(hit) && !hit.closest(blocked)) {
            return { x: Math.round(x), y: Math.round(y) };
          }
        }
      }
      return null;
    }, prefer);
  expect(point).not.toBeNull();
  return point!;
}

/** Screen position of the graph origin: the canvas viewport layer's top-left corner. */
async function graphOrigin(page: Page) {
  const box = await page.locator("[data-slot='workflow-builder-viewport']").first().boundingBox();
  expect(box).not.toBeNull();
  return { x: box!.x, y: box!.y };
}

async function nodeCenter(page: Page, nodeId: string) {
  const box = await page
    .locator(`[data-slot='workflow-builder-node'][data-node-id='${nodeId}']`)
    .first()
    .boundingBox();
  expect(box).not.toBeNull();
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

type Point = { x: number; y: number };

async function outputDotCenter(page: Page, nodeId: string, portId: string) {
  const dot = page
    .locator(
      `[data-slot='workflow-builder-node'][data-node-id='${nodeId}'] [data-slot='workflow-node-port'][data-port-direction='output'][data-port-id='${portId}'] [data-slot='workflow-node-port-dot']`,
    )
    .first();
  await expect(dot).toBeVisible();
  const box = (await dot.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Drags a wire from `from` and releases it at `to`, by mouse, or by touch through CDP (Playwright
 * has no touch drag).
 */
async function dragWire(page: Page, from: Point, to: Point, pointer: "mouse" | "touch" = "mouse") {
  const steps = Array.from({ length: 8 }, (_, index) => ({
    x: from.x + ((to.x - from.x) * (index + 1)) / 8,
    y: from.y + ((to.y - from.y) * (index + 1)) / 8,
  }));
  if (pointer === "mouse") {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (const step of steps) {
      // oxlint-disable-next-line no-await-in-loop -- pointer moves are dispatched in order.
      await page.mouse.move(step.x, step.y);
    }
    await page.mouse.up();
    return;
  }
  const session = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", point?: Point) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: point ? [{ x: point.x, y: point.y }] : [],
    });
  await touch("touchStart", from);
  for (const step of steps) {
    // oxlint-disable-next-line no-await-in-loop -- touch moves are dispatched in order.
    await touch("touchMove", step);
  }
  // Rest before lifting, as a finger placing a wire does: Chrome reads an instant lift after fast
  // moves as a fling and swallows the next tap.
  await page.waitForTimeout(150);
  await touch("touchMove", to);
  await touch("touchEnd");
  await session.detach();
}

test.describe("node search at the cursor", () => {
  test.skip(({ isMobile }) => isMobile, "Desktop pointer and keyboard entry");

  test("creates the filtered template centred on the cursor at any pan and zoom, undoably", async ({
    page,
  }, testInfo) => {
    await gotoFixture(page, testInfo);
    const surface = page.locator("[data-slot='workflow-builder-surface']").first();
    const box = (await surface.boundingBox())!;

    // Move away from the default viewport: pan with the wheel and zoom in with Ctrl+wheel.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(-90, 0);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -160);
    await page.keyboard.up("Control");
    await expect
      .poll(async () => (await readDocument(page)).viewport?.zoom ?? 1)
      .toBeGreaterThan(1.1);

    const point = await emptyCanvasPoint(page);
    const originAtClick = await graphOrigin(page);
    await page.mouse.click(point.x, point.y, { button: "right" });
    const search = page.getByRole("combobox", { name: "Add node" });
    await expect(search).toBeFocused();

    // Typed filtering keeps the matching template; the list follows the palette search text.
    await search.fill("rou");
    const options = page.getByRole("listbox", { name: "Node templates" }).getByRole("option");
    await expect(options).toHaveCount(1);
    await expect(options.first()).toContainText("Decision");
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-slot='workflow-node-search']")).toHaveCount(0);

    await expect(page.getByTestId("node-count")).toHaveText("4");
    const created = (await readDocument(page)).nodes.find((node) => node.label === "Decision")!;
    expect(created).toBeTruthy();
    await expect(page.getByTestId("selection-json")).toContainText(`"id":"${created.id}"`);
    // The canvas chrome may reflow once the new node is selected (the inspector narrows the canvas
    // and its toolbar can wrap), so compare in graph space: the node sits where the cursor was.
    const center = await nodeCenter(page, created.id);
    const origin = await graphOrigin(page);
    center.x -= origin.x - originAtClick.x;
    center.y -= origin.y - originAtClick.y;
    expect(Math.abs(center.x - point.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(center.y - point.y)).toBeLessThanOrEqual(2);

    // One history entry.
    await page.getByRole("button", { name: "Undo", exact: true }).first().click();
    await expect(page.getByTestId("node-count")).toHaveText("3");
    await page.getByRole("button", { name: "Redo", exact: true }).first().click();
    await expect(page.getByTestId("node-count")).toHaveText("4");
  });

  test("Tab on the canvas opens the search at the pointer without trapping focus", async ({
    page,
  }, testInfo) => {
    await gotoFixture(page, testInfo);
    const surface = page.locator("[data-slot='workflow-builder-surface']").first();
    const point = await emptyCanvasPoint(page, "left");
    await page.mouse.move(point.x, point.y);
    await surface.focus();

    // Shift+Tab keeps ordinary traversal.
    await page.keyboard.press("Shift+Tab");
    await expect(page.locator("[data-slot='workflow-node-search']")).toHaveCount(0);
    await surface.focus();

    await page.keyboard.press("Tab");
    const dialog = page.getByRole("dialog", { name: "Add node" });
    await expect(dialog).toBeVisible();
    const dialogBox = (await dialog.boundingBox())!;
    expect(Math.abs(dialogBox.x - point.x)).toBeLessThanOrEqual(2);
    // Opens at the pointer, or moves up just enough to stay inside the viewport.
    const viewportHeight = page.viewportSize()!.height;
    expect(
      Math.abs(dialogBox.y - point.y) <= 2 ||
        Math.abs(dialogBox.y + dialogBox.height - (viewportHeight - 8)) <= 2,
    ).toBe(true);

    // Escape cancels without changes and returns focus to the canvas.
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(surface).toBeFocused();
    await expect(page.getByTestId("node-count")).toHaveText("3");

    // Tab again opens it; a further Tab closes it and continues past the canvas.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("combobox", { name: "Add node" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog).toHaveCount(0);
    await expect(surface).not.toBeFocused();
    expect(
      await page.evaluate(() => {
        const active = document.activeElement;
        return Boolean(active && active !== document.body);
      }),
    ).toBe(true);
    await expect(page.getByTestId("node-count")).toHaveText("3");

    // Typing into a field never opens the search.
    await page.getByRole("button", { name: "Add node", exact: true }).first().click();
    await expect(dialog).toBeVisible();
    await page.keyboard.type("zzz");
    await expect(dialog).toContainText("No matching nodes");
    await page.keyboard.press("Tab");
    await expect(dialog).toHaveCount(0);
  });

  test("double-click on the empty canvas opens the search; a press outside cancels", async ({
    page,
  }, testInfo) => {
    await gotoFixture(page, testInfo);
    const point = await emptyCanvasPoint(page);
    await page.mouse.dblclick(point.x, point.y);
    const dialog = page.getByRole("dialog", { name: "Add node" });
    await expect(dialog).toBeVisible();
    const before = await readDocument(page);
    const outside = await emptyCanvasPoint(page, "left");
    const dialogBox = (await dialog.boundingBox())!;
    expect(
      outside.x < dialogBox.x ||
        outside.x > dialogBox.x + dialogBox.width ||
        outside.y < dialogBox.y ||
        outside.y > dialogBox.y + dialogBox.height,
    ).toBe(true);
    await page.mouse.click(outside.x, outside.y);
    await expect(dialog).toHaveCount(0);
    expect((await readDocument(page)).nodes).toEqual(before.nodes);
  });

  test("a port creates only compatible nodes and wires the chosen one in one undoable edit", async ({
    page,
  }, testInfo) => {
    await gotoFixture(page, testInfo);
    const port = page
      .locator(
        "[data-slot='workflow-builder-node'][data-node-id='output'] [data-slot='workflow-node-port'][data-port-direction='input'][data-port-id='in']",
      )
      .first();
    // An unconnected input port is not a focus stop; right-click it where its own node is on top.
    const point = await port.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const node = element.closest("[data-slot='workflow-builder-node']");
      for (let x = rect.left + 1; x < rect.right; x += 2) {
        const y = rect.top + rect.height / 2;
        if (node?.contains(document.elementFromPoint(x, y))) {
          return { x, y };
        }
      }
      return null;
    });
    expect(point).not.toBeNull();
    await page.mouse.click(point!.x, point!.y, { button: "right" });
    await page.getByRole("menuitem", { name: "Create connected node…" }).click();

    const dialog = page.getByRole("dialog", { name: "Add node connected to Output In" });
    await expect(dialog).toBeVisible();
    const options = dialog.getByRole("option");
    // Webhook has no output and is not offered; Object produces an object, not a string.
    await expect(dialog.getByRole("option", { name: /Webhook/ })).toHaveCount(0);
    const object = dialog.getByRole("option", { name: /Object/ });
    await expect(object).toHaveAttribute("aria-disabled", "true");
    await expect(object).toContainText("No output matches string");
    await expect(options.first()).toContainText("Decision");
    await expect(options.first()).toContainText("→ Yes");
    // A template with two compatible ports is listed once per port: the port is chosen explicitly.
    await expect(dialog.getByRole("option", { name: /Decision.*→ No/ })).toBeVisible();
    await captureReview(page, "port-search.png");

    // Even a forced press on the disabled candidate creates nothing.
    await object.click({ force: true });
    await expect(page.getByTestId("node-count")).toHaveText("3");

    await page.keyboard.type("str");
    // "str" also matches the string port types; the label prefix match ranks first.
    await expect(options.first()).toContainText("String");
    await expect(options.first()).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");

    await expect(page.getByTestId("node-count")).toHaveText("4");
    const after = await readDocument(page);
    const created = after.nodes.find((node) => node.label === "String")!;
    expect(after.edges).toContainEqual(
      expect.objectContaining({
        sourceNodeId: created.id,
        sourcePortId: "value",
        targetNodeId: "output",
        targetPortId: "in",
      }),
    );
    // Beside the input it feeds: left of the Output node.
    const output = after.nodes.find((node) => node.id === "output")!;
    expect(created.x).toBeLessThan(output.x);

    await page.getByRole("button", { name: "Undo", exact: true }).first().click();
    await expect(page.getByTestId("node-count")).toHaveText("3");
    const undone = await readDocument(page);
    expect(undone.edges.some((edge) => edge.sourceNodeId === created.id)).toBe(false);
  });

  test("a wire released on the empty canvas opens the port's search there and connects the choice", async ({
    page,
  }, testInfo) => {
    await gotoFixture(page, testInfo);
    const before = await readDocument(page);
    const from = await outputDotCenter(page, "transform", "out");
    const point = await emptyCanvasPoint(page, "left");
    const dialog = page.getByRole("dialog", { name: "Add node connected to Transform Out" });
    const preview = page.locator("[data-slot='workflow-builder-connection-preview']");

    // Escape cancels: no node, no connection, no lingering preview.
    await dragWire(page, from, point);
    await expect(dialog).toBeVisible();
    await expect(page.getByRole("combobox", { name: /Add node connected to/ })).toBeFocused();
    await expect(preview).toHaveCount(0);
    const dialogBox = (await dialog.boundingBox())!;
    expect(Math.abs(dialogBox.x - point.x)).toBeLessThanOrEqual(2);
    // Only templates with an input; String has none.
    await expect(dialog.getByRole("option", { name: /^String/ })).toHaveCount(0);
    await expect(dialog.getByRole("option", { name: /Webhook/ })).toBeVisible();
    await captureReview(page, "wire-drop-search.png");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expect(await readDocument(page)).toMatchObject({ nodes: before.nodes, edges: before.edges });

    // A press outside cancels too.
    await dragWire(page, from, point);
    await expect(dialog).toBeVisible();
    const outside = await emptyCanvasPoint(page);
    await page.mouse.click(outside.x, outside.y);
    await expect(dialog).toHaveCount(0);
    expect(await readDocument(page)).toMatchObject({ nodes: before.nodes, edges: before.edges });

    // Choosing creates the node where the wire ended and connects it, as one undoable edit.
    await dragWire(page, from, point);
    await page.keyboard.type("web");
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId("node-count")).toHaveText("4");
    const after = await readDocument(page);
    const created = after.nodes.find((node) => node.label === "Webhook")!;
    expect(after.edges).toContainEqual(
      expect.objectContaining({
        sourceNodeId: "transform",
        sourcePortId: "out",
        targetNodeId: created.id,
        targetPortId: "in",
      }),
    );
    const createdBox = (await page
      .locator(`[data-slot='workflow-builder-node'][data-node-id='${created.id}']`)
      .first()
      .boundingBox())!;
    expect(Math.abs(createdBox.x - point.x)).toBeLessThanOrEqual(2);
    expect(createdBox.y).toBeLessThan(point.y);
    expect(createdBox.y + createdBox.height).toBeGreaterThan(point.y);

    await page.getByRole("button", { name: "Undo", exact: true }).first().click();
    await expect(page.getByTestId("node-count")).toHaveText("3");
    expect((await readDocument(page)).edges).toEqual(before.edges);
  });
});

test("a wire released on the Pages canvas by touch opens the port's search and connects the choice", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chrome", "Mobile Pages touch wire drag");

  await page.addInitScript(() => window.localStorage.clear());
  await page.goto(process.env.WORKFLOW_EDITOR_PAGES_URL ?? "http://127.0.0.1:4175/");
  const nodes = page.locator("[data-slot='workflow-builder-node']");
  const edges = page.locator("[data-slot='workflow-builder-edge']");
  await expect(nodes.first()).toBeVisible();
  const nodeCount = await nodes.count();
  const edgeCount = await edges.count();
  const from = await outputDotCenter(page, "sales-source", "rows");
  const point = await emptyCanvasPoint(page, "left");
  const dialog = page.getByRole("dialog", { name: "Add node connected to Sales CSV Rows" });

  await dragWire(page, from, point, "touch");
  await expect(dialog).toBeVisible();
  // The menu fits the phone viewport.
  const viewport = page.viewportSize()!;
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  await captureReview(page, "mobile-wire-drop-search.png");

  // A tap outside cancels without a change.
  await page.touchscreen.tap(box.x + box.width / 2, Math.max(4, box.y - 24));
  await expect(dialog).toHaveCount(0);
  await expect(nodes).toHaveCount(nodeCount);
  await expect(edges).toHaveCount(edgeCount);

  await dragWire(page, from, point, "touch");
  await expect(dialog).toBeVisible();
  await dialog.locator("[role='option']:not([aria-disabled='true'])").first().tap();
  await expect(dialog).toHaveCount(0);
  await expect(nodes).toHaveCount(nodeCount + 1);
  await expect(edges).toHaveCount(edgeCount + 1);
});

test("adds a node by touch from the Pages toolbar and search", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chrome", "Mobile Pages touch entry");

  await page.addInitScript(() => window.localStorage.clear());
  await page.goto(process.env.WORKFLOW_EDITOR_PAGES_URL ?? "http://127.0.0.1:4175/");
  const nodes = page.locator('[data-slot="workflow-builder-node"]');
  await expect(nodes.first()).toBeVisible();
  const initial = await nodes.count();

  const dock = page.locator("[data-mobile-workbench-dock]");
  await dock.getByRole("button", { name: "Actions", exact: true }).tap();
  await page.getByRole("button", { name: "Add node", exact: true }).tap();
  const dialog = page.getByRole("dialog", { name: "Add node" });
  await expect(dialog).toBeVisible();
  // The menu fits the phone viewport.
  const viewport = page.viewportSize()!;
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);

  await page.getByRole("combobox", { name: "Add node" }).fill("webhook");
  await captureReview(page, "mobile-search.png");
  await dialog.getByRole("option").first().tap();
  await expect(dialog).toHaveCount(0);
  await expect(nodes).toHaveCount(initial + 1);
});
