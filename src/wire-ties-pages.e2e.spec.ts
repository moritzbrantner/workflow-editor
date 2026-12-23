// Pages acceptance for wire ties on a typed Workflow Document (#168). graph-editor owns the tie
// gestures, routing and reveal (graph-editor#83); this proves the workflow integration on the
// published workbench: draw, drag, inspect, disconnect/reconnect, undo/redo, compile equivalence,
// export/import and reload, by pointer, keyboard and touch.
import { copyFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { readWorkbenchUrl } from "../test-environment";

const workbench = readWorkbenchUrl(process.env);
const storageKey = "moritzbrantner.workflow-editor.examples.v1";
const exampleId = "video-corpus";
const exampleName = "Video Corpus Transcription";

const audioEdge = "video:audio->transcribe:audio";
const captionsEdge = "captions:captions->extract-metadata:captions";

type Point = { x: number; y: number };
type StoredTie = { id: string; edgeIds: string[]; x: number; y: number };
type StoredDocument = {
  nodes: Array<{ id: string; x: number; y: number }>;
  edges: Array<{
    id: string;
    sourceNodeId: string;
    sourcePortId: string;
    targetNodeId: string;
    targetPortId: string;
  }>;
  wireTies?: StoredTie[];
};

async function storedDocument(page: Page, id = exampleId) {
  return page.evaluate(
    ([key, documentId]) => {
      const library = JSON.parse(window.localStorage.getItem(key!) ?? "null");
      return library?.documents.find((entry: { id: string }) => entry.id === documentId)
        ?.document as StoredDocument | undefined;
    },
    [storageKey, id],
  );
}

async function openCorpus(page: Page) {
  await page.addInitScript(() => {
    if (!window.sessionStorage.getItem("wire-ties-initialized")) {
      window.localStorage.clear();
      window.sessionStorage.setItem("wire-ties-initialized", "1");
    }
  });
  await page.goto(workbench);
  await page.getByRole("button", { name: "Sales Data Pipeline", exact: true }).click();
  await page.getByLabel("Workflow document", { exact: true }).selectOption(exampleId);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: exampleName, exact: true })).toBeVisible();
  await expect(edgePath(page, audioEdge)).toBeAttached();
}

function edgePath(page: Page, edgeId: string) {
  return page.locator(`[data-slot='workflow-builder-edge-hit'][data-edge-id='${edgeId}']`).first();
}

/** A screen point on an edge's rendered path, `fraction` along its length. */
async function pointOnEdge(page: Page, edgeId: string, fraction = 0.5): Promise<Point> {
  return edgePath(page, edgeId).evaluate((element, at) => {
    const path = element as SVGPathElement;
    const local = path.getPointAtLength(path.getTotalLength() * at);
    const screen = new DOMPoint(local.x, local.y).matrixTransform(path.getScreenCTM()!);
    return { x: Math.round(screen.x), y: Math.round(screen.y) };
  }, fraction);
}

async function clickEdge(page: Page, edgeId: string, fraction: number) {
  const point = await pointOnEdge(page, edgeId, fraction);
  await page.mouse.click(point.x, point.y);
}

async function portDot(page: Page, nodeId: string, direction: "input" | "output", portId: string) {
  const dot = page
    .locator(
      `[data-slot='workflow-builder-node'][data-node-id='${nodeId}'] [data-slot='workflow-node-port'][data-port-direction='${direction}'][data-port-id='${portId}'] [data-slot='workflow-node-port-dot']`,
    )
    .first();
  await expect(dot).toBeVisible();
  const box = (await dot.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function interpolate(from: Point, to: Point, steps = 10) {
  return Array.from({ length: steps }, (_, index) => ({
    x: from.x + ((to.x - from.x) * (index + 1)) / steps,
    y: from.y + ((to.y - from.y) * (index + 1)) / steps,
  }));
}

async function mouseDrag(page: Page, from: Point, to: Point) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (const step of interpolate(from, to)) {
    // oxlint-disable-next-line no-await-in-loop -- pointer moves are dispatched in order.
    await page.mouse.move(step.x, step.y);
  }
  await page.mouse.up();
}

/** One-finger touch drag through CDP (Playwright has no touch drag). */
async function touchDrag(page: Page, from: Point, to: Point) {
  const session = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", point?: Point) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: point ? [{ x: point.x, y: point.y }] : [],
    });
  await touch("touchStart", from);
  for (const step of interpolate(from, to)) {
    // oxlint-disable-next-line no-await-in-loop -- touch moves are dispatched in order.
    await touch("touchMove", step);
  }
  await page.waitForTimeout(150);
  await touch("touchMove", to);
  await touch("touchEnd");
  await session.detach();
}

