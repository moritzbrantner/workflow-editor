// oxlint-disable no-await-in-loop -- pointer, wheel and touch input is dispatched in order.
import { expect, test, type Page, type TestInfo } from "@playwright/test";

// Workflow canvas gestures (#254). GraphCanvas owns every generic gesture; the workbench only
// passes `workflowEditorCanvasSurfaceGestures`. These are the workflow defaults users rely on:
// wheel pan along x (y with Shift), Ctrl+wheel zoom around the pointer, plain-drag pan that keeps
// following the pointer outside the canvas, Shift/Ctrl/Cmd marquee, empty-click clearing and
// one-finger touch pan.

type Point = { x: number; y: number };
type Viewport = { x: number; y: number; zoom: number };

const isMobileProject = (testInfo: TestInfo) => testInfo.project.name === "mobile-chrome";
const surface = (page: Page) =>
  page.locator("[data-slot='workflow-builder-surface']:visible").first();

async function gotoCanvas(page: Page, testInfo: TestInfo, params: Record<string, string> = {}) {
  const searchParams = new URLSearchParams(params);
  const slug = testInfo.titlePath
    .join("-")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
  searchParams.set(
    "storageKey",
    `workflow-editor-gestures-${testInfo.project.name}-${testInfo.workerIndex}-${testInfo.retry}-${slug}`,
  );
  searchParams.set("clearStorageKey", "1");
  await page.goto(`/?${searchParams}`);
  await expect(surface(page)).toBeVisible();
  // Narrow workbenches float the palette over the canvas.
  const hidePalette = page.getByRole("button", { name: "Minimize node palette", exact: true });
  if (await hidePalette.isVisible()) await hidePalette.click();
  await surface(page).scrollIntoViewIfNeeded();
}

/** The viewport the canvas shows. */
async function readViewport(page: Page): Promise<Viewport> {
  return page
    .locator("[data-slot='workflow-builder-viewport']:visible")
    .first()
    .evaluate((element) => {
      const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
      return { x: matrix.e, y: matrix.f, zoom: matrix.a };
    });
}

/** The viewport the document stores. */
async function readDocumentViewport(page: Page): Promise<Viewport> {
  const document = JSON.parse((await page.getByTestId("document-json").textContent()) ?? "{}") as {
    viewport?: Viewport;
  };
  return document.viewport ?? { x: 0, y: 0, zoom: 1 };
}

async function readSelectedNodeIds(page: Page): Promise<string[]> {
  return page
    .locator("[data-slot='workflow-builder-node'][data-selected='true']:visible")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-node-id") ?? "").sort());
}

/** An empty canvas point (surface or viewport, no node, edge or chrome), searched lower left first. */
async function emptyPoint(page: Page): Promise<Point> {
  const box = (await surface(page).boundingBox())!;
  const point = await page.evaluate((rect) => {
    for (let y = rect.y + rect.height - 40; y > rect.y + 40; y -= 20) {
      for (let x = rect.x + 40; x < rect.x + rect.width - 40; x += 20) {
        const slot = document.elementFromPoint(x, y)?.getAttribute("data-slot");
        if (slot === "workflow-builder-surface" || slot === "workflow-builder-viewport") {
          return { x, y };
        }
      }
    }
    return null;
  }, box);
  expect(point).not.toBeNull();
  return point!;
}

async function surfacePoint(page: Page, client: Point): Promise<Point> {
  const box = (await surface(page).boundingBox())!;
  return { x: client.x - box.x, y: client.y - box.y };
}

async function withKeys(page: Page, keys: string[], action: () => Promise<void>) {
  for (const key of keys) await page.keyboard.down(key);
  await action();
  for (const key of [...keys].reverse()) await page.keyboard.up(key);
}

async function wheelAt(page: Page, at: Point, deltaX: number, deltaY: number) {
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(deltaX, deltaY);
}

