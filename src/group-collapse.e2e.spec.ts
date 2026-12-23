// Acceptance for #298 in the Pages editor: groups, find, node menus and semantic zoom come from
// graph-editor's GraphCanvas (graph-editor #162, #161, #160, #214). Collapse and expand use the
// frame and card toggle, the card drags its members as one undo step, crossing connections end on
// the card's boundary rows, and rename and the group menu use GraphCanvas's group seam (#306).
// Every journey runs by mouse on desktop and by touch on a phone. Fixture: the seeded Sales Data
// Pipeline, with Sales CSV and Normalize amounts grouped (three connections cross the boundary).
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { readWorkbenchUrl } from "../test-environment";

const workbench = readWorkbenchUrl(process.env);
const storageKey = "moritzbrantner.workflow-editor.examples.v1";
const members = ["sales-source", "normalize"];

type Point = { x: number; y: number };
type StoredDocument = {
  nodes: Array<{ id: string; label: string; x: number; y: number }>;
  groups?: Array<{ id: string; label: string; nodeIds: string[]; minimized?: boolean }>;
  viewport?: { x: number; y: number; zoom: number };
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

async function positions(page: Page, ids: readonly string[]) {
  const document = await readDocument(page);
  return ids.map((id) => {
    const node = document.nodes.find((candidate) => candidate.id === id)!;
    return { x: node.x, y: node.y };
  });
}

const group = async (page: Page) => (await readDocument(page)).groups?.[0];
const node = (page: Page, id: string) =>
  page.locator(`[data-slot="workflow-builder-node"][data-node-id="${id}"]`);
const frame = (page: Page) => page.locator('[data-slot="workflow-builder-group"]');
const surface = (page: Page) => page.locator("[data-slot='workflow-builder-surface']").first();
const undoButton = (page: Page) =>
  page.getByRole("button", { name: "Undo", exact: true }).filter({ visible: true }).first();

/** Click on desktop, tap on a phone. */
async function press(locator: Locator, testInfo: TestInfo) {
  if (testInfo.project.use.isMobile) await locator.tap();
  else await locator.click();
}

async function center(locator: Locator): Promise<Point> {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Selects a node, adding it to the selection as a Shift-press on its title would. */
async function selectNode(page: Page, id: string, shiftKey: boolean) {
  await node(page, id)
    .locator('[data-slot="workflow-node-select"]')
    .evaluate((element, shift) => {
      const init = {
        bubbles: true,
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
        shiftKey: shift,
      };
      element.dispatchEvent(new PointerEvent("pointerdown", { ...init, buttons: 1 }));
      element.dispatchEvent(new PointerEvent("pointerup", { ...init, buttons: 0 }));
      element.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1, shiftKey: shift }));
    }, shiftKey);
}

/** Opens the seeded pipeline with Sales CSV and Normalize amounts grouped. */
async function openGroupedPipeline(page: Page) {
  await page.addInitScript(() => {
    if (!window.sessionStorage.getItem("group-collapse-initialized")) {
      window.localStorage.clear();
      window.sessionStorage.setItem("group-collapse-initialized", "1");
    }
  });
  await page.goto(workbench);
  await expect(node(page, "normalize")).toBeVisible();
  await selectNode(page, "sales-source", false);
  await selectNode(page, "normalize", true);
  await page.keyboard.press("ControlOrMeta+g");
  await expect
    .poll(async () => (await group(page))?.nodeIds.slice().sort())
    .toEqual([...members].sort());
  await expect(frame(page)).toHaveCount(1);
}

/** Screen point where an edge's path starts (`0`) or ends (`1`). */
async function edgeEnd(page: Page, edgeId: string, at: 0 | 1) {
  return page
    .locator(`[data-slot='workflow-builder-edge-hit'][data-edge-id='${edgeId}']`)
    .evaluate((path, fraction) => {
      const geometry = path as SVGPathElement;
      const point = geometry.getPointAtLength(geometry.getTotalLength() * fraction);
      const matrix = geometry.getScreenCTM()!;
      return { x: point.x * matrix.a + matrix.e, y: point.y * matrix.d + matrix.f };
    }, at);
}