/** A short vertical stroke across the two crossing Connections, between the first two columns. */
async function strokeAcrossCrossing(page: Page) {
  const audio = await pointOnEdge(page, audioEdge);
  const captions = await pointOnEdge(page, captionsEdge);
  const x = Math.round((audio.x + captions.x) / 2);
  const top = Math.min(audio.y, captions.y) - 24;
  const bottom = Math.max(audio.y, captions.y) + 24;
  return { from: { x, y: top }, to: { x, y: bottom } };
}

async function compiledContract(page: Page) {
  await page.getByRole("button", { name: "Compile workflow", exact: true }).click();
  const region = page.getByRole("region", { name: "Compiled contract" });
  await expect(region).toContainText("not executed");
  const text = (await region.locator("pre").textContent()) ?? "";
  await page.getByRole("button", { name: "Close compiled contract" }).click();
  return text;
}

/** Attaches a screenshot; with WORKFLOW_EDITOR_REVIEW_CAPTURES=1 also writes it for review. */
async function attach(page: Page, testInfo: TestInfo, name: string) {
  const path = testInfo.outputPath(name);
  await page.screenshot({ path });
  await testInfo.attach(name, { path, contentType: "image/png" });
  if (process.env.WORKFLOW_EDITOR_REVIEW_CAPTURES === "1") {
    const reviewDir = join(process.cwd(), "docs/review/168-wire-ties");
    await mkdir(reviewDir, { recursive: true });
    await copyFile(path, join(reviewDir, name));
  }
}

const tie = (page: Page) => page.locator("[data-slot='workflow-builder-wire-tie']");

