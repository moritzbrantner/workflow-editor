// #256: insert a catalog node into an existing connection, and offer explicit registered
// conversions when a connection is refused for its types. Both use one bridge model whose legs are
// checked by the canvas's own connection validator; every insertion is one undoable edit.
// Fixture: `?fixture=conversion` in the Playwright app (Label -> Display, Tidy, Count, Report).
import { mkdirSync } from "node:fs";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

type Snapshot = {
  nodes: Array<{ id: string; label: string; x: number; y: number }>;
  edges: Array<{
    id: string;
    sourceNodeId: string;
    sourcePortId: string;
    targetNodeId: string;
    targetPortId: string;
  }>;
  viewport?: { x: number; y: number; zoom: number };
};

const reviewDir = path.join(process.cwd(), "docs/review/256-connection-bridges");

/** Review captures are written only on request, so ordinary runs leave the tree clean. */
async function captureReview(page: Page, testInfo: TestInfo, name: string) {
  if (process.env.WORKFLOW_EDITOR_REVIEW_CAPTURES !== "1") {
    return;
  }
  mkdirSync(reviewDir, { recursive: true });
  // The fixture page stacks its document chrome above the workbench; capture the whole workbench
  // (canvas, overlays and inspector) down to the end of the canvas, scrolled or not.
  const bottom = await page
    .locator("[data-slot='workflow-builder-surface']")
    .first()
    .evaluate((surface) => surface.getBoundingClientRect().bottom + window.scrollY + 8);
  const width = page.viewportSize()!.width;
  await page.screenshot({
    path: path.join(reviewDir, `${testInfo.project.name}-${name}`),
    fullPage: true,
    clip: { x: 0, y: 0, width, height: Math.ceil(bottom) },
  });
}

async function readDocument(page: Page) {
  return JSON.parse((await page.getByTestId("document-json").textContent()) ?? "null") as Snapshot;
}

function describeEdges(snapshot: Snapshot) {
  return snapshot.edges
    .map(
      (edge) =>
        `${edge.sourceNodeId}.${edge.sourcePortId}->${edge.targetNodeId}.${edge.targetPortId}`,
    )
    .sort();
}

async function gotoFixture(page: Page, testInfo: TestInfo) {
  const key = `bridges-${testInfo.titlePath.join("-").replace(/[^a-z0-9]+/gi, "-")}`;
  await page.goto(`/?fixture=conversion&storageKey=${key}&clearStorageKey=1`);
  await expect(page.getByTestId("node-count")).toHaveText("5");
  await expect(page.getByTestId("edge-count")).toHaveText("1");
}

async function selectEdge(page: Page, id: string) {
  const edge = page
    .locator(`[data-slot="workflow-builder-edge-hit"][aria-label="Connection ${id}"]`)
    .first();
  await edge.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("selected-edge-id")).toHaveText(JSON.stringify(id));
}

async function portDotCenter(
  page: Page,
  nodeId: string,
  direction: "input" | "output",
  portId: string,
) {
  const dot = page
    .locator(
      `[data-slot="workflow-builder-node"][data-node-id="${nodeId}"] [data-slot="workflow-node-port"][data-port-direction="${direction}"][data-port-id="${portId}"] [data-slot="workflow-node-port-dot"]`,
    )
    .first();
  // Wait until a pan or zoom has settled: two reads one frame apart agree.
  let previous = "";
  await expect
    .poll(async () => {
      const current = JSON.stringify(await dot.boundingBox());
      const settled = current === previous;
      previous = current;
      return settled;
    })
    .toBe(true);
  const box = await dot.boundingBox();
  expect(box).not.toBeNull();
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

/** Drags a wire from an output socket and releases it on an input socket. */
async function dragConnection(
  page: Page,
  source: [nodeId: string, portId: string],
  target: [nodeId: string, portId: string],
) {
  const from = await portDotCenter(page, source[0], "output", source[1]);
  const to = await portDotCenter(page, target[0], "input", target[1]);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 6 });
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
}

/** Ctrl+wheel zoom around a point near the top-left nodes, so the fixture stays on screen. */
async function zoomCanvas(page: Page, deltaY: number) {
  const surface = page.locator("[data-slot='workflow-builder-surface']").first();
  const box = (await surface.boundingBox())!;
  await page.mouse.move(box.x + 24, box.y + 24);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, deltaY);
  await page.keyboard.up("Control");
}

