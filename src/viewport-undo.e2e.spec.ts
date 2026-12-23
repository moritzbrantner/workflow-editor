// Acceptance for #305 in the Pages editor: pan, zoom and Fit view change the stored viewport but
// add no undo step; Undo after an edit and a pan reverts the edit and keeps the view, and the
// viewport is still saved with the document. Fixture: the seeded Sales Data Pipeline.
import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { readWorkbenchUrl } from "../test-environment";

const workbench = readWorkbenchUrl(process.env);
const storageKey = "moritzbrantner.workflow-editor.examples.v1";

type Viewport = { x: number; y: number; zoom: number };
type StoredDocument = {
  nodes: Array<{ id: string; x: number; y: number }>;
  viewport?: Viewport;
};
type StoredLibrary = {
  activeDocumentId?: string;
  documents: Array<{ id: string; document: StoredDocument }>;
};

async function readDocument(page: Page) {
  const library = await page.evaluate(
    (key) => JSON.parse(window.localStorage.getItem(key) ?? "null") as StoredLibrary | null,
    storageKey,
  );
  const entry =
    library?.documents.find((candidate) => candidate.id === library.activeDocumentId) ??
    library?.documents[0];
  return entry?.document ?? { nodes: [] };
}

const storedViewport = async (page: Page) => (await readDocument(page)).viewport ?? null;
const nodeY = async (page: Page, id: string) =>
  (await readDocument(page)).nodes.find((node) => node.id === id)?.y;

/** The stored viewport once two reads in a row agree. */
async function settledViewport(page: Page) {
  let previous = JSON.stringify(await storedViewport(page));
  await expect
    .poll(
      async () => {
        const next = JSON.stringify(await storedViewport(page));
        const settled = next === previous;
        previous = next;
        return settled;
      },
      { intervals: [200] },
    )
    .toBe(true);
  return JSON.parse(previous) as Viewport | null;
}

const surface = (page: Page) =>
  page.locator("[data-slot='workflow-builder-surface']:visible").first();
const node = (page: Page, id: string) =>
  page.locator(`[data-slot="workflow-builder-node"][data-node-id="${id}"]`);
const undoButton = (page: Page) =>
  page.getByRole("button", { name: "Undo", exact: true }).filter({ visible: true }).first();

async function press(page: Page, testInfo: TestInfo, name: string) {
  const button = page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
  if (testInfo.project.use.isMobile) await button.tap();
  else await button.click();
}

/** Pans the view: the wheel on desktop, a one-finger drag on empty canvas on a phone. */
async function pan(page: Page, testInfo: TestInfo) {
  const box = (await surface(page).boundingBox())!;
  const from = await page.evaluate((rect) => {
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
  expect(from, "an empty canvas point").not.toBeNull();
  if (!testInfo.project.use.isMobile) {
    await page.mouse.move(from!.x, from!.y);
    await page.mouse.wheel(0, 80);
    return;
  }
  const session = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x?: number) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: x === undefined ? [] : [{ x, y: from!.y }],
    });
  await touch("touchStart", from!.x);
  for (let step = 1; step <= 6; step += 1) {
    // oxlint-disable-next-line no-await-in-loop -- touch moves are dispatched in order.
    await touch("touchMove", from!.x - step * 10);
  }
  await touch("touchEnd");
  await session.detach();
}

/** Opens the seeded pipeline in a fresh library that survives a reload. */
async function openPipeline(page: Page) {
  await page.addInitScript(() => {
    if (!window.sessionStorage.getItem("viewport-undo-initialized")) {
      window.localStorage.clear();
      window.sessionStorage.setItem("viewport-undo-initialized", "1");
    }
  });
  await page.goto(workbench);
  await expect(node(page, "normalize")).toBeVisible();
  const hidePalette = page.getByRole("button", { name: "Minimize node palette", exact: true });
  if (await hidePalette.isVisible()) await hidePalette.click();
  await expect(undoButton(page)).toBeDisabled();
}

test("pan, zoom and Fit view add no undo step and are saved with the document", async ({
  page,
}, testInfo) => {
  await openPipeline(page);
  const initial = await settledViewport(page);

  await pan(page, testInfo);
  await expect.poll(() => storedViewport(page)).not.toEqual(initial);
  await press(page, testInfo, "Zoom out");
  await press(page, testInfo, "Fit view");
  await press(page, testInfo, "Zoom in");
  const viewed = await settledViewport(page);
  expect(viewed).not.toEqual(initial);
  await expect(undoButton(page)).toBeDisabled();

  await page.reload();
  await expect(node(page, "normalize")).toBeVisible();
  expect(await settledViewport(page)).toEqual(viewed);
  await expect(undoButton(page)).toBeDisabled();
});

test("Undo after an edit and a pan reverts the edit and keeps the view", async ({
  page,
}, testInfo) => {
  await openPipeline(page);
  const startY = await nodeY(page, "validate");
  const title = node(page, "validate").locator('[data-slot="workflow-node-select"]').first();
  if (testInfo.project.use.isMobile) await title.tap();
  else await title.click();
  await expect(node(page, "validate")).toHaveAttribute("data-selected", "true");
  await page.keyboard.press("Shift+ArrowDown");
  await expect.poll(() => nodeY(page, "validate")).toBe(startY! + 10);
  const edited = await settledViewport(page);

  await pan(page, testInfo);
  await expect.poll(() => storedViewport(page)).not.toEqual(edited);
  const panned = await settledViewport(page);

  await press(page, testInfo, "Undo");
  await expect.poll(() => nodeY(page, "validate")).toBe(startY);
  expect(await settledViewport(page)).toEqual(panned);
  await expect(undoButton(page)).toBeDisabled();
});
