// Acceptance for #300 in the Workflow Editor (host-owned history): one completed node drag is one
// undo step, by mouse and by touch, for a single node, a group, and a drop onto a connection
// (move and split together). A drag that never moved records nothing.
// Fixture: `?fixture=conversion` in the Playwright app (Label -> Display, Tidy, Count, Report).
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

type Point = { x: number; y: number };
type Snapshot = {
  nodes: Array<{ id: string; x: number; y: number }>;
  edges: Array<{
    sourceNodeId: string;
    sourcePortId: string;
    targetNodeId: string;
    targetPortId: string;
  }>;
  groups?: Array<{ nodeIds: string[] }>;
};

async function readDocument(page: Page) {
  return JSON.parse((await page.getByTestId("document-json").textContent()) ?? "null") as Snapshot;
}

async function positions(page: Page, ...ids: string[]) {
  const document = await readDocument(page);
  return ids.map((id) => {
    const node = document.nodes.find((candidate) => candidate.id === id)!;
    return { id, x: node.x, y: node.y };
  });
}

async function describeEdges(page: Page) {
  return (await readDocument(page)).edges
    .map(
      (edge) =>
        `${edge.sourceNodeId}.${edge.sourcePortId}->${edge.targetNodeId}.${edge.targetPortId}`,
    )
    .sort();
}

async function gotoFixture(page: Page, testInfo: TestInfo) {
  const key = `drag-undo-${testInfo.titlePath.join("-").replace(/[^a-z0-9]+/gi, "-")}`;
  await page.goto(`/?fixture=conversion&storageKey=${key}&clearStorageKey=1`);
  await expect(page.getByTestId("node-count")).toHaveText("5");
  await expect(page.getByTestId("edge-count")).toHaveText("1");
  await expect(undoButton(page)).toBeDisabled();
}

const undoButton = (page: Page) =>
  page.getByRole("button", { name: "Undo", exact: true }).filter({ visible: true }).first();

function nodeTitle(page: Page, id: string) {
  return page
    .locator(
      `[data-slot="workflow-builder-node"][data-node-id="${id}"]:visible [data-slot="workflow-node-select"]`,
    )
    .first();
}