const announcer = (page: Page) => page.locator('[data-slot="workflow-workbench-announcer"]');
const conversionOffer = (page: Page) =>
  page.locator('[data-slot="workflow-connection-conversion-offer"]');

test.describe("inserting a node into a connection", () => {
  test("splits the selected edge through an explicit port choice as one undoable edit", async ({
    page,
    isMobile,
  }, testInfo) => {
    await gotoFixture(page, testInfo);
    if (!isMobile) {
      // Insertion must not depend on the view: zoom out first.
      await zoomCanvas(page, 240);
      await expect
        .poll(async () => (await readDocument(page)).viewport?.zoom ?? 1)
        .toBeLessThan(0.95);
    }
    await selectEdge(page, "label-display");
    const show = page.getByRole("button", { name: "Show Inspector", exact: true });
    if (await show.isVisible()) {
      await show.click();
    }

    const section = page.locator('[data-slot="workflow-connection-insertion"]');
    await expect(section).toBeVisible();
    const choices = section.getByRole("list", { name: "Nodes that fit this connection" });
    // Several candidate ports (Join text) are separate explicit choices; the number converter and
    // the wrong-direction parser do not fit a text connection.
    await expect(choices.getByRole("button")).toHaveText([
      /Trim text/,
      /Join text.*Left/,
      /Join text.*Right/,
    ]);
    await expect(section).not.toContainText("Format number");
    await expect(section).not.toContainText("Parse number");
    await section.scrollIntoViewIfNeeded();
    await captureReview(page, testInfo, "insert-into-edge.png");

    const joinRight = choices.getByRole("button", {
      name: "Insert Join text Right (string) to Text (string)",
    });
    if (isMobile) {
      // The desktop-shaped fixture page scrolls under its own toolbars on a phone; activate the
      // choice from the keyboard, which the list supports on every device.
      await joinRight.focus();
      await page.keyboard.press("Enter");
    } else {
      await joinRight.click();
    }

    await expect(page.getByTestId("node-count")).toHaveText("6");
    const inserted = (await readDocument(page)).nodes.find((node) => node.label === "Join text")!;
    expect(describeEdges(await readDocument(page))).toEqual([
      `${inserted.id}.text->display.in`,
      `label.out->${inserted.id}.right`,
    ]);
    await expect(page.getByTestId("selection-json")).toContainText(`"id":"${inserted.id}"`);
    await expect(announcer(page)).toHaveText(
      "Added node Join text. Added 2 connections. Removed 1 connection.",
    );

    // Placed between the two ends, whatever the zoom.
    const nodes = (await readDocument(page)).nodes;
    const label = nodes.find((node) => node.id === "label")!;
    const display = nodes.find((node) => node.id === "display")!;
    expect(inserted.x).toBeGreaterThan(label.x);
    expect(inserted.x).toBeLessThan(display.x);

    // One history entry: undo restores the original edge and nothing else.
    await page.getByRole("button", { name: "Undo", exact: true }).first().click();
    await expect(page.getByTestId("node-count")).toHaveText("5");
    expect(describeEdges(await readDocument(page))).toEqual(["label.out->display.in"]);
    await page.getByRole("button", { name: "Redo", exact: true }).first().click();
    await expect(page.getByTestId("node-count")).toHaveText("6");
    expect(describeEdges(await readDocument(page))).toHaveLength(2);
  });
});