async function drag(page: Page, testInfo: TestInfo, from: Point, to: Point) {
  if (!testInfo.project.use.isMobile) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 10 });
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
  for (let step = 1; step <= 10; step += 1) {
    // oxlint-disable-next-line no-await-in-loop -- touch moves are dispatched in order.
    await touch("touchMove", {
      x: from.x + ((to.x - from.x) * step) / 10,
      y: from.y + ((to.y - from.y) * step) / 10,
    });
  }
  await page.waitForTimeout(150);
  await touch("touchEnd");
  await session.detach();
}

test("collapses, drags, renames, expands and ungroups a group on GraphCanvas", async ({
  page,
}, testInfo) => {
  await openGroupedPipeline(page);
  // One frame, GraphCanvas's: the workflow draws no frame, header drag or member hiding of its own.
  await expect(page.locator("[data-slot='workflow-group']")).toHaveCount(0);

  await press(page.getByRole("button", { name: "Collapse Group 1", exact: true }), testInfo);
  await expect(frame(page)).toHaveAttribute("data-collapsed", "true");
  await expect.poll(async () => (await group(page))?.minimized).toBe(true);
  await expect(node(page, "sales-source")).toHaveCount(0);
  await expect(node(page, "normalize")).toHaveCount(0);
  // A crossing connection keeps its identity and ends on the card's Normalize amounts · Records row.
  const row = page.locator(
    "[data-slot='workflow-builder-group-summary'] [data-slot='workflow-builder-group-port'][data-node-id='normalize'][data-port-direction='output'] [data-slot='workflow-builder-group-port-anchor']",
  );
  await row.scrollIntoViewIfNeeded();
  const anchor = await center(row);
  const start = await edgeEnd(page, "normalize:records->validate:records", 0);
  expect(Math.abs(start.x - anchor.x)).toBeLessThan(3);
  expect(Math.abs(start.y - anchor.y)).toBeLessThan(3);
  await page.screenshot({ path: testInfo.outputPath(`collapsed-${testInfo.project.name}.png`) });

  // Dragging the card moves every member by one offset, as one undo step.
  const before = await positions(page, members);
  const header = frame(page).locator("[data-slot='workflow-builder-group-header']");
  await header.scrollIntoViewIfNeeded();
  const from = await center(header);
  await drag(page, testInfo, from, { x: from.x + 30, y: from.y + 60 });
  await expect.poll(async () => (await positions(page, members))[0]).not.toEqual(before[0]);
  const moved = await positions(page, members);
  expect(moved[0]!.x - before[0]!.x).toBe(moved[1]!.x - before[1]!.x);
  expect(moved[0]!.y - before[0]!.y).toBe(moved[1]!.y - before[1]!.y);
  await press(undoButton(page), testInfo);
  await expect.poll(() => positions(page, members)).toEqual(before);
  await expect.poll(async () => (await group(page))?.minimized).toBe(true);

  // Rename from the group menu on the card (GraphCanvas group seam, graph-editor #221).
  await press(page.getByRole("button", { name: "Open Group 1 group menu", exact: true }), testInfo);
  await press(page.getByRole("menuitem", { name: "Rename", exact: true }), testInfo);
  const name = page.getByRole("textbox", { name: "Group 1 group name", exact: true });
  await expect(name).toBeFocused();
  await name.fill("Ingest");
  await name.press("Enter");
  await expect.poll(async () => (await group(page))?.label).toBe("Ingest");
  await expect(frame(page)).toHaveAccessibleName("Ingest");

  // Expanding removes the flag and draws the members again.
  await press(page.getByRole("button", { name: "Expand Ingest", exact: true }), testInfo);
  await expect(node(page, "normalize")).toBeVisible();
  await expect.poll(async () => (await group(page))?.minimized).toBeUndefined();
  await page.screenshot({ path: testInfo.outputPath(`expanded-${testInfo.project.name}.png`) });

  await press(page.getByRole("button", { name: "Open Ingest group menu", exact: true }), testInfo);
  await press(page.getByRole("menuitem", { name: "Ungroup", exact: true }), testInfo);
  await expect.poll(async () => (await readDocument(page)).groups ?? []).toEqual([]);
  await expect(frame(page)).toHaveCount(0);
});