test.describe("wire ties on the Pages workbench", () => {
  test("bundles crossing typed Connections by pointer without changing the workflow", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "Desktop pointer acceptance");
    await openCorpus(page);
    await attach(page, testInfo, "normal-graph.png");
    const before = (await storedDocument(page))!;
    expect(before.edges).toHaveLength(9);
    const compiledBefore = await compiledContract(page);

    // Draw a stroke with the tie tool: the crossed Connections become one tie.
    await page.getByRole("button", { name: "Tie tool", exact: true }).click();
    const stroke = await strokeAcrossCrossing(page);
    await mouseDrag(page, stroke.from, stroke.to);
    await expect(tie(page)).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Tie tool", exact: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect
      .poll(async () => (await storedDocument(page))?.wireTies?.[0]?.edgeIds ?? [])
      .toEqual(expect.arrayContaining([audioEdge, captionsEdge]));

    // Drag the tie: it moves, nothing else does.
    const created = (await storedDocument(page))!.wireTies![0]!;
    const handle = (await tie(page).boundingBox())!;
    const grab = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
    await mouseDrag(page, grab, { x: grab.x + 70, y: grab.y - 50 });
    await expect
      .poll(async () => (await storedDocument(page))?.wireTies?.[0]?.x ?? created.x)
      .toBeGreaterThan(created.x);
    const moved = (await storedDocument(page))!;
    expect(moved.nodes).toEqual(before.nodes);
    expect(moved.edges).toEqual(before.edges);
    expect(moved.wireTies![0]!.y).toBeLessThan(created.y);
    await attach(page, testInfo, "bundled-graph.png");

    // Layout-only edits compile to the identical contract.
    expect(await compiledContract(page)).toBe(compiledBefore);

    // Undo the move and the creation as one step each, then redo both.
    await page.locator("[data-slot='workflow-builder-surface']").first().focus();
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await storedDocument(page))?.wireTies?.[0]?.x).toBe(created.x);
    await page.keyboard.press("Control+z");
    await expect(tie(page)).toHaveCount(0);
    await page.keyboard.press("Control+Shift+z");
    await expect(tie(page)).toHaveCount(1);
    await page.keyboard.press("Control+Shift+z");
    await expect
      .poll(async () => (await storedDocument(page))?.wireTies?.[0]?.x)
      .toBe(moved.wireTies![0]!.x);

    // Inspect a member: its whole route and typed ports, independently selectable.
    await clickEdge(page, audioEdge, 0.2);
    await expect(
      page.locator(`[data-slot='workflow-builder-wire-tie-reveal'][data-edge-id='${audioEdge}']`),
    ).toBeAttached();
    await expect(page.getByLabel("From", { exact: true })).toHaveValue(
      "Corpus video · Audio: AudioTrack",
    );
    await expect(page.getByLabel("To", { exact: true })).toHaveValue(
      "Transcribe audio · Audio: AudioTrack",
    );
    await expect(page.getByLabel("Wire tie", { exact: true })).toHaveValue(/layout only/);
    await attach(page, testInfo, "inspect-member.png");

    // Disconnect the member: membership follows, other Connections are unchanged.
    const memberCount = Number(await tie(page).getAttribute("data-edge-count"));
    await page.locator("[data-slot='workflow-builder-surface']").first().focus();
    await page.keyboard.press("Delete");
    await expect
      .poll(async () => (await storedDocument(page))?.edges.some((edge) => edge.id === audioEdge))
      .toBe(false);
    await expect(tie(page)).toHaveAttribute("data-edge-count", String(memberCount - 1));
    const disconnected = (await storedDocument(page))!;
    expect(disconnected.edges).toEqual(before.edges.filter((edge) => edge.id !== audioEdge));
    expect(disconnected.wireTies![0]!.edgeIds).not.toContain(audioEdge);

    // Reconnect it: a new, untied Connection with the same typed endpoints.
    await mouseDrag(
      page,
      await portDot(page, "video", "output", "audio"),
      await portDot(page, "transcribe", "input", "audio"),
    );
    await expect
      .poll(async () => (await storedDocument(page))?.edges.length)
      .toBe(before.edges.length);
    const reconnected = (await storedDocument(page))!;
    expect(reconnected.edges).toContainEqual(
      expect.objectContaining({
        sourceNodeId: "video",
        sourcePortId: "audio",
        targetNodeId: "transcribe",
        targetPortId: "audio",
      }),
    );
    expect(reconnected.wireTies).toEqual(disconnected.wireTies);

    // Undo the reconnect and the disconnect: the member is back in its tie.
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    await expect(tie(page)).toHaveAttribute("data-edge-count", String(memberCount));
    await expect.poll(async () => (await storedDocument(page))?.wireTies).toEqual(moved.wireTies);

    // Export, then import the file: the layout and every Connection survive.
    await page.getByRole("button", { name: exampleName, exact: true }).click();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export JSON", exact: true }).click();
    const exported = JSON.parse(await readFile((await (await download).path())!, "utf8"));
    expect(exported.document.wireTies).toEqual(moved.wireTies);
    expect(exported.document.edges).toEqual(before.edges);
    await page.getByLabel("Import workflow JSON", { exact: true }).setInputFiles({
      name: "video-corpus-tied.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ ...exported, documentName: "Imported corpus" })),
    });
    await page.keyboard.press("Escape");
    await expect(tie(page)).toHaveCount(1);
    await expect(tie(page)).toHaveAttribute("data-x", String(moved.wireTies![0]!.x));

    // Reload: the saved document keeps its tie where it was.
    await page.reload();
    await page
      .getByRole("button", { name: /Imported corpus|Video Corpus/ })
      .first()
      .waitFor();
    await expect(tie(page)).toHaveCount(1);
    await expect(tie(page)).toHaveAttribute("data-x", String(moved.wireTies![0]!.x));
  });

  test("Alt+drag draws a tie stroke instead of a pan (#254)", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "Desktop pointer acceptance");
    await openCorpus(page);
    const before = (await storedDocument(page))!;

    // GraphCanvas's surface gestures map Alt+drag to the tie stroke; no workbench handler pans.
    const stroke = await strokeAcrossCrossing(page);
    await page.keyboard.down("Alt");
    await mouseDrag(page, stroke.from, stroke.to);
    await page.keyboard.up("Alt");
    await expect(tie(page)).toHaveCount(1);
    await expect
      .poll(async () => (await storedDocument(page))?.wireTies?.[0]?.edgeIds ?? [])
      .toEqual(expect.arrayContaining([audioEdge, captionsEdge]));
    expect((await storedDocument(page))!.viewport).toEqual(before.viewport);
  });

  test("ties, moves and removes by keyboard as single undoable steps", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "Desktop keyboard acceptance");
    await openCorpus(page);

    // Select two Connections, then run "Tie connections" from the keyboard.
    await clickEdge(page, audioEdge, 0.3);
    await page.keyboard.down("Shift");
    await clickEdge(page, captionsEdge, 0.3);
    await page.keyboard.up("Shift");
    const tieCommand = page.getByRole("button", { name: "Tie connections", exact: true });
    await expect(tieCommand).toBeEnabled();
    await tieCommand.focus();
    await page.keyboard.press("Enter");
    await expect(tie(page)).toHaveCount(1);
    await expect(tie(page)).toHaveAttribute("data-edge-count", "2");
    const created = (await storedDocument(page))!.wireTies![0]!;

    // Arrow keys move a focused tie; the selection and nodes stay.
    const nodesBefore = (await storedDocument(page))!.nodes;
    await tie(page).focus();
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(async () => (await storedDocument(page))?.wireTies?.[0]?.x)
      .toBe(created.x + 10);
    expect((await storedDocument(page))!.nodes).toEqual(nodesBefore);

    // Delete removes the tie only; its Connections stay.
    await tie(page).focus();
    await page.keyboard.press("Delete");
    await expect(tie(page)).toHaveCount(0);
    const untied = (await storedDocument(page))!;
    expect(untied.wireTies).toBeUndefined();
    expect(untied.edges.map((edge) => edge.id)).toEqual(
      expect.arrayContaining([audioEdge, captionsEdge]),
    );

    await page.locator("[data-slot='workflow-builder-surface']").first().focus();
    await page.keyboard.press("Control+z");
    await expect(tie(page)).toHaveAttribute("data-x", String(created.x + 10));
    await page.keyboard.press("Control+z");
    await expect(tie(page)).toHaveAttribute("data-x", String(created.x));
  });

  test("draws, drags and removes a tie by touch, with reduced motion", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile-chrome", "Touch acceptance");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openCorpus(page);

    const layout = page.locator('[data-slot="workbench-layout"]');
    const dock = page.locator("[data-mobile-workbench-dock]");
    await dock.getByRole("button", { name: "Actions", exact: true }).click();
    await expect(layout).toHaveAttribute("data-mobile-sheet", "actions");
    await page.getByRole("button", { name: "Tie tool", exact: true }).tap();
    await dock.getByRole("button", { name: "Actions", exact: true }).click();

    const stroke = await strokeAcrossCrossing(page);
    await touchDrag(page, stroke.from, stroke.to);
    await expect(tie(page)).toHaveCount(1);
    await expect
      .poll(async () => (await storedDocument(page))?.wireTies?.[0]?.edgeIds ?? [])
      .toEqual(expect.arrayContaining([audioEdge, captionsEdge]));
    const created = (await storedDocument(page))!.wireTies![0]!;
    const viewport = (await storedDocument(page))!;

    // No animation on the tie under reduced motion.
    expect(await tie(page).evaluate((element) => getComputedStyle(element).animationName)).toBe(
      "none",
    );

    const handle = (await tie(page).boundingBox())!;
    const grab = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
    await touchDrag(page, grab, { x: grab.x + 40, y: grab.y + 30 });
    await expect
      .poll(async () => (await storedDocument(page))?.wireTies?.[0]?.x ?? created.x)
      .toBeGreaterThan(created.x);
    expect((await storedDocument(page))!.nodes).toEqual(viewport.nodes);
    await attach(page, testInfo, "touch-bundled.png");

    // A tap shows the remove control; tapping it keeps every Connection.
    await tie(page).tap();
    const remove = page.locator("[data-slot='workflow-builder-wire-tie-remove']");
    await expect(remove).toBeVisible();
    await remove.tap();
    await expect(tie(page)).toHaveCount(0);
    expect((await storedDocument(page))!.edges).toEqual(viewport.edges);
  });
});