test.describe("explicit conversions for a refused connection", () => {
  test.skip(({ isMobile }) => isMobile, "Pointer wire drag between sockets");

  test("offers the registered converter and inserts it in one action, undoably", async ({
    page,
  }, testInfo) => {
    await gotoFixture(page, testInfo);
    // A different zoom than the insertion test; the drag and the offer do not depend on it.
    await zoomCanvas(page, 100);
    await expect.poll(async () => (await readDocument(page)).viewport?.zoom ?? 1).toBeLessThan(1);

    await dragConnection(page, ["count", "out"], ["report", "in"]);

    // Refused: nothing is connected or coerced, the offer names the converter explicitly.
    const offer = conversionOffer(page);
    await expect(offer).toBeVisible();
    await expect(page.getByTestId("edge-count")).toHaveText("1");
    await expect(announcer(page)).toContainText("Connection rejected");
    await expect(announcer(page)).toContainText("One registered conversion is available.");
    const choices = offer.getByRole("list", { name: "Registered conversions" }).getByRole("button");
    await expect(choices).toHaveText([/Format number/]);
    await captureReview(page, testInfo, "conversion-offer.png");
    // The offer itself is accessible (scoped to it; the fixture page has unrelated landmarks).
    const axe = await new AxeBuilder({ page })
      .include("[data-slot='workflow-connection-conversion-offer']")
      .analyze();
    expect(axe.violations).toEqual([]);

    await choices.first().click();
    await expect(offer).toHaveCount(0);
    await expect(page.getByTestId("node-count")).toHaveText("6");
    const converter = (await readDocument(page)).nodes.find(
      (node) => node.label === "Format number",
    )!;
    expect(describeEdges(await readDocument(page))).toEqual([
      `count.out->${converter.id}.value`,
      `${converter.id}.text->report.in`,
      "label.out->display.in",
    ]);
    await captureReview(page, testInfo, "conversion-inserted.png");

    await page.getByRole("button", { name: "Undo", exact: true }).first().click();
    await expect(page.getByTestId("node-count")).toHaveText("5");
    expect(describeEdges(await readDocument(page))).toEqual(["label.out->display.in"]);
  });

  test("dismissing the offer leaves the document unchanged", async ({ page }, testInfo) => {
    await gotoFixture(page, testInfo);
    const before = await readDocument(page);

    await dragConnection(page, ["count", "out"], ["report", "in"]);
    await expect(conversionOffer(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(conversionOffer(page)).toHaveCount(0);

    await dragConnection(page, ["count", "out"], ["report", "in"]);
    await conversionOffer(page).getByRole("button", { name: "Dismiss conversion offer" }).click();
    await expect(conversionOffer(page)).toHaveCount(0);
    const after = await readDocument(page);
    expect(after.nodes).toEqual(before.nodes);
    expect(after.edges).toEqual(before.edges);
  });

  test("explains when no registered conversion fits", async ({ page }, testInfo) => {
    await gotoFixture(page, testInfo);

    // Display's only input is already taken, so even the converter cannot be connected there.
    await dragConnection(page, ["count", "out"], ["display", "in"]);
    await expect(announcer(page)).toContainText(
      "No registered conversion can connect number to string here.",
    );
    // The reason is on screen too, without a compiler code, until Escape or the next press.
    const refusal = page.locator('[data-slot="workflow-connection-refusal"]');
    await expect(refusal).toBeVisible();
    await expect(refusal).toContainText(/gives number, but .+ needs string\./);
    await expect(announcer(page)).not.toContainText("TS2322");
    await page.keyboard.press("Escape");
    await expect(refusal).toHaveCount(0);
    await expect(conversionOffer(page)).toHaveCount(0);
    await expect(page.getByTestId("node-count")).toHaveText("5");
    await expect(page.getByTestId("edge-count")).toHaveText("1");
  });
});

type Point = { x: number; y: number };

/**
 * A point on the fixture's Label → Display connection, `fraction` of the way between its sockets,
 * in client pixels. Both nodes sit at y 0, so the wire is a straight horizontal line. (SVG boxes
 * are not used: on the phone fixture Chrome reports them unscrolled inside the scrolled page.)
 */
async function edgePoint(page: Page, fraction = 0.5): Promise<Point> {
  const from = await portDotCenter(page, "label", "output", "out");
  const to = await portDotCenter(page, "display", "input", "in");
  return { x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction };
}

function nodeTitle(page: Page, id: string) {
  return page
    .locator(
      `[data-slot="workflow-builder-node"][data-node-id="${id}"]:visible [data-slot="workflow-node-select"]`,
    )
    .first();
}

async function center(locator: ReturnType<Page["locator"]>): Promise<Point> {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const edgeDropPreview = (page: Page) =>
  page.locator('[data-slot="workflow-builder-edge-drop-preview"]');
const edgeDropHint = (page: Page) => page.locator('[data-slot="workflow-builder-edge-drop-hint"]');
const portChoice = (page: Page) =>
  page.locator('[data-slot="workflow-connection-conversion-offer"][data-anchored="true"]');

/** Drags a node by its title so the pointer ends at `to`, pausing there before the release. */
async function dragNodeTo(page: Page, id: string, to: Point, beforeRelease?: () => Promise<void>) {
  const from = await center(nodeTitle(page, id));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 6 });
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await beforeRelease?.();
  await page.mouse.up();
}

/** Drags a palette template (HTML drag and drop) and drops it at `to`. */
async function dragTemplateTo(page: Page, label: string, to: Point) {
  const template = page
    .locator('[data-slot="workflow-template"]')
    .filter({ hasText: label })
    .first();
  await template.scrollIntoViewIfNeeded();
  const from = await center(template);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 12, from.y + 4, { steps: 2 });
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.mouse.move(to.x + 1, to.y, { steps: 1 });
}