test("node menu items respond to a click and a tap", async ({ page }, testInfo) => {
  await openGroupedPipeline(page);
  // graph-editor #214: a press inside the portaled node menu is not a canvas press.
  await press(page.getByRole("button", { name: "Open Sales CSV menu", exact: true }), testInfo);
  await press(page.getByRole("menuitem", { name: "Rename", exact: true }), testInfo);
  const field = page.getByLabel("Sales CSV node name");
  await expect(field).toBeFocused();
  await field.fill("Sales export");
  await field.press("Enter");
  await expect
    .poll(async () => (await readDocument(page)).nodes.find((item) => item.id === "sales-source"))
    .toMatchObject({ label: "Sales export" });

  await press(page.getByRole("button", { name: "Open Sales export menu", exact: true }), testInfo);
  await press(page.getByRole("menuitem", { name: "Delete", exact: true }), testInfo);
  await expect(node(page, "sales-source")).toHaveCount(0);
});

test("find reveals a node inside a collapsed group and selects it", async ({ page }, testInfo) => {
  await openGroupedPipeline(page);
  await press(page.getByRole("button", { name: "Collapse Group 1", exact: true }), testInfo);
  await expect(node(page, "normalize")).toHaveCount(0);

  if (testInfo.project.use.isMobile) {
    await surface(page).focus();
    await page.keyboard.press("ControlOrMeta+f");
  } else {
    await page.getByRole("button", { name: "Find node", exact: true }).click();
  }
  const finder = page.getByRole("combobox", { name: "Find node", exact: true });
  await expect(finder).toBeFocused();
  await finder.fill("Normalize");
  await expect(
    page.getByRole("listbox", { name: "Matching nodes" }).getByRole("option").first(),
  ).toContainText("Normalize amounts");
  await finder.press("Enter");

  // One step expands the group; the found node is selected and brought into view.
  await expect.poll(async () => (await group(page))?.minimized).toBeUndefined();
  await expect(node(page, "normalize")).toHaveAttribute("data-selected", "true");
  await expect(node(page, "normalize")).toBeInViewport();
  // The expansion is the only undo step: the focus's viewport change adds none (#305), and Undo
  // keeps the view it brought.
  let focused = JSON.stringify((await readDocument(page)).viewport);
  await expect
    .poll(
      async () => {
        const next = JSON.stringify((await readDocument(page)).viewport);
        const settled = next === focused;
        focused = next;
        return settled;
      },
      { intervals: [200] },
    )
    .toBe(true);
  await press(undoButton(page), testInfo);
  await expect.poll(async () => (await group(page))?.minimized).toBe(true);
  expect(JSON.stringify((await readDocument(page)).viewport)).toBe(focused);
});

test("zoom levels keep typed ports until the overview", async ({ page }, testInfo) => {
  await openGroupedPipeline(page);
  const level = page.locator("[data-slot='workflow-builder-detail-level']");
  const ports = page.locator(
    "[data-slot='workflow-builder-node'] [data-slot='workflow-node-port']",
  );
  const zoomUntil = async (direction: "in" | "out", detail: string) => {
    for (let step = 0; step < 15; step += 1) {
      // oxlint-disable-next-line no-await-in-loop -- one zoom step at a time.
      if ((await surface(page).getAttribute("data-detail-level")) === detail) return;
      // oxlint-disable-next-line no-await-in-loop -- one zoom step at a time.
      await press(
        page.getByRole("button", {
          name: direction === "in" ? "Zoom in" : "Zoom out",
          exact: true,
        }),
        testInfo,
      );
    }
    await expect(surface(page)).toHaveAttribute("data-detail-level", detail);
  };

  // The reference workflow opens at 70%: full detail, with inline fields (workflow semantic zoom).
  await expect(surface(page)).toHaveAttribute("data-detail-level", "full");
  await expect(level).toHaveText("Full detail");

  // Labels: headers and typed ports stay, with their type text.
  await zoomUntil("out", "labels");
  await expect(ports.first()).toBeVisible();
  await expect(node(page, "normalize").getByText("SalesCsvRow[]").first()).toBeVisible();

  // Overview: node identity only; the ports come back when zooming in again.
  await zoomUntil("out", "overview");
  await expect(ports).toHaveCount(0);
  await expect(
    node(page, "normalize").getByRole("button", { name: "Normalize amounts" }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath(`overview-${testInfo.project.name}.png`) });

  await zoomUntil("in", "full");
  await expect(ports.first()).toBeVisible();
});
