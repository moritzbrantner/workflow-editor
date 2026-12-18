// #256: insert a catalog node into an existing connection, and offer explicit registered
// conversions when a connection is refused for its types. Both use one bridge model whose legs are
// checked by the canvas's own connection validator; every insertion is one undoable edit.
// Fixture: `?fixture=conversion` in the Playwright app (Label -> Display, Count, Report).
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
  await expect(page.getByTestId("node-count")).toHaveText("4");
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

    await expect(page.getByTestId("node-count")).toHaveText("5");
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
    await expect(page.getByTestId("node-count")).toHaveText("4");
    expect(describeEdges(await readDocument(page))).toEqual(["label.out->display.in"]);
    await page.getByRole("button", { name: "Redo", exact: true }).first().click();
    await expect(page.getByTestId("node-count")).toHaveText("5");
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
    await expect(page.getByTestId("node-count")).toHaveText("5");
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
    await expect(page.getByTestId("node-count")).toHaveText("4");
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
    await expect(conversionOffer(page)).toHaveCount(0);
    await expect(page.getByTestId("node-count")).toHaveText("4");
    await expect(page.getByTestId("edge-count")).toHaveText("1");
  });
});