test.describe("dropping a node onto a connection", () => {
  test.skip(({ isMobile }) => isMobile, "Desktop pointer and HTML drag and drop");

  test("previews and inserts a dragged node into the edge under the pointer, undoably", async ({
    page,
  }, testInfo) => {
    await gotoFixture(page, testInfo);
    const target = await edgePoint(page, 0.45);

    await dragNodeTo(page, "tidy", target, async () => {
      // Live preview: the edge is highlighted with ghost legs to the dragged node's ports.
      await expect(edgeDropPreview(page)).toHaveAttribute("data-valid", "true");
      await expect(
        edgeDropPreview(page).locator('[data-slot="workflow-builder-edge-drop-leg"]'),
      ).toHaveCount(2);
      await expect(edgeDropHint(page)).toContainText("Insert Tidy: Text → Text");
      await captureReview(page, testInfo, "drop-node-preview.png");
    });

    await expect(edgeDropPreview(page)).toHaveCount(0);
    expect(describeEdges(await readDocument(page))).toEqual([
      "label.out->tidy.text",
      "tidy.text->display.in",
    ]);
    await expect(page.getByTestId("node-count")).toHaveText("5");
    await expect(page.getByTestId("selection-json")).toContainText('"id":"tidy"');
    // The node stays where it was released (on the former edge), not where it started.
    const tidy = (await readDocument(page)).nodes.find((node) => node.id === "tidy")!;
    expect(tidy.y).toBeLessThan(140);

    // The split is one history entry: one undo restores the edge with the node unconnected.
    await page.getByRole("button", { name: "Undo", exact: true }).first().click();
    expect(describeEdges(await readDocument(page))).toEqual(["label.out->display.in"]);
  });

  test("a refused node previews the reason and moves without touching the edge", async ({
    page,
  }, testInfo) => {
    await gotoFixture(page, testInfo);
    // Report has an input but no output: it cannot sit inside a connection.
    const target = await edgePoint(page, 0.5);
    await dragNodeTo(page, "report", target, async () => {
      await expect(edgeDropPreview(page)).toHaveAttribute("data-valid", "false");
      await expect(edgeDropHint(page)).toContainText("Can't insert Report");
    });
    expect(describeEdges(await readDocument(page))).toEqual(["label.out->display.in"]);
    const report = (await readDocument(page)).nodes.find((node) => node.id === "report")!;
    expect(report.y).toBeLessThan(260);
  });

  test("a palette template dropped on an edge is inserted where it lands", async ({
    page,
  }, testInfo) => {
    await gotoFixture(page, testInfo);
    const target = await edgePoint(page, 0.55);
    await dragTemplateTo(page, "Trim text", target);
    await expect(edgeDropPreview(page)).toHaveAttribute("data-valid", "true");
    await expect(edgeDropHint(page)).toContainText("Insert Trim text: Text → Text");
    await page.mouse.up();

    await expect(page.getByTestId("node-count")).toHaveText("6");
    const inserted = (await readDocument(page)).nodes.find((node) => node.label === "Trim text")!;
    expect(describeEdges(await readDocument(page))).toEqual([
      `label.out->${inserted.id}.text`,
      `${inserted.id}.text->display.in`,
    ]);
    await page.getByRole("button", { name: "Undo", exact: true }).first().click();
    await expect(page.getByTestId("node-count")).toHaveText("5");
    expect(describeEdges(await readDocument(page))).toEqual(["label.out->display.in"]);
  });

  test("several port pairs open an explicit choice at the drop point", async ({
    page,
  }, testInfo) => {
    await gotoFixture(page, testInfo);
    const target = await edgePoint(page, 0.55);
    await dragTemplateTo(page, "Join text", target);
    await expect(edgeDropHint(page)).toContainText("choose from 2 port pairs");
    await page.mouse.up();

    // Nothing is added until the user picks the ports.
    const choice = portChoice(page);
    await expect(choice).toBeVisible();
    await expect(page.getByTestId("node-count")).toHaveText("5");
    const choices = choice.getByRole("list", { name: "Port pairs that fit this connection" });
    await expect(choices.getByRole("button")).toHaveText([/Join text.*Left/, /Join text.*Right/]);
    await expect(choices.getByRole("button").first()).toBeFocused();
    await captureReview(page, testInfo, "drop-port-choice.png");

    // Escape cancels the drop without adding anything.
    await page.keyboard.press("Escape");
    await expect(choice).toHaveCount(0);
    await expect(page.getByTestId("node-count")).toHaveText("5");

    await dragTemplateTo(page, "Join text", target);
    await page.mouse.up();
    await portChoice(page)
      .getByRole("button", { name: "Insert Join text Right (string) to Text (string)" })
      .click();
    await expect(page.getByTestId("node-count")).toHaveText("6");
    const inserted = (await readDocument(page)).nodes.find((node) => node.label === "Join text")!;
    expect(describeEdges(await readDocument(page))).toEqual([
      `${inserted.id}.text->display.in`,
      `label.out->${inserted.id}.right`,
    ]);
  });
});