async function center(locator: Locator): Promise<Point> {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function portDotCenter(page: Page, nodeId: string, direction: "input" | "output") {
  const dot = page
    .locator(
      `[data-slot="workflow-builder-node"][data-node-id="${nodeId}"] [data-slot="workflow-node-port"][data-port-direction="${direction}"] [data-slot="workflow-node-port-dot"]`,
    )
    .first();
  return center(dot);
}

/** A point on the fixture's straight Label → Display connection. */
async function edgePoint(page: Page, fraction: number): Promise<Point> {
  const from = await portDotCenter(page, "label", "output");
  const to = await portDotCenter(page, "display", "input");
  return { x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction };
}

/** Drags node `id` by its title through `waypoints`, one pointer move per few pixels. */
async function mouseDrag(page: Page, id: string, waypoints: Point[]) {
  const from = await center(nodeTitle(page, id));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (const point of waypoints) {
    // oxlint-disable-next-line no-await-in-loop -- pointer moves are dispatched in order.
    await page.mouse.move(point.x, point.y, { steps: 8 });
  }
  await page.mouse.up();
}

async function undoOnce(page: Page) {
  await undoButton(page).click();
}

test.describe("mouse", () => {
  test.skip(({ isMobile }) => isMobile, "Desktop pointer");

  test("one Undo returns a dragged node to where the drag started", async ({ page }, testInfo) => {
    await gotoFixture(page, testInfo);
    const start = await positions(page, "tidy");
    const from = await center(nodeTitle(page, "tidy"));

    await mouseDrag(page, "tidy", [
      { x: from.x + 80, y: from.y + 60 },
      { x: from.x + 200, y: from.y + 70 },
    ]);
    await expect.poll(() => positions(page, "tidy")).not.toEqual(start);

    await undoOnce(page);
    await expect.poll(() => positions(page, "tidy")).toEqual(start);
    await expect(undoButton(page)).toBeDisabled();
  });

  test("a group drag is one step", async ({ page }, testInfo) => {
    await gotoFixture(page, testInfo);
    await page.getByRole("button", { name: "Hide Node palette", exact: true }).click();
    await nodeTitle(page, "display").click();
    await nodeTitle(page, "report").click({ modifiers: ["Shift"] });
    await page.keyboard.press("ControlOrMeta+g");
    await expect
      .poll(async () => (await readDocument(page)).groups?.[0]?.nodeIds.slice().sort())
      .toEqual(["display", "report"]);
    const start = await positions(page, "display", "report");
    const from = await center(nodeTitle(page, "report"));

    // Report sits at the bottom right of the canvas: drag up and left, inside the viewport.
    await mouseDrag(page, "report", [
      { x: from.x - 30, y: from.y - 20 },
      { x: from.x - 70, y: from.y - 40 },
    ]);
    await expect
      .poll(async () => (await positions(page, "report"))[0]!.x)
      .toBeLessThan(start[1]!.x);
    const moved = await positions(page, "display", "report");
    expect(moved[0]!.x - start[0]!.x).toBe(moved[1]!.x - start[1]!.x);
    expect(moved[0]!.y - start[0]!.y).toBe(moved[1]!.y - start[1]!.y);

    await undoOnce(page);
    await expect.poll(() => positions(page, "display", "report")).toEqual(start);
    // The grouping is the step before, still there to undo.
    expect((await readDocument(page)).groups).toHaveLength(1);
  });

  test("a drop onto a connection is one step: Undo restores the connection and the node's position", async ({
    page,
  }, testInfo) => {
    await gotoFixture(page, testInfo);
    const start = await positions(page, "tidy");
    const from = await center(nodeTitle(page, "tidy"));
    const target = await edgePoint(page, 0.45);

    await mouseDrag(page, "tidy", [{ x: (from.x + target.x) / 2, y: from.y }, target]);
    await expect
      .poll(() => describeEdges(page))
      .toEqual(["label.out->tidy.text", "tidy.text->display.in"]);

    await undoOnce(page);
    expect(await describeEdges(page)).toEqual(["label.out->display.in"]);
    await expect.poll(() => positions(page, "tidy")).toEqual(start);
    await expect(undoButton(page)).toBeDisabled();
  });

  test("a drag released where it started records nothing", async ({ page }, testInfo) => {
    await gotoFixture(page, testInfo);
    const start = await positions(page, "tidy");
    const from = await center(nodeTitle(page, "tidy"));

    await mouseDrag(page, "tidy", [{ x: from.x + 120, y: from.y + 40 }, from]);

    expect(await positions(page, "tidy")).toEqual(start);
    await expect(undoButton(page)).toBeDisabled();
  });

  test("each Shift+Arrow nudge is one step", async ({ page }, testInfo) => {
    await gotoFixture(page, testInfo);
    const start = await positions(page, "report");
    await nodeTitle(page, "report").click();

    await page.keyboard.press("Shift+ArrowDown");
    const afterFirst = await positions(page, "report");
    expect(afterFirst[0]!.y).toBe(start[0]!.y + 10);
    await page.keyboard.press("Shift+ArrowDown");
    await expect.poll(async () => (await positions(page, "report"))[0]!.y).toBe(start[0]!.y + 20);

    await undoOnce(page);
    await expect.poll(() => positions(page, "report")).toEqual(afterFirst);
  });
});

test.describe("touch", () => {
  test.skip(({ isMobile }) => !isMobile, "Touch gestures on a phone");

  async function gotoTouchCanvas(page: Page, testInfo: TestInfo) {
    await gotoFixture(page, testInfo);
    await page.getByRole("button", { name: "Minimize node palette" }).tap();
    await page.locator("[data-slot='workflow-builder-surface']").first().scrollIntoViewIfNeeded();
    await nodeTitle(page, "tidy").scrollIntoViewIfNeeded();
  }

  async function touchDrag(
    page: Page,
    from: Point,
    to: Point,
    end: "touchEnd" | "touchCancel" = "touchEnd",
    beforeEnd?: () => Promise<void>,
  ) {
    const session = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", point?: Point) =>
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
    await beforeEnd?.();
    await page.waitForTimeout(150);
    await touch(end);
    await session.detach();
  }

  test("one Undo returns a node dragged by touch to where it started", async ({
    page,
  }, testInfo) => {
    await gotoTouchCanvas(page, testInfo);
    const start = await positions(page, "tidy");
    const from = await center(nodeTitle(page, "tidy"));

    await touchDrag(page, from, { x: from.x + 60, y: from.y + 90 });
    await expect.poll(() => positions(page, "tidy")).not.toEqual(start);

    await undoOnce(page);
    await expect.poll(() => positions(page, "tidy")).toEqual(start);
    await expect(undoButton(page)).toBeDisabled();
  });

  test("a touch drop onto a connection is one step", async ({ page }, testInfo) => {
    await gotoTouchCanvas(page, testInfo);
    const start = await positions(page, "tidy");
    const from = await center(nodeTitle(page, "tidy"));
    const to = await edgePoint(page, 0.2);

    await touchDrag(page, from, to, "touchEnd", async () => {
      await expect(
        page.locator('[data-slot="workflow-builder-edge-drop-preview"]'),
      ).toHaveAttribute("data-valid", "true");
    });
    await expect
      .poll(() => describeEdges(page))
      .toEqual(["label.out->tidy.text", "tidy.text->display.in"]);

    await undoOnce(page);
    expect(await describeEdges(page)).toEqual(["label.out->display.in"]);
    await expect.poll(() => positions(page, "tidy")).toEqual(start);
    await expect(undoButton(page)).toBeDisabled();
  });

  test("a touch cancelled before the drag moves records nothing", async ({ page }, testInfo) => {
    await gotoTouchCanvas(page, testInfo);
    const start = await positions(page, "tidy");
    const from = await center(nodeTitle(page, "tidy"));

    await touchDrag(page, from, from, "touchCancel");

    expect(await positions(page, "tidy")).toEqual(start);
    await expect(undoButton(page)).toBeDisabled();
  });

  test("a touch cancelled mid-drag keeps the move as one step", async ({ page }, testInfo) => {
    await gotoTouchCanvas(page, testInfo);
    const start = await positions(page, "tidy");
    const from = await center(nodeTitle(page, "tidy"));

    // graph-editor ends a cancelled pointer as an ordinary move; it is still a single step.
    await touchDrag(page, from, { x: from.x + 60, y: from.y + 90 }, "touchCancel");
    await expect.poll(() => positions(page, "tidy")).not.toEqual(start);

    await undoOnce(page);
    await expect.poll(() => positions(page, "tidy")).toEqual(start);
    await expect(undoButton(page)).toBeDisabled();
  });
});