/** The graph point under `anchor` before the zoom stays under it after (rounded to a pixel). */
function expectAnchored(before: Viewport, after: Viewport, anchor: Point) {
  const graph = { x: (anchor.x - before.x) / before.zoom, y: (anchor.y - before.y) / before.zoom };
  expect(Math.abs(after.x + graph.x * after.zoom - anchor.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(after.y + graph.y * after.zoom - anchor.y)).toBeLessThanOrEqual(1);
}

async function selectNode(page: Page, id: string) {
  await page
    .locator(
      `[data-slot="workflow-builder-node"][data-node-id="${id}"]:visible [data-slot="workflow-node-select"]`,
    )
    .first()
    .click();
  await expect.poll(() => readSelectedNodeIds(page)).toEqual([id]);
}

test.describe("desktop canvas gestures", () => {
  test.skip(({ isMobile }) => isMobile, "Wheel and modifier drags are desktop input");

  test("wheel pans along x, Shift+wheel along y, Ctrl+wheel zooms around the pointer", async ({
    page,
  }, testInfo) => {
    await gotoCanvas(page, testInfo);
    const at = await emptyPoint(page);

    // Every modifier combination without Ctrl pans; Shift picks the vertical axis.
    const pans: Array<{ keys: string[]; axis: "x" | "y" }> = [
      { keys: [], axis: "x" },
      { keys: ["Meta"], axis: "x" },
      { keys: ["Alt"], axis: "x" },
      { keys: ["Shift"], axis: "y" },
      { keys: ["Meta", "Shift"], axis: "y" },
    ];
    for (const { keys, axis } of pans) {
      const before = await readViewport(page);
      await withKeys(page, keys, () => wheelAt(page, at, 0, 100));
      const expected =
        axis === "x" ? { ...before, x: before.x - 100 } : { ...before, y: before.y - 100 };
      await expect
        .poll(() => readViewport(page), `${keys.join("+") || "plain"} wheel`)
        .toEqual(expected);
    }

    // A horizontal device delta pans along x without a modifier.
    const beforeHorizontal = await readViewport(page);
    await wheelAt(page, at, 60, 0);
    await expect
      .poll(() => readViewport(page))
      .toEqual({ ...beforeHorizontal, x: beforeHorizontal.x - 60 });

    for (const keys of [["Control"], ["Control", "Shift"]]) {
      const before = await readViewport(page);
      await withKeys(page, keys, () => wheelAt(page, at, 0, -100));
      await expect.poll(async () => (await readViewport(page)).zoom).not.toBe(before.zoom);
      const after = await readViewport(page);
      // Continuous: exp(0.002 * 100) per 100px of wheel.
      expect(after.zoom / before.zoom).toBeCloseTo(Math.exp(0.2), 2);
      expectAnchored(before, after, await surfacePoint(page, at));
    }
    const shown = await readViewport(page);
    await expect
      .poll(async () => (await readDocumentViewport(page)).zoom)
      .toBeCloseTo(shown.zoom, 4);
    expect(await readDocumentViewport(page)).toEqual({ ...shown, zoom: expect.any(Number) });
  });

  test("a plain drag pans and keeps following the pointer outside the canvas", async ({
    page,
  }, testInfo) => {
    await gotoCanvas(page, testInfo);
    await selectNode(page, "input");
    const from = await emptyPoint(page);
    const box = (await surface(page).boundingBox())!;
    const before = await readViewport(page);

    // Leave the surface on the left, keep moving outside it, and release there.
    const outside = { x: box.x - 40, y: from.y - 30 };
    const end = { x: box.x - 120, y: from.y - 50 };
    expect(end.x).toBeGreaterThan(0);
    const panTo = (point: Point) => ({
      x: before.x + Math.round(point.x - from.x),
      y: before.y + Math.round(point.y - from.y),
      zoom: before.zoom,
    });
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(outside.x, outside.y, { steps: 10 });
    await expect.poll(() => readViewport(page)).toEqual(panTo(outside));
    await page.mouse.move(end.x, end.y, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => readViewport(page)).toEqual(panTo(end));
    // The pan is stored in the document and is no click: the selection stays. The document
    // follows the rendered viewport asynchronously, so wait for it rather than read it once (#297).
    await expect.poll(() => readDocumentViewport(page)).toEqual(panTo(end));
    expect(await readSelectedNodeIds(page)).toEqual(["input"]);

    // After the release, moving the mouse back no longer pans.
    const settled = await readViewport(page);
    await page.mouse.move(from.x, from.y, { steps: 4 });
    expect(await readViewport(page)).toEqual(settled);
  });

  test("Shift, Ctrl and Cmd drags draw a marquee; an empty click clears, a modifier click keeps", async ({
    page,
  }, testInfo) => {
    await gotoCanvas(page, testInfo);
    const box = (await surface(page).boundingBox())!;
    const from = await emptyPoint(page);
    const viewport = await readViewport(page);

    for (const key of ["Shift", "Control", "Meta"]) {
      await withKeys(page, [key], async () => {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width - 8, box.y + 8, { steps: 8 });
        await expect(page.locator('[data-slot="workflow-builder-marquee"]:visible')).toHaveCount(1);
        await page.mouse.up();
      });
      await expect
        .poll(async () => (await readSelectedNodeIds(page)).length, `${key} marquee`)
        .toBeGreaterThan(1);
      expect(await readViewport(page)).toEqual(viewport);

      // A modifier click on the empty canvas keeps the selection.
      const selected = await readSelectedNodeIds(page);
      await withKeys(page, [key], () => page.mouse.click(from.x, from.y));
      expect(await readSelectedNodeIds(page)).toEqual(selected);

      // A plain click on the empty canvas clears it for the next modifier.
      await page.mouse.click(from.x, from.y);
      await expect.poll(() => readSelectedNodeIds(page)).toEqual([]);
    }
  });

  test("Shift-click on a node title adds it; Ctrl- and Cmd-click toggle it exactly once", async ({
    page,
  }, testInfo) => {
    await gotoCanvas(page, testInfo);
    await selectNode(page, "input");
    const title = (id: string) =>
      page
        .locator(
          `[data-slot="workflow-builder-node"][data-node-id="${id}"]:visible [data-slot="workflow-node-select"]`,
        )
        .first();

    for (let click = 0; click < 2; click += 1) {
      await title("transform").click({ modifiers: ["Shift"] });
      await expect.poll(() => readSelectedNodeIds(page)).toEqual(["input", "transform"]);
    }
    await title("transform").click({ modifiers: ["Control"] });
    await expect.poll(() => readSelectedNodeIds(page)).toEqual(["input"]);

    for (const modifier of ["Control", "Meta"] as const) {
      await title("transform").click({ modifiers: [modifier] });
      await expect.poll(() => readSelectedNodeIds(page)).toEqual(["input", "transform"]);
      await title("transform").click({ modifiers: [modifier] });
      await expect.poll(() => readSelectedNodeIds(page)).toEqual(["input"]);
    }
  });

  test("camera input on a read-only canvas never edits the document", async ({
    page,
  }, testInfo) => {
    await gotoCanvas(page, testInfo, { readonly: "1" });
    const from = await emptyPoint(page);
    const stored = await readDocumentViewport(page);
    const before = await readViewport(page);

    // Read-only GraphCanvas starts no drag gesture; a drag neither pans nor selects.
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 60, from.y - 30, { steps: 6 });
    await page.mouse.up();
    expect(await readViewport(page)).toEqual(before);
    expect(await readSelectedNodeIds(page)).toEqual([]);

    // The wheel still moves the view, but the stored viewport is the document's and stays.
    await wheelAt(page, from, 0, 50);
    await expect.poll(() => readViewport(page)).toEqual({ ...before, x: before.x - 50 });
    await withKeys(page, ["Control"], () => wheelAt(page, from, 0, -50));
    await expect.poll(async () => (await readViewport(page)).zoom).toBeGreaterThan(before.zoom);
    expect(await readDocumentViewport(page)).toEqual(stored);
  });
});

test("one finger pans the canvas", async ({ page, context }, testInfo) => {
  test.skip(!isMobileProject(testInfo), "Touch input runs on the mobile project");
  await gotoCanvas(page, testInfo);
  const from = await emptyPoint(page);
  const before = await readViewport(page);
  const session = await context.newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", points: Point[] = []) =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints: points });

  await touch("touchStart", [from]);
  for (let step = 1; step <= 8; step += 1) {
    await touch("touchMove", [{ x: from.x - step * 6, y: from.y - step * 4 }]);
  }
  await touch("touchEnd");

  await expect
    .poll(() => readViewport(page))
    .toEqual({ ...before, x: before.x - 48, y: before.y - 32 });
  await expect.poll(() => readDocumentViewport(page)).toEqual(await readViewport(page));
});