test.describe("connection and port menus", () => {
  test.skip(({ isMobile }) => isMobile, "Desktop pointer and keyboard entry");

  test("the edge menu opens the node search for that connection", async ({ page }, testInfo) => {
    await gotoFixture(page, testInfo);
    const at = await edgePoint(page, 0.5);
    await page.mouse.click(at.x, at.y, { button: "right" });

    const menu = page.locator('[data-slot="workflow-builder-edge-menu"]');
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitem", { name: "Insert node…" }).click();

    const search = page.locator('[data-slot="workflow-node-search"]');
    await expect(search).toHaveAttribute("data-node-search-mode", "insert");
    await expect(search).toContainText("Inserts into Label.Out → Display.In");
    // One entry per legal port pair; templates refused for their types are disabled.
    await expect(search.locator('[role="option"]:not([aria-disabled="true"])')).toHaveText([
      /Trim text/,
      /Join text.*Left → Text/,
      /Join text.*Right → Text/,
    ]);
    await expect(search.locator('[role="option"][aria-disabled="true"]')).toHaveText([
      /Format number/,
      /Parse number/,
    ]);
    await captureReview(page, testInfo, "edge-menu-search.png");

    // The search takes focus once the edge menu has closed.
    await expect(search.getByRole("combobox")).toBeFocused();
    await page.keyboard.type("right");
    await page.keyboard.press("Enter");
    await expect(search).toHaveCount(0);
    await expect(page.getByTestId("node-count")).toHaveText("6");
    const inserted = (await readDocument(page)).nodes.find((node) => node.label === "Join text")!;
    expect(describeEdges(await readDocument(page))).toEqual([
      `${inserted.id}.text->display.in`,
      `label.out->${inserted.id}.right`,
    ]);
    await page.getByRole("button", { name: "Undo", exact: true }).first().click();
    expect(describeEdges(await readDocument(page))).toEqual(["label.out->display.in"]);

    // Keyboard: Shift+F10 on the focused connection opens the same menu; Delete connection.
    await page
      .locator('[data-slot="workflow-builder-edge-hit"][data-edge-id="label-display"]')
      .focus();
    await page.keyboard.press("Shift+F10");
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitem", { name: "Delete connection" }).click();
    await expect(page.getByTestId("edge-count")).toHaveText("0");
  });

  test("the port menu offers registered conversions for a refused target", async ({
    page,
  }, testInfo) => {
    await gotoFixture(page, testInfo);
    const port = page
      .locator(
        '[data-slot="workflow-builder-node"][data-node-id="count"] [data-slot="workflow-node-port"][data-port-direction="output"][data-port-id="out"]',
      )
      .first();
    await port.click({ button: "right" });

    const menu = page.locator('[data-slot="workflow-port-connection-menu"]');
    await expect(menu).toBeVisible();
    // Report's text input is refused for its type and stays disabled, with the converter offered.
    await expect(menu.getByRole("menuitem", { name: "Report In", exact: true })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    const convert = menu.getByRole("menuitem", {
      name: "Convert with Format number: Report In",
    });
    await expect(convert).toBeVisible();
    // An occupied input is never offered a conversion.
    await expect(
      menu.getByRole("menuitem", { name: "Convert with Format number: Display In" }),
    ).toHaveCount(0);
    await captureReview(page, testInfo, "port-menu-conversion.png");

    await convert.click();
    await expect(menu).toHaveCount(0);
    await expect(page.getByTestId("node-count")).toHaveText("6");
    const converter = (await readDocument(page)).nodes.find(
      (node) => node.label === "Format number",
    )!;
    expect(describeEdges(await readDocument(page))).toEqual([
      `count.out->${converter.id}.value`,
      `${converter.id}.text->report.in`,
      "label.out->display.in",
    ]);
    await page.getByRole("button", { name: "Undo", exact: true }).first().click();
    await expect(page.getByTestId("node-count")).toHaveText("5");
  });
});

test.describe("touch", () => {
  test.skip(({ isMobile }) => !isMobile, "Touch gestures on a phone");

  async function touchSession(page: Page) {
    const session = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", point?: Point) =>
      session.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: point ? [{ x: point.x, y: point.y }] : [],
      });
    return { session, touch };
  }

  /**
   * Taps a visible element at its centre. The phone fixture page is taller than the layout
   * viewport, so locator.tap() hit-checks layout coordinates against a panned visual viewport.
   */
  async function tapCenter(page: Page, locator: ReturnType<Page["locator"]>) {
    await expect(locator).toBeVisible();
    const point = await center(locator);
    await page.touchscreen.tap(point.x, point.y);
  }

  /** The phone fixture stacks its palette over the canvas: minimize it and bring the canvas up. */
  async function gotoTouchCanvas(page: Page, testInfo: TestInfo) {
    await gotoFixture(page, testInfo);
    await page.getByRole("button", { name: "Minimize node palette" }).tap();
    await page.locator("[data-slot='workflow-builder-surface']").first().scrollIntoViewIfNeeded();
  }

  test("a node dragged by touch onto a connection is inserted", async ({ page }, testInfo) => {
    await gotoTouchCanvas(page, testInfo);
    const title = nodeTitle(page, "tidy");
    await title.scrollIntoViewIfNeeded();
    const from = await center(title);
    const to = await edgePoint(page, 0.2);
    const { session, touch } = await touchSession(page);
    await touch("touchStart", from);
    for (let step = 1; step <= 10; step += 1) {
      // oxlint-disable-next-line no-await-in-loop -- touch moves are dispatched in order.
      await touch("touchMove", {
        x: from.x + ((to.x - from.x) * step) / 10,
        y: from.y + ((to.y - from.y) * step) / 10,
      });
    }
    await expect(edgeDropPreview(page)).toHaveAttribute("data-valid", "true");
    await page.waitForTimeout(150);
    await touch("touchEnd");
    await session.detach();

    expect(describeEdges(await readDocument(page))).toEqual([
      "label.out->tidy.text",
      "tidy.text->display.in",
    ]);
    await captureReview(page, testInfo, "touch-drop-node.png");
  });

  test("a long-press on a connection opens its menu and node search", async ({
    page,
  }, testInfo) => {
    await gotoTouchCanvas(page, testInfo);
    const at = await edgePoint(page, 0.1);
    const { session, touch } = await touchSession(page);
    await touch("touchStart", at);
    await page.waitForTimeout(700);
    await touch("touchEnd");
    await session.detach();

    const menu = page.locator('[data-slot="workflow-builder-edge-menu"]');
    await expect(menu).toBeVisible();
    await tapCenter(page, menu.getByRole("menuitem", { name: "Insert node…" }));
    const search = page.locator('[data-slot="workflow-node-search"]');
    await expect(search).toHaveAttribute("data-node-search-mode", "insert");
    await tapCenter(page, search.getByRole("option").filter({ hasText: "Trim text" }));
    await expect(page.getByTestId("node-count")).toHaveText("6");
    const inserted = (await readDocument(page)).nodes.find((node) => node.label === "Trim text")!;
    expect(describeEdges(await readDocument(page))).toEqual([
      `label.out->${inserted.id}.text`,
      `${inserted.id}.text->display.in`,
    ]);
  });
});
