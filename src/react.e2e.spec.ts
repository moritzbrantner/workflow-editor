import { expect, test, type Page, type TestInfo } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

type WorkflowDocumentSnapshot = {
  nodes: Array<{ id: string; label: string; x: number; y: number }>;
  edges: Array<{
    id: string;
    sourceNodeId: string;
    sourcePortId: string;
    targetNodeId: string;
    targetPortId: string;
  }>;
  groups?: Array<{ id: string; label: string; nodeIds: string[]; minimized?: boolean }>;
  viewport?: { x: number; y: number; zoom: number };
};

async function readDocument(page: Page) {
  return JSON.parse(
    (await page.getByTestId("document-json").textContent()) ?? "null",
  ) as WorkflowDocumentSnapshot;
}

function workflowEditorStorageKey(testInfo: TestInfo) {
  const titleSlug = testInfo.titlePath
    .join("-")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return `workflow-editor-playwright-${testInfo.project.name}-${testInfo.workerIndex}-${testInfo.retry}-${titleSlug}`;
}

async function gotoWorkflowEditor(
  page: Page,
  testInfo: TestInfo,
  params: Record<string, string> = {},
) {
  const searchParams = new URLSearchParams(params);
  searchParams.set("storageKey", workflowEditorStorageKey(testInfo));
  searchParams.set("clearStorageKey", "1");

  await page.goto(`/?${searchParams}`);
}

async function selectNode(page: Page, label: string) {
  await page
    .locator(
      `[data-slot="workflow-builder-node"] [data-slot="workflow-node-select"][aria-label="${label}"]:visible`,
    )
    .first()
    .evaluate(clickElement);
}

// Narrow workbenches present the inspector as a closed drawer; open it from its rail.
async function showInspector(page: Page) {
  const show = page.getByRole("button", { name: "Show Inspector", exact: true });
  if (await show.isVisible()) {
    await show.click();
  }
}

async function addNodeToSelection(page: Page, label: string) {
  await page
    .locator(
      `[data-slot="workflow-builder-node"] [data-slot="workflow-node-select"][aria-label="${label}"]:visible`,
    )
    .first()
    .evaluate((element) => {
      element.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          buttons: 1,
          pointerId: 1,
          pointerType: "mouse",
          shiftKey: true,
        }),
      );
      element.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          button: 0,
          buttons: 0,
          pointerId: 1,
          pointerType: "mouse",
          shiftKey: true,
        }),
      );
      // A pointer click (`detail` 1) after the release, as a browser sends it; `detail` 0 would be
      // keyboard activation, which GraphCanvas selects again (graph-editor#176).
      element.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1, shiftKey: true }));
    });
}

async function selectNodeById(page: Page, id: string) {
  await page
    .locator(`[data-slot="workflow-builder-node"][data-node-id="${id}"]:visible`)
    .locator('[data-slot="workflow-node-select"]')
    .evaluate(clickElement);
}

async function selectEdge(page: Page, id: string) {
  const edge = page.getByRole("button", { name: `Connection ${id}`, exact: true }).first();
  const target =
    (await edge.count()) > 0
      ? edge
      : page
          .locator(`[data-slot="workflow-builder-edge-hit"][aria-label="Connection ${id}"]`)
          .first();
  await target.focus();
  await page.keyboard.press("Enter");
}

async function clickPort(page: Page, name: string) {
  await page.getByRole("button", { name }).first().evaluate(clickElement);
}

async function rightClickPort(
  page: Page,
  nodeId: string,
  direction: "input" | "output",
  portId: string,
) {
  const port = page
    .locator(
      `[data-slot="workflow-builder-node"][data-node-id="${nodeId}"] [data-slot="workflow-node-port"][data-port-direction="${direction}"][data-port-id="${portId}"]`,
    )
    .first();
  // Fixture nodes can overlap by a few pixels, so press
  // the port where its own node is on top, as a user would.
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
}

/** Right-clicks the center of a port even when something else covers it there. */
async function rightClickPortCenter(
  page: Page,
  nodeId: string,
  direction: "input" | "output",
  portId: string,
) {
  const box = await page
    .locator(
      `[data-slot="workflow-builder-node"][data-node-id="${nodeId}"] [data-slot="workflow-node-port"][data-port-direction="${direction}"][data-port-id="${portId}"]`,
    )
    .first()
    .boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2, { button: "right" });
}

async function readEdgeSourceAnchorDelta(
  page: Page,
  edgeId: string,
  nodeId: string,
  portId: string,
) {
  return page.evaluate(
    ({ edgeId, nodeId, portId }) => {
      const viewport = document.querySelector<HTMLElement>(
        '[data-slot="workflow-builder-viewport"]',
      );
      const edgePath = document.querySelector<SVGPathElement>(
        `[data-slot="workflow-builder-edge-hit"][aria-label="Connection ${CSS.escape(edgeId)}"]`,
      );
      const portDot = document.querySelector<HTMLElement>(
        `[data-slot="workflow-builder-node"][data-node-id="${CSS.escape(nodeId)}"] [data-slot="workflow-node-port"][data-port-direction="output"][data-port-id="${CSS.escape(portId)}"] [data-slot="workflow-node-port-dot"]`,
      );
      const pathMatch = edgePath
        ?.getAttribute("d")
        ?.match(/^M\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/);

      if (!viewport || !portDot || !pathMatch) {
        return null;
      }

      const viewportRect = viewport.getBoundingClientRect();
      const dotRect = portDot.getBoundingClientRect();
      const transform = new DOMMatrixReadOnly(getComputedStyle(viewport).transform);
      const zoom = transform.a > 0 ? transform.a : 1;
      const pathX = Number(pathMatch[1]);
      const pathY = Number(pathMatch[2]);
      const dotX = (dotRect.left + dotRect.width / 2 - viewportRect.left) / zoom;
      const dotY = (dotRect.top + dotRect.height / 2 - viewportRect.top) / zoom;

      return {
        x: Math.abs(pathX - dotX),
        y: Math.abs(pathY - dotY),
      };
    },
    { edgeId, nodeId, portId },
  );
}

function clickElement(element: Element) {
  if (element instanceof HTMLElement) {
    element.click();
  }
}

async function clickAction(page: Page, name: string) {
  await page.getByRole("button", { name, exact: true }).first().click();
}

async function expectNodeCount(page: Page, count: number) {
  await expect(page.getByTestId("node-count")).toHaveText(String(count));
}

async function expectEdgeCount(page: Page, count: number) {
  await expect(page.getByTestId("edge-count")).toHaveText(String(count));
}

async function pressShortcut(page: Page, shortcut: string) {
  const modifier = process.platform === "darwin" ? "Meta" : "Control";
  await page.keyboard.press(shortcut.replace("Mod", modifier));
}

async function readSelection(page: Page) {
  return JSON.parse((await page.getByTestId("selection-json").textContent()) ?? "null") as unknown;
}

async function selectInspectorWorkflowReference(page: Page, label: string) {
  await page.getByRole("button", { name: "Nested workflow", exact: true }).click();
  await page
    .locator('button[aria-label="Workflow document"]')
    .filter({ visible: true })
    .first()
    .click();
  await page.getByRole("option", { name: label, exact: true }).click();
}

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .disableRules([
      "landmark-main-is-top-level",
      "landmark-no-duplicate-main",
      "landmark-unique",
      "landmark-complementary-is-top-level",
    ])
    .analyze();

  expect(results.violations).toEqual([]);
}

test.describe("WorkflowWorkbench desktop", () => {
  test.skip(({ isMobile }) => isMobile, "Desktop-only interaction coverage");

  test("adds template nodes and keeps controlled document state in sync", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    await expect(page.getByTestId("node-count")).toHaveText("3");
    await expect(page.getByTestId("edge-count")).toHaveText("1");
    await page
      .getByRole("button", { name: /Decision/ })
      .first()
      .click();

    await expect(page.getByTestId("node-count")).toHaveText("4");
    await expect(page.getByTestId("summary-json")).toContainText("decision");
    await expect(page.getByTestId("selection-json")).toContainText('"id":"decision"');

    const document = await readDocument(page);
    expect(document.nodes).toContainEqual(
      expect.objectContaining({
        id: "decision",
        label: "Decision",
        x: 228,
        y: 204,
      }),
    );
  });

  test("minimizes the node palette and adds template nodes by dragging", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    const palette = page.locator('[data-slot="workflow-palette-overlay"]').first();
    await expect(palette).toContainText("Logic");
    await expect(palette).toContainText("Branches");
    const canvas = page.locator('[data-slot="workbench-canvas"]').first();
    const dock = page.getByRole("region", { name: "Node palette", exact: true });
    const before = (await dock.boundingBox())!;
    expect(before.x + before.width).toBeLessThanOrEqual((await canvas.boundingBox())!.x);
    const splitter = page.getByRole("separator", { name: "Resize Node palette" });
    await splitter.press("ArrowRight");
    await expect.poll(async () => (await dock.boundingBox())!.width).toBeGreaterThan(before.width);
    await page.getByLabel("Search node palette").fill("webhook");
    await page.getByRole("button", { name: "Hide Node palette" }).click();
    await expect(dock).toBeHidden();
    await page.getByRole("button", { name: "Show Node palette" }).click();
    await expect(page.getByLabel("Search node palette")).toHaveValue("webhook");
    await page.getByLabel("Search node palette").fill("");
    await page.getByRole("button", { name: "Float node palette" }).click();
    const canvasBox = await canvas.boundingBox();
    const expandedPaletteBox = await palette.boundingBox();
    expect(expandedPaletteBox?.width).toBeGreaterThan(300);
    expect(canvasBox).not.toBeNull();
    expect(expandedPaletteBox).not.toBeNull();
    expect(expandedPaletteBox!.x - canvasBox!.x).toBeLessThan(32);
    expect(expandedPaletteBox!.y - canvasBox!.y).toBeLessThan(32);

    await page.getByRole("button", { name: "Minimize node palette", exact: true }).click();
    await expect(palette).toContainText("Node palette");
    await expect(page.getByRole("button", { name: /Decision/ })).toHaveCount(0);
    const minimizedPaletteBox = await palette.boundingBox();
    expect(minimizedPaletteBox).not.toBeNull();
    expect(minimizedPaletteBox!.x - canvasBox!.x).toBeLessThan(32);
    expect(minimizedPaletteBox!.y - canvasBox!.y).toBeLessThan(32);
    expect(minimizedPaletteBox!.width).toBeLessThan(expandedPaletteBox!.width);
    await page.getByRole("button", { name: "Expand node palette", exact: true }).click();
    await expect(page.getByLabel("Search node palette")).toBeVisible();

    const paletteHeader = page.locator('[data-slot="workflow-palette-header"]').first();
    const headerBox = await paletteHeader.boundingBox();
    expect(headerBox).not.toBeNull();
    await page.mouse.move(headerBox!.x + 48, headerBox!.y + headerBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(headerBox!.x + 188, headerBox!.y + headerBox!.height / 2 + 80, {
      steps: 8,
    });
    await page.mouse.up();
    const draggedPaletteBox = await palette.boundingBox();
    expect(draggedPaletteBox).not.toBeNull();
    expect(draggedPaletteBox!.x - expandedPaletteBox!.x).toBeGreaterThan(80);
    // The palette moves down as far as the canvas allows (a wrapping toolbar can shorten it):
    // the clamp keeps the canvas padding and overlay margin (12px each) below it.
    const verticalRoom =
      canvasBox!.y + canvasBox!.height - (expandedPaletteBox!.y + expandedPaletteBox!.height) - 24;
    expect(draggedPaletteBox!.y - expandedPaletteBox!.y).toBeGreaterThanOrEqual(
      Math.min(40, verticalRoom) - 1,
    );

    await page.mouse.move(draggedPaletteBox!.x + 48, draggedPaletteBox!.y + 12);
    await page.mouse.down();
    await page.mouse.move(canvasBox!.x - 400, canvasBox!.y - 400, { steps: 8 });
    await page.mouse.up();
    const clampedPaletteBox = await palette.boundingBox();
    expect(clampedPaletteBox).not.toBeNull();
    expect(clampedPaletteBox!.x).toBeGreaterThanOrEqual(canvasBox!.x);
    expect(clampedPaletteBox!.y).toBeGreaterThanOrEqual(canvasBox!.y);

    await page.getByRole("button", { name: "Dock node palette" }).click();
    await expect(dock).toBeVisible();
    const redocked = (await dock.boundingBox())!;
    expect(redocked.width).toBeGreaterThan(before.width);
    expect(redocked.x + redocked.width).toBeLessThanOrEqual((await canvas.boundingBox())!.x);
    const paletteSearch = page.getByLabel("Search node palette");
    await expect(paletteSearch).toBeVisible();
    await paletteSearch.fill("webhook");
    await expect(page.getByRole("button", { name: /Webhook/ }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Decision/ })).toHaveCount(0);
    await paletteSearch.fill("");
    await expect(page.getByRole("button", { name: /Decision/ }).first()).toBeVisible();

    await page
      .getByRole("button", { name: /Decision/ })
      .first()
      .dragTo(page.locator('[data-slot="workflow-builder-viewport"]:visible').first(), {
        targetPosition: { x: 500, y: 260 },
      });

    await expect(page.getByTestId("node-count")).toHaveText("4");
    await expect(page.getByTestId("selection-json")).toContainText('"id":"decision"');

    const document = await readDocument(page);
    const decision = document.nodes.find((node) => node.id === "decision");
    expect(decision).toEqual(
      expect.objectContaining({
        label: "Decision",
        x: expect.any(Number),
        y: expect.any(Number),
      }),
    );
    expect(decision?.x).toBeGreaterThan(300);
  });

  test("docks, resizes and collapses the inspector pane beside the canvas", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name === "mobile-chrome", "Docked pane layout is desktop-only");
    await gotoWorkflowEditor(page, testInfo);
    await selectNode(page, "Input");

    const canvas = page.locator('[data-slot="workbench-canvas"]').first();
    const inspector = page.getByRole("region", { name: "Inspector", exact: true });
    await expect(inspector).toHaveAttribute("data-presentation", "docked");
    await expect(inspector).toContainText("Input");

    // The pane sits beside the canvas instead of covering it.
    const canvasBox = await canvas.boundingBox();
    const inspectorBox = await inspector.boundingBox();
    expect(canvasBox).not.toBeNull();
    expect(inspectorBox).not.toBeNull();
    expect(canvasBox!.x + canvasBox!.width).toBeLessThanOrEqual(inspectorBox!.x + 1);

    // The splitter resizes it from the keyboard.
    const splitter = page.getByRole("separator", { name: /Inspector/u });
    await splitter.focus();
    await splitter.press("ArrowLeft");
    await expect
      .poll(async () => (await inspector.boundingBox())?.width ?? 0)
      .toBeGreaterThan(inspectorBox!.width + 8);

    // Collapsing keeps a rail that restores it; the canvas takes the freed space.
    await page.getByRole("button", { name: "Hide Inspector", exact: true }).click();
    await expect(inspector).toBeHidden();
    await expect
      .poll(async () => (await canvas.boundingBox())?.width ?? 0)
      .toBeGreaterThan(canvasBox!.width + 100);
    await page.getByRole("button", { name: "Show Inspector", exact: true }).click();
    await expect(inspector).toBeVisible();
    await expect(inspector).toContainText("Input");
  });

  test("selects but never drags a node from its embedded value control", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    await page.getByLabel("Search node palette").fill("string");
    await page
      .locator('[data-slot="workflow-palette-overlay"]')
      .first()
      .getByRole("button", { name: /String/ })
      .first()
      .click();
    await expect(page.getByTestId("node-count")).toHaveText("4");
    await page.getByRole("button", { name: "Hide Node palette" }).click();
    await selectNode(page, "Output");

    const node = page.locator('[data-slot="workflow-builder-node"][data-node-id="json-string"]');
    const positionOf = async () => {
      const stored = (await readDocument(page)).nodes.find(
        (candidate) => candidate.id === "json-string",
      );
      return { x: stored?.x, y: stored?.y };
    };
    const before = await positionOf();
    await expect(node).not.toHaveAttribute("data-selected", "true");

    // A press-and-drag on the form control selects the node and edits text; it never moves it
    // (graph-editor owns drag ownership: form controls in node content are never drag surfaces).
    const valueInput = page.getByLabel("String JSON value");
    const inputBox = await valueInput.boundingBox();
    expect(inputBox).not.toBeNull();
    await page.mouse.move(inputBox!.x + 6, inputBox!.y + inputBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(inputBox!.x + 120, inputBox!.y + 90, { steps: 6 });
    await page.mouse.up();
    await expect(node).toHaveAttribute("data-selected", "true");
    expect(await positionOf()).toEqual(before);
    await valueInput.fill("typed");
    await expect(valueInput).toHaveValue("typed");
    await expect(valueInput).toBeFocused();
  });

  test("keeps JSON primitive value controls visible while minimized", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    const palette = page.locator('[data-slot="workflow-palette-overlay"]').first();
    const paletteSearch = page.getByLabel("Search node palette");
    await paletteSearch.fill("string");
    await palette
      .getByRole("button", { name: /String/ })
      .first()
      .click();
    await expect(page.getByTestId("node-count")).toHaveText("4");

    const valueInput = page.getByLabel("String JSON value");
    await expect(valueInput).toBeVisible();

    await valueInput.fill("published");
    await expect(valueInput).toHaveValue("published");

    const menuButton = page.getByRole("button", { name: "Open String menu" });
    await expect(menuButton).toBeVisible();
    const minimizedInputBox = await valueInput.boundingBox();
    const minimizedMenuBox = await menuButton.boundingBox();
    expect(minimizedInputBox).not.toBeNull();
    expect(minimizedMenuBox).not.toBeNull();
    expect(minimizedInputBox!.x + minimizedInputBox!.width).toBeLessThanOrEqual(
      minimizedMenuBox!.x,
    );

    await page.getByRole("button", { name: "Expand String", exact: true }).click();
    await expect(valueInput).toBeVisible();
    const expandedNode = page.locator(
      '[data-slot="workflow-builder-node"][data-node-id="json-string"] [data-slot="workflow-node"]:not([data-minimized="true"])',
    );
    const outputCard = page.getByRole("button", { name: "Start String Value" });
    await expect(
      page.locator(
        '[data-slot="workflow-builder-node"][data-node-id="json-string"] [data-slot="workflow-node-header"] > div > div:last-child > span:first-child:not([aria-hidden="true"])',
      ),
      // The kind chip is inspector metadata and is not rendered on the node face (#47).
    ).toHaveCount(0);
    const expandedInputBox = await valueInput.boundingBox();
    const expandedNodeBox = await expandedNode.boundingBox();
    const outputCardBox = await outputCard.boundingBox();
    expect(expandedInputBox).not.toBeNull();
    expect(expandedNodeBox).not.toBeNull();
    expect(outputCardBox).not.toBeNull();
    expect(expandedNodeBox!.width).toBeLessThanOrEqual(240);
    // Expanded, the editor sits natively in the node body between the header and the ports.
    await expect(
      page.locator(
        '[data-slot="workflow-builder-node"][data-node-id="json-string"] [data-slot="graph-node-body"]',
      ),
    ).toContainText("");
    expect(
      await valueInput.evaluate((element) =>
        Boolean(element.closest('[data-slot="graph-node-body"]')),
      ),
    ).toBe(true);
    expect(expandedInputBox!.x).toBeGreaterThanOrEqual(expandedNodeBox!.x);
    expect(expandedInputBox!.x + expandedInputBox!.width).toBeLessThanOrEqual(
      expandedNodeBox!.x + expandedNodeBox!.width,
    );
    expect(expandedInputBox!.y + expandedInputBox!.height).toBeLessThanOrEqual(outputCardBox!.y);

    await page.getByRole("button", { name: "Minimize String", exact: true }).click();
    await expect(valueInput).toBeVisible();
    const reminimizedInputBox = await valueInput.boundingBox();
    const reminimizedMenuBox = await menuButton.boundingBox();
    expect(reminimizedInputBox).not.toBeNull();
    expect(reminimizedMenuBox).not.toBeNull();
    expect(reminimizedInputBox!.x + reminimizedInputBox!.width).toBeLessThanOrEqual(
      reminimizedMenuBox!.x,
    );

    const minimizedOutputPort = page.locator(
      '[data-slot="workflow-builder-node"][data-node-id="json-string"] [data-slot="workflow-node"][data-minimized="true"] [data-slot="workflow-node-port"][data-port-direction="output"][data-port-id="value"]',
    );
    await expect(minimizedOutputPort).toBeVisible();
    await expect
      .poll(
        () =>
          minimizedOutputPort.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            const topElement = document.elementFromPoint(
              rect.left + rect.width / 2,
              rect.top + rect.height / 2,
            );

            return topElement === element || element.contains(topElement);
          }),
        { message: "minimized output port is the visible hit target" },
      )
      .toBe(true);

    await clickPort(page, "Start String Value");
    await clickPort(page, "Connect to Output In");
    await expect(page.getByTestId("summary-json")).toContainText("json-string:value->output:in");
    await expect
      .poll(
        async () =>
          (
            await readEdgeSourceAnchorDelta(
              page,
              "json-string:value->output:in",
              "json-string",
              "value",
            )
          )?.y ?? 999,
        { message: "edge source follows the minimized output port" },
      )
      .toBeLessThan(1.5);
  });

  test("edits a JSON number node on the canvas with the shared exact numeric control", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    await page.getByLabel("Search node palette").fill("number");
    await page
      .locator('[data-slot="workflow-palette-overlay"]')
      .first()
      .getByRole("button", { name: /Number/ })
      .first()
      .click();
    await expect(page.getByTestId("node-count")).toHaveText("4");
    await page.getByRole("button", { name: "Hide Node palette" }).click();

    const node = page.locator('[data-slot="workflow-builder-node"][data-node-id="json-number"]');
    const valueInput = page.getByLabel("Number JSON value");
    const storedNode = async () =>
      (await readDocument(page)).nodes.find((candidate) => candidate.id === "json-number");
    const before = await storedNode();
    await expect(valueInput).toHaveAttribute("role", "spinbutton");

    // A press-and-drag on the field focuses it and never moves the node (#171).
    const inputBox = await valueInput.boundingBox();
    expect(inputBox).not.toBeNull();
    expect(inputBox!.height).toBeLessThanOrEqual(26);
    await page.mouse.move(inputBox!.x + 6, inputBox!.y + inputBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(inputBox!.x + 120, inputBox!.y + 90, { steps: 6 });
    await page.mouse.up();
    await expect(valueInput).toBeFocused();
    const afterPress = await storedNode();
    expect({ x: afterPress?.x, y: afterPress?.y }).toEqual({ x: before?.x, y: before?.y });

    // Typing is a local draft: the document and the node's size hold until Enter.
    const nodeBox = await node.boundingBox();
    await valueInput.press("ControlOrMeta+a");
    await valueInput.pressSequentially("-12.5e3");
    await expect(valueInput).toHaveValue("-12.5e3");
    expect((await storedNode())?.data).toMatchObject({ value: 0 });
    expect(await node.boundingBox()).toEqual(nodeBox);

    await valueInput.press("Enter");
    await expect(valueInput).not.toBeFocused();
    await expect.poll(async () => (await storedNode())?.data).toMatchObject({ value: -12500 });

    // Escape reverts an uncommitted draft; an incomplete draft reverts on blur.
    await valueInput.click();
    await valueInput.press("ControlOrMeta+a");
    await valueInput.pressSequentially("7");
    await valueInput.press("Escape");
    await expect(valueInput).toHaveValue("-12500");
    await valueInput.press("ControlOrMeta+a");
    await valueInput.pressSequentially("-");
    await valueInput.blur();
    await expect(valueInput).toHaveValue("-12500");
    expect((await storedNode())?.data).toMatchObject({ value: -12500 });

    // The committed edit is one undo step.
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(valueInput).toHaveValue("0");
    expect((await storedNode())?.data).toMatchObject({ value: 0 });
  });

  test("hides object constructor expression controls while minimized", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    const palette = page.locator('[data-slot="workflow-palette-overlay"]').first();
    const paletteSearch = page.getByLabel("Search node palette");
    await paletteSearch.fill("object");
    await palette
      .getByRole("button", { name: /Object/ })
      .first()
      .click();
    await expect(page.getByTestId("node-count")).toHaveText("4");

    const expressionInput = page.getByLabel("Object object expression");
    await expect(expressionInput).toBeVisible();

    await page.getByRole("button", { name: "Minimize Object", exact: true }).click();
    await expect(expressionInput).toHaveCount(0);

    await page.getByRole("button", { name: "Expand Object", exact: true }).click();
    await expect(expressionInput).toBeVisible();
  });

  test("selects, duplicates, edits, and deletes nodes", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);
    await selectNode(page, "Input");

    await expect(page.getByTestId("selection-json")).toContainText('"id":"input"');
    await page.getByRole("button", { name: "Duplicate", exact: true }).click();
    await expect(page.getByTestId("node-count")).toHaveText("4");
    await expect(page.getByTestId("summary-json")).toContainText("input-copy");

    await page.getByText("Node details", { exact: true }).click();
    await page.locator('input[aria-label="Label"]:visible').fill("Source");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(
      page.locator('[data-slot="workflow-node-select"][aria-label="Source"]:visible'),
    ).toBeVisible();

    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByTestId("node-count")).toHaveText("3");
    await expect(page.getByTestId("edge-count")).toHaveText("0");
    await expect(page.getByTestId("selection-json")).toHaveText("null");

    const document = await readDocument(page);
    expect(document.nodes.map((node) => node.id)).not.toContain("input");
    expect(document.nodes.map((node) => node.id)).toContain("input-copy");
  });

  test("renames nodes inline from the canvas", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);
    await page.getByRole("button", { name: "Hide Node palette", exact: true }).click();

    const inputSelect = page
      .locator(
        '[data-slot="workflow-builder-node"][data-node-id="input"] [data-slot="workflow-node-select"][aria-label="Input"]:visible',
      )
      .first();
    await inputSelect.dblclick();

    const inputName = page.getByLabel("Input node name");
    await expect(inputName).toBeVisible();
    await inputName.fill("Source");
    await page.keyboard.press("Enter");

    await expect(page.getByTestId("document-json")).toContainText('"label":"Source"');
    await expect(
      page.locator('[data-slot="workflow-node-select"][aria-label="Source"]:visible'),
    ).toBeVisible();

    const renamedDocument = await readDocument(page);
    expect(renamedDocument.nodes.find((node) => node.id === "input")).toEqual(
      expect.objectContaining({ id: "input", label: "Source" }),
    );

    const transformSelect = page
      .locator(
        '[data-slot="workflow-builder-node"][data-node-id="transform"] [data-slot="workflow-node-select"][aria-label="Transform"]:visible',
      )
      .first();
    await transformSelect.dblclick();
    const transformName = page.getByLabel("Transform node name");
    await expect(transformName).toBeVisible();
    await transformName.fill("Pending");
    await page.keyboard.press("Escape");

    await expect(page.getByTestId("document-json")).not.toContainText('"label":"Pending"');
    const cancelledDocument = await readDocument(page);
    expect(cancelledDocument.nodes.find((node) => node.id === "transform")).toEqual(
      expect.objectContaining({ id: "transform", label: "Transform" }),
    );
  });

  test("multi-selects nodes and duplicates, copies, pastes, and deletes the selection", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    await selectNode(page, "Input");
    await addNodeToSelection(page, "Transform");
    await expect(page.getByTestId("selection-count").first()).toHaveText("2 selected");

    await page.getByRole("button", { name: "Duplicate", exact: true }).click();
    await expect(page.getByTestId("node-count")).toHaveText("5");
    await expect(page.getByTestId("edge-count")).toHaveText("2");
    await expect(page.getByTestId("document-json")).toContainText("input-copy");
    await expect(page.getByTestId("document-json")).toContainText("transform-copy");

    await page.getByRole("button", { name: "Copy", exact: true }).click();
    await page.getByRole("button", { name: "Paste", exact: true }).click();
    await expect(page.getByTestId("node-count")).toHaveText("7");
    await expect(page.getByTestId("edge-count")).toHaveText("3");

    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByTestId("node-count")).toHaveText("5");
    await expect(page.getByTestId("edge-count")).toHaveText("2");
  });

  test("filters, creates and collapses a node, then groups and restores a connected selection", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);
    const original = await readDocument(page);
    const palette = page.getByRole("region", { name: "Node palette", exact: true });
    const search = page.getByLabel("Search node palette");
    await search.fill("missing-template-xyz");
    await expect(palette.getByRole("button", { name: /Decision/ })).toHaveCount(0);
    await search.fill("decision");
    await expect(palette.getByRole("button", { name: /Webhook/ })).toHaveCount(0);
    await palette.getByRole("button", { name: /Decision/ }).click();
    await expectNodeCount(page, 4);
    await page.getByRole("button", { name: "Hide Node palette", exact: true }).click();
    const node = (id: string) =>
      page.locator(`[data-slot="workflow-builder-node"][data-node-id="${id}"]`);
    const created = node("decision");
    await created.getByRole("button", { name: "Minimize Decision" }).click();
    await expect(created.locator('[data-slot="workflow-node"]')).toHaveAttribute(
      "data-minimized",
      "true",
    );
    await expect(created.locator('[data-slot="graph-port-bundle"]')).toBeVisible();
    await created.getByRole("button", { name: "Expand Decision" }).click();
    await expect(created.locator('[data-slot="graph-port-bundle"]')).toHaveCount(0);
    const title = (id: string) => node(id).locator('[data-slot="workflow-node-select"]');
    await title("input").click();
    await title("transform").click({ modifiers: ["Shift"] });
    await expect(page.getByTestId("selection-count").first()).toHaveText("2 selected");
    await page.keyboard.press("ControlOrMeta+g");
    await expect
      .poll(async () => (await readDocument(page)).groups?.[0]?.nodeIds.slice().sort())
      .toEqual(["input", "transform"]);
    // GraphCanvas owns the group frame and its collapse toggle (#298).
    const group = page.locator('[data-slot="workflow-builder-group"]');
    await page.getByRole("button", { name: "Fit view", exact: true }).click();
    await page.getByRole("button", { name: /^Collapse Group \d+$/ }).click();
    await expect(group).toHaveAttribute("data-collapsed", "true");
    await expect(node("input")).toHaveCount(0);
    await expect(node("transform")).toHaveCount(0);
    await expect(title("decision")).toBeVisible();
    await page.getByRole("button", { name: /^Expand Group \d+$/ }).click();
    await page.keyboard.press("ControlOrMeta+Shift+g");
    await expect(group).toHaveCount(0);
    await expect.poll(async () => (await readDocument(page)).groups).toBeUndefined();
    await expect(title("transform")).toBeVisible();
    expect((await readDocument(page)).edges).toEqual(original.edges);
  });

  test("groups, moves, minimizes, expands, and ungroups nodes", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);
    await page.getByRole("button", { name: "Hide Node palette", exact: true }).click();

    await selectNode(page, "Input");
    await addNodeToSelection(page, "Transform");
    await pressShortcut(page, "Mod+G");
    await expect(
      page.locator('[data-slot="workflow-builder-group"][data-group-id="group-1"]'),
    ).toBeVisible();
    await expect(page.getByTestId("selection-count").first()).toHaveText("1 selected");

    const beforeMove = await readDocument(page);
    const beforeInput = beforeMove.nodes.find((node) => node.id === "input")!;
    const beforeTransform = beforeMove.nodes.find((node) => node.id === "transform")!;
    // GraphCanvas's own frame drag moves every member (#298): there is no workflow drag handle.
    await page.getByRole("button", { name: "Fit view", exact: true }).click();
    const groupFrame = page.locator(
      '[data-slot="workflow-builder-group"][data-group-id="group-1"]',
    );
    const frameBox = (await groupFrame.boundingBox())!;
    await page.mouse.move(frameBox.x + frameBox.width - 6, frameBox.y + frameBox.height - 6);
    await page.mouse.down();
    await page.mouse.move(frameBox.x + frameBox.width + 44, frameBox.y + frameBox.height + 24, {
      steps: 8,
    });
    await page.mouse.up();

    // The document reaches the fixture's JSON through the editor's library update, a few renders later.
    await expect
      .poll(async () => (await readDocument(page)).nodes.find((node) => node.id === "input")!.x)
      .not.toBe(beforeInput.x);
    const afterMove = await readDocument(page);
    const afterInput = afterMove.nodes.find((node) => node.id === "input")!;
    const afterTransform = afterMove.nodes.find((node) => node.id === "transform")!;
    expect(afterInput.x - beforeInput.x).toBe(afterTransform.x - beforeTransform.x);
    expect(afterInput.y - beforeInput.y).toBe(afterTransform.y - beforeTransform.y);
    expect(afterInput.x).not.toBe(beforeInput.x);

    await page.getByRole("button", { name: "Collapse Group 1", exact: true }).click();
    await expect(groupFrame).toHaveAttribute("data-collapsed", "true");
    await expect(
      page.locator('[data-slot="workflow-builder-node"][data-node-id="input"]'),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "Expand Group 1", exact: true }).click();
    await expect(groupFrame).not.toHaveAttribute("data-collapsed", "true");

    await pressShortcut(page, "Shift+Mod+G");
    await expect(groupFrame).toHaveCount(0);
    expect((await readDocument(page)).groups).toBeUndefined();
  });

  test("uses keyboard shortcuts for duplicate, clipboard, escape, and delete", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    await selectNode(page, "Input");
    await addNodeToSelection(page, "Transform");
    await expect(page.getByTestId("selection-count").first()).toHaveText("2 selected");

    await pressShortcut(page, "Mod+D");
    await expectNodeCount(page, 5);
    await expectEdgeCount(page, 2);
    await expect(page.getByTestId("document-json")).toContainText("input-copy");

    await pressShortcut(page, "Mod+C");
    await pressShortcut(page, "Mod+V");
    await expectNodeCount(page, 7);
    await expectEdgeCount(page, 3);

    await page.keyboard.press("Delete");
    await expectNodeCount(page, 5);
    await expectEdgeCount(page, 2);

    await selectNodeById(page, "input");
    await expect(page.getByTestId("selected-node-id")).toHaveText('"input"');
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("selection-count").first()).toHaveText("0 selected");
    expect(await readSelection(page)).toBeNull();
  });

  test("does not run graph shortcuts while editing inspector fields", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);
    await selectNode(page, "Input");

    await page.getByText("Node details", { exact: true }).click();
    const labelInput = page.locator('input[aria-label="Label"]:visible').first();
    await labelInput.focus();
    await page.keyboard.press("Backspace");
    await pressShortcut(page, "Mod+D");

    await expectNodeCount(page, 3);
    await expectEdgeCount(page, 1);
    await expect(page.getByTestId("selected-node-id")).toHaveText('"input"');
  });

  test("clears selection from the canvas background and marquee-selects nodes", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    await selectNode(page, "Input");
    await expect(page.getByTestId("selected-node-id")).toHaveText('"input"');
    await page
      .locator('[data-slot="workflow-builder-surface"]:visible')
      .first()
      .click({ position: { x: 420, y: 420 } });
    await expect(page.getByTestId("selection-count").first()).toHaveText("0 selected");

    await page.evaluate(() => window.scrollTo(0, 0));

    const input = page
      .locator('[data-slot="workflow-builder-node"][data-node-id="input"]:visible')
      .first();
    const transform = page
      .locator('[data-slot="workflow-builder-node"][data-node-id="transform"]:visible')
      .first();
    const inputBox = await input.boundingBox();
    const transformBox = await transform.boundingBox();
    const surfaceBox = await page
      .locator('[data-slot="workflow-builder-surface"]:visible')
      .first()
      .boundingBox();
    expect(inputBox).not.toBeNull();
    expect(transformBox).not.toBeNull();
    expect(surfaceBox).not.toBeNull();

    const startX =
      Math.max(inputBox!.x + inputBox!.width, transformBox!.x + transformBox!.width) + 16;
    const startY =
      Math.max(inputBox!.y + inputBox!.height, transformBox!.y + transformBox!.height) + 16;
    const endX = Math.max(surfaceBox!.x + 4, Math.min(inputBox!.x, transformBox!.x) - 8);
    const endY = Math.max(surfaceBox!.y + 4, Math.min(inputBox!.y, transformBox!.y) - 8);
    expect(startX).toBeLessThan(surfaceBox!.x + surfaceBox!.width);
    expect(startY).toBeLessThan(surfaceBox!.y + surfaceBox!.height);

    const viewportBeforeMarquee = (await readDocument(page)).viewport ?? { x: 0, y: 0, zoom: 1 };
    await page.keyboard.down("Shift");
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 4 });

    await expect(page.locator('[data-slot="workflow-builder-marquee"]:visible')).toHaveCount(1);
    await expect(page.locator('[data-testid="selection-marquee"]:visible')).toHaveCount(0);
    expect((await readDocument(page)).viewport ?? { x: 0, y: 0, zoom: 1 }).toEqual(
      viewportBeforeMarquee,
    );

    await page.mouse.up();
    await page.keyboard.up("Shift");

    await expect(page.locator('[data-slot="workflow-builder-marquee"]:visible')).toHaveCount(0);
    await expect(input).toHaveAttribute("data-selected", "true");
    await expect(transform).toHaveAttribute("data-selected", "true");
  });

  test("selects edges, edits edge status, and deletes only the selected edge", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    await page.getByRole("button", { name: "Hide Node palette", exact: true }).click();
    await selectEdge(page, "input-transform");
    await expect(page.getByTestId("selected-edge-id")).toHaveText('"input-transform"');
    await expect(
      page.getByRole("heading", { name: "Workflow edge" }).filter({ visible: true }),
    ).toBeVisible();

    await page.locator('input[aria-label="Status"]:visible').fill("success");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByTestId("document-json")).toContainText('"status":"success"');

    await page.keyboard.press("Delete");
    await expectNodeCount(page, 3);
    await expectEdgeCount(page, 0);
  });

  test("arranges all nodes and selected nodes", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);
    await selectNode(page, "Input");
    await addNodeToSelection(page, "Transform");

    await page.getByRole("button", { name: "Arrange selection", exact: true }).click();
    const selectionLayout = await readDocument(page);
    const selectedInput = selectionLayout.nodes.find((node) => node.id === "input")!;
    const selectedTransform = selectionLayout.nodes.find((node) => node.id === "transform")!;
    const selectedOutput = selectionLayout.nodes.find((node) => node.id === "output")!;
    expect(selectedTransform.x).toBeGreaterThan(selectedInput.x);
    expect(selectedOutput).toEqual(expect.objectContaining({ x: 560, y: 0 }));

    await page.getByRole("button", { name: "Arrange all", exact: true }).click();
    const fullLayout = await readDocument(page);
    const input = fullLayout.nodes.find((node) => node.id === "input")!;
    const transform = fullLayout.nodes.find((node) => node.id === "transform")!;
    expect(transform.x).toBeGreaterThan(input.x);
  });

  test("zooms the workflow canvas with control wheel", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    const surface = page.locator('[data-slot="workflow-builder-surface"]:visible').first();
    const surfaceBox = await surface.boundingBox();
    expect(surfaceBox).not.toBeNull();

    await page.mouse.move(surfaceBox!.x + surfaceBox!.width / 2, surfaceBox!.y + 160);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -320);
    await page.keyboard.up("Control");

    await expect
      .poll(async () => (await readDocument(page)).viewport?.zoom ?? 1)
      .toBeGreaterThan(1);
  });

  test("pans the workflow canvas with drag and wheel", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    const surface = page.locator('[data-slot="workflow-builder-surface"]:visible').first();
    const surfaceBox = await surface.boundingBox();
    expect(surfaceBox).not.toBeNull();

    const beforeDrag = (await readDocument(page)).viewport ?? { x: 0, y: 0, zoom: 1 };
    // Start below the nodes and stay inside the browser viewport for the whole drag.
    await page.mouse.move(surfaceBox!.x + surfaceBox!.width / 2, surfaceBox!.y + 220);
    await page.mouse.down();
    await page.mouse.move(surfaceBox!.x + surfaceBox!.width / 2 + 90, surfaceBox!.y + 280, {
      steps: 6,
    });
    await page.mouse.up();

    await expect
      .poll(async () => ((await readDocument(page)).viewport ?? { x: 0, y: 0, zoom: 1 }).x)
      .toBeGreaterThan(beforeDrag.x + 60);
    await expect
      .poll(async () => ((await readDocument(page)).viewport ?? { x: 0, y: 0, zoom: 1 }).y)
      .toBeGreaterThan(beforeDrag.y + 40);
    const afterDrag = (await readDocument(page)).viewport ?? { x: 0, y: 0, zoom: 1 };

    await page.mouse.move(surfaceBox!.x + surfaceBox!.width / 2, surfaceBox!.y + 220);
    await page.mouse.wheel(0, 120);
    await expect
      .poll(async () => ((await readDocument(page)).viewport ?? { x: 0, y: 0, zoom: 1 }).x)
      .toBeLessThan(afterDrag.x);
    const afterHorizontalWheel = (await readDocument(page)).viewport ?? { x: 0, y: 0, zoom: 1 };

    await page.keyboard.down("Shift");
    await page.mouse.wheel(0, 140);
    await page.keyboard.up("Shift");
    await expect
      .poll(async () => ((await readDocument(page)).viewport ?? { x: 0, y: 0, zoom: 1 }).y)
      .toBeLessThan(afterHorizontalWheel.y);
    const afterVerticalWheel = (await readDocument(page)).viewport ?? { x: 0, y: 0, zoom: 1 };
    expect(afterVerticalWheel.x).toBe(afterHorizontalWheel.x);

    await page.evaluate(() => {
      document.body.style.minHeight = "3000px";
      window.scrollTo(0, 180);
    });
    await expect.poll(async () => page.evaluate(() => window.scrollY)).toBe(180);
    const scrolledSurfaceBox = await surface.boundingBox();
    expect(scrolledSurfaceBox).not.toBeNull();

    await page.mouse.move(scrolledSurfaceBox!.x + scrolledSurfaceBox!.width / 2, 420);
    await page.mouse.wheel(0, 160);
    await expect.poll(async () => page.evaluate(() => window.scrollY)).toBe(180);
  });

  test("creates a valid edge through port interactions", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    await clickPort(page, "Start Input Out");
    await clickPort(page, "Connect to Output In");

    await expect(page.getByTestId("edge-count")).toHaveText("2");
    await expect(page.getByTestId("summary-json")).toContainText("input:out->output:in");

    const document = await readDocument(page);
    expect(document.edges).toContainEqual(
      expect.objectContaining({
        id: "input:out->output:in",
        sourceNodeId: "input",
        sourcePortId: "out",
        targetNodeId: "output",
        targetPortId: "in",
      }),
    );
  });

  test("creates an edge from an output context menu", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    await page.getByRole("button", { name: "Float node palette" }).click();
    // The floating node palette covers the Input node on desktop: a right-click there belongs to the
    // palette and opens no menu for the port underneath.
    await rightClickPortCenter(page, "input", "output", "out");
    await expect(page.locator("[data-slot='workflow-port-connection-menu']")).toHaveCount(0);

    await rightClickPort(page, "transform", "output", "out");
    await expect(page.getByRole("menu", { name: /Possible inputs/ })).toBeVisible();
    await page.getByRole("menuitem", { name: "Output In", exact: true }).click();

    await expectEdgeCount(page, 2);
    await expect(page.getByTestId("summary-json")).toContainText("transform:out->output:in");
  });

  test("creates an edge from an input context menu", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    await rightClickPort(page, "output", "input", "in");
    await expect(page.getByRole("menu", { name: /Possible outputs/ })).toBeVisible();
    await page.getByRole("menuitem", { name: "Transform Out", exact: true }).click();

    await expectEdgeCount(page, 2);
    await expect(page.getByTestId("summary-json")).toContainText("transform:out->output:in");
  });

  test("snaps compatible ports together while dragging nodes", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    const inputBox = await page
      .locator('[data-slot="workflow-builder-node"][data-node-id="input"]:visible')
      .first()
      .boundingBox();
    const outputBox = await page
      .locator('[data-slot="workflow-builder-node"][data-node-id="output"]:visible')
      .first()
      .boundingBox();
    expect(inputBox).not.toBeNull();
    expect(outputBox).not.toBeNull();

    const targetLeft = inputBox!.x + inputBox!.width + 20;
    await page.mouse.move(outputBox!.x + outputBox!.width / 2, outputBox!.y + 24);
    await page.mouse.down();
    await page.mouse.move(targetLeft + outputBox!.width / 2, inputBox!.y + 24, { steps: 8 });
    await page.mouse.up();

    await expect(page.getByTestId("edge-count")).toHaveText("2");
    await expect(page.getByTestId("summary-json")).toContainText("input:out->output:in");

    const document = await readDocument(page);
    const output = document.nodes.find((node) => node.id === "output");
    expect(output?.y).toBe(0);
    expect(output?.x).toBeLessThan(560);
    expect(output?.x).toBeGreaterThanOrEqual(inputBox!.width);
    expect(document.edges).toContainEqual(
      expect.objectContaining({
        sourceNodeId: "input",
        sourcePortId: "out",
        targetNodeId: "output",
        targetPortId: "in",
      }),
    );
  });

  test("ignores duplicate connection attempts without changing selection or edge count", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);
    await selectNode(page, "Input");

    await clickPort(page, "Start Input Out");
    await clickPort(page, "Connect to Transform In");

    await expectEdgeCount(page, 1);
    await expect(page.getByTestId("selected-node-id")).toHaveText('"input"');
  });

  test("blocks mutations in read-only mode", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo, { readonly: "1" });
    await selectNode(page, "Input");

    await expect(page.getByRole("button", { name: /Decision/ }).first()).toBeDisabled();
    await expect(page.getByRole("button", { name: "Duplicate", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeDisabled();
    await page.getByText("Node details", { exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Label" }).first()).toBeDisabled();

    await page.getByRole("button", { name: "Start Input Out" }).first().click({ force: true });
    await expect(page.getByTestId("node-count")).toHaveText("3");
    await expect(page.getByTestId("edge-count")).toHaveText("1");

    await page.keyboard.press("Delete");
    await pressShortcut(page, "Mod+D");
    await pressShortcut(page, "Mod+V");
    await expectNodeCount(page, 3);
    await expectEdgeCount(page, 1);

    await expect(page.getByRole("button", { name: "Export JSON" })).toBeEnabled();
  });

  test("creates, renames, duplicates, deletes, and persists documents", async ({
    page,
  }, testInfo) => {
    const storageKey = workflowEditorStorageKey(testInfo);
    await gotoWorkflowEditor(page, testInfo);

    await page.getByRole("button", { name: "New" }).click();
    await expect(page.getByTestId("document-count")).toHaveText("2");
    await expect(page.getByTestId("node-count")).toHaveText("0");

    await page.getByRole("textbox", { name: "Document name" }).fill("Scratch Flow");
    await page.getByRole("button", { name: "Rename" }).click();
    await expect(page.getByTestId("active-document-name")).toHaveText("Scratch Flow");

    await page.getByRole("button", { name: "Duplicate document" }).click();
    await expect(page.getByTestId("document-count")).toHaveText("3");
    await expect(page.getByTestId("active-document-name")).toHaveText("Scratch Flow Copy");

    await page.getByRole("button", { name: "Delete document" }).click();
    await expect(page.getByTestId("document-count")).toHaveText("2");
    await page.waitForFunction(
      (key) => window.localStorage.getItem(key)?.includes("Scratch Flow"),
      storageKey,
    );

    await page.reload();
    await expect(page.getByTestId("document-count")).toHaveText("2");
    await expect(page.getByTestId("library-json")).toContainText("Scratch Flow");
  });

  test("saves and restores explicit versions", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    await page.getByRole("button", { name: "Save version" }).click();
    await expect(page.getByTestId("version-count")).toHaveText("1");

    await page
      .getByRole("button", { name: /Decision/ })
      .first()
      .click();
    await expect(page.getByTestId("node-count")).toHaveText("4");

    await page.getByRole("button", { name: "Restore version" }).click();
    // Nothing changes until the restore is confirmed.
    await expect(page.getByTestId("node-count")).toHaveText("4");
    await page.getByRole("button", { name: "Confirm restore" }).click();
    await expect(page.getByTestId("node-count")).toHaveText("3");
    await expect(page.getByTestId("document-json")).not.toContainText('"id":"decision"');

    // The restore is one undoable edit.
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.getByTestId("node-count")).toHaveText("4");
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    await expect(page.getByTestId("node-count")).toHaveText("3");
    await expect(page.getByTestId("document-json")).not.toContainText('"id":"decision"');
  });

  test("compares a saved version with the draft and restores it from the comparison", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);
    await page.getByRole("button", { name: "Save version" }).click();
    await page
      .getByRole("button", { name: /Decision/ })
      .first()
      .click();
    await expect(page.getByTestId("node-count")).toHaveText("4");

    await page.getByRole("button", { name: "Compare", exact: true }).click();
    const comparison = page.getByRole("region", { name: "Version comparison" });
    await expect(comparison.getByTestId("version-comparison-summary")).toHaveText(
      "1 added · 0 removed · 0 changed · 0 moved",
    );
    await page.getByRole("button", { name: "Highlight changes on canvas" }).click();
    await expect(page.getByTestId("selection-json")).toContainText('"id":"decision"');

    await comparison.getByRole("button", { name: "Restore compared version" }).click();
    await page.getByRole("button", { name: "Confirm restore" }).click();
    await expect(page.getByTestId("node-count")).toHaveText("3");
    await expect(comparison.getByText("No differences.")).toBeVisible();
    await page.getByRole("button", { name: "Close comparison" }).click();
    await expect(comparison).toHaveCount(0);
  });

  test("undoes and redoes document edits", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    await page
      .getByRole("button", { name: /Decision/ })
      .first()
      .click();
    await expect(page.getByTestId("node-count")).toHaveText("4");

    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.getByTestId("node-count")).toHaveText("3");

    await page.getByRole("button", { name: "Redo", exact: true }).click();
    await expect(page.getByTestId("node-count")).toHaveText("4");
  });

  test("exports and imports workflow JSON files", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export JSON" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/demo-workflow\.json$/);

    await page.locator('input[aria-label="Import workflow JSON"]').setInputFiles({
      name: "imported-workflow.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          format: "@moritzbrantner/workflow-editor/document",
          version: 1,
          exportedAt: "2026-05-26T00:00:00.000Z",
          documentName: "Imported Flow",
          document: {
            nodes: [{ id: "imported", label: "Imported", x: 0, y: 0 }],
            edges: [],
          },
        }),
      ),
    });

    await expect(page.getByTestId("active-document-name")).toHaveText("Imported Flow");
    await expect(page.getByTestId("node-count")).toHaveText("1");
  });

  test("keeps the active document when importing invalid JSON", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    await page.locator('input[aria-label="Import workflow JSON"]').setInputFiles({
      name: "invalid-workflow.json",
      mimeType: "application/json",
      buffer: Buffer.from("{"),
    });

    await expect(page.getByTestId("save-state")).toHaveText("Save error");
    await expect(page.getByTestId("active-document-name")).toHaveText("Demo Workflow");
    await expectNodeCount(page, 3);
    await expectEdgeCount(page, 1);
  });

  test("creates a nested workflow, opens it in its own tab, and returns to the parent", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);
    await selectNode(page, "Input");
    await clickAction(page, "Create nested workflow");

    await expect(page.getByTestId("document-count")).toHaveText("2");
    await expect(page.getByTestId("node-count")).toHaveText("0");
    await expect(page.getByTestId("active-document-name")).toHaveText("Input Workflow");
    await expect(page.getByTestId("document-path-json")).toContainText("demo-workflow");

    await expect(page.getByRole("button", { name: "Switch to Input Workflow" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await page.getByRole("button", { name: /^Open parent workflow/ }).click();
    await expect(page.getByTestId("active-document-name")).toHaveText("Demo Workflow");
    await expect(page.getByTestId("node-count")).toHaveText("3");
    await expect(page.getByTestId("document-json")).toContainText('"workflowRef"');

    // Both documents stay open as tabs; switching keeps each document's draft (#100).
    await page.getByRole("button", { name: "Switch to Input Workflow" }).click();
    await expect(page.getByTestId("active-document-name")).toHaveText("Input Workflow");
    await page.getByRole("button", { name: "Switch to Demo Workflow" }).click();
    await expect(page.getByTestId("node-count")).toHaveText("3");

    // Tabs survive a reload.
    await page.reload();
    await expect(page.getByRole("button", { name: "Switch to Input Workflow" })).toBeVisible();
    await page.getByRole("button", { name: "Close Input Workflow" }).click();
    await expect(page.getByRole("button", { name: /^Switch to / })).toHaveCount(1);
  });

  test("assigns an existing workflow reference and drills into it", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    await page.getByRole("button", { name: "New" }).click();
    await page.getByRole("textbox", { name: "Document name" }).fill("Child Flow");
    await page.getByRole("button", { name: "Rename" }).click();
    await page.getByLabel("Workflow document").first().selectOption({ label: "Demo Workflow" });
    await selectNode(page, "Input");
    await selectInspectorWorkflowReference(page, "Child Flow");
    await clickAction(page, "Apply");
    await clickAction(page, "Open workflow");

    await expect(page.getByTestId("active-document-name")).toHaveText("Child Flow");
    await expect(page.getByTestId("node-count")).toHaveText("0");
  });

  test("allows self-references until the nested workflow depth cap", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo, { maxDepth: "2" });
    await selectNode(page, "Input");
    await selectInspectorWorkflowReference(page, "Demo Workflow");
    await clickAction(page, "Apply");
    await clickAction(page, "Open workflow");

    await expect(page.getByTestId("active-document-name")).toHaveText("Demo Workflow");
    await expect(page.getByTestId("document-path-json")).toContainText("demo-workflow");
    await selectNode(page, "Input");
    await expect(page.getByRole("button", { name: "Open workflow" }).first()).toBeDisabled();
  });

  test("preserves and surfaces missing workflow references", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);
    await selectNode(page, "Input");
    await clickAction(page, "Create nested workflow");
    await expect(page.getByTestId("active-document-name")).toHaveText("Input Workflow");

    await page.getByRole("button", { name: "Delete document" }).click();
    await expect(page.getByTestId("active-document-name")).toHaveText("Demo Workflow");

    await selectNode(page, "Input");
    await expect(page.getByTestId("document-json")).toContainText('"workflowRef"');
    await expect(
      page.getByText(/Missing workflow document/).filter({ visible: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Open workflow" }).filter({ visible: true }).first(),
    ).toBeDisabled();
  });

  test("recovers from corrupt localStorage", async ({ page }, testInfo) => {
    const storageKey = workflowEditorStorageKey(testInfo);
    await page.addInitScript((key) => {
      window.localStorage.setItem(key, "{");
    }, storageKey);
    const searchParams = new URLSearchParams({ storageKey });
    await page.goto(`/?${searchParams}`);

    await expect(
      page
        .locator('[data-workflow-pane="inspector"]')
        .getByRole("heading", { name: "Input", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByTestId("document-count")).toHaveText("1");
    await expect(page.getByTestId("node-count")).toHaveText("3");
  });
});

test.describe("WorkflowWorkbench accessibility and responsive smoke", () => {
  test("passes automated accessibility checks in the initial and inspector states", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);
    await expectNoAxeViolations(page);

    await selectNode(page, "Input");
    await showInspector(page);
    await expect(
      page
        .locator('[data-workflow-pane="inspector"]')
        .getByRole("heading", { name: "Input", exact: true }),
    ).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test("activates node creation from keyboard focus", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);
    const decisionButton = page.getByRole("button", { name: /Decision/ }).first();
    await decisionButton.focus();
    await page.keyboard.press("Enter");

    await expect(page.getByTestId("node-count")).toHaveText("4");
    await expect(page.getByTestId("selection-json")).toContainText('"id":"decision"');
  });

  test("supports keyboard node selection, actions, escape, and deletion", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    const inputButton = page
      .locator(
        '[data-slot="workflow-builder-node"][data-node-id="input"] [data-slot="workflow-node-select"][aria-label="Input"]:visible',
      )
      .first();
    await inputButton.focus();
    await page.keyboard.press("Enter");

    await expect(page.getByTestId("selection-json")).toContainText('"id":"input"');

    const actionButton = page.getByRole("button", { name: "Open Input menu", exact: true });
    await actionButton.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menu")).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toBeHidden();

    // Rename from the node menu by keyboard: the field replaces the title in place (#46).
    await actionButton.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Rename" })).toBeFocused();
    await page.keyboard.press("Enter");
    const inlineName = page.getByLabel("Input node name");
    await expect(inlineName).toBeFocused();
    await expect(
      page.locator('[data-node-id="input"] [data-slot="graph-node-title"] input'),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(inlineName).toBeHidden();

    await page.getByRole("button", { name: "Delete", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expectNodeCount(page, 2);
    await expectEdgeCount(page, 0);
  });

  test("creates edges from focused ports", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    const sourcePort = page.getByRole("button", { name: "Start Input Out", exact: true }).first();
    await sourcePort.focus();
    await page.keyboard.press("Enter");

    const targetPort = page.getByRole("button", { name: "Connect to Output In", exact: true });
    await expect(targetPort).toBeVisible();
    await targetPort.focus();
    await page.keyboard.press("Space");

    await expectEdgeCount(page, 2);
    await expect(page.getByTestId("summary-json")).toContainText("input:out->output:in");
  });

  test("completes a pointer-free authoring flow with live announcements", async ({
    page,
    isMobile,
  }, testInfo) => {
    test.skip(isMobile, "Desktop keyboard flow");
    await gotoWorkflowEditor(page, testInfo);
    const announcer = page.locator('[data-slot="workflow-workbench-announcer"]');

    await page.getByLabel("Search node palette").focus();
    await page.keyboard.type("Decision");
    await page
      .getByRole("button", { name: /Decision/ })
      .first()
      .focus();
    await page.keyboard.press("Enter");
    await expectNodeCount(page, 4);
    await expect(announcer).toHaveText("Added node Decision.");

    await page.getByRole("button", { name: "Start Input Out", exact: true }).first().focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Connect to Output In", exact: true }).focus();
    await page.keyboard.press("Space");
    await expectEdgeCount(page, 2);
    await expect(announcer).toHaveText("Connected Input Out to Output In.");

    const decision = page
      .locator(
        '[data-slot="workflow-builder-node"][data-node-id="decision"] [data-slot="workflow-node-select"]:visible',
      )
      .first();
    await decision.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("selection-json")).toContainText('"id":"decision"');

    // Keyboard moves come from graph-editor: Shift+Arrow is a coarse step, Alt+Shift+Arrow fine.
    const decisionX = async () =>
      (await readDocument(page)).nodes.find((node) => node.id === "decision")!.x;
    const startX = await decisionX();
    await page.keyboard.press("Shift+ArrowRight");
    await expect.poll(decisionX).toBeGreaterThan(startX);
    const coarseX = await decisionX();
    await page.keyboard.press("Alt+Shift+ArrowLeft");
    await expect.poll(decisionX).toBeLessThan(coarseX);
    expect(coarseX - (await decisionX())).toBeLessThan(coarseX - startX);

    await page.keyboard.press("Delete");
    await expectNodeCount(page, 3);
    await expect(announcer).toHaveText("Removed node Decision.");
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.getAttribute("data-slot")))
      .toBe("workflow-builder-surface");

    await pressShortcut(page, "Mod+Z");
    await expectNodeCount(page, 4);
    await expect(announcer).toHaveText("Added node Decision.");

    // Compose and restore by keyboard (#18): toolbar Compose, then the node menu's Restore.
    await pressShortcut(page, "Mod+A");
    const compose = page.getByRole("button", { name: "Compose", exact: true });
    await compose.focus();
    await page.keyboard.press("Enter");
    await expectNodeCount(page, 1);
    await expect(compose).toBeFocused();
    const composedMenu = page.locator('[data-slot="workflow-node-menu-trigger"]:visible').first();
    await composedMenu.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Restore composition" }).focus();
    await page.keyboard.press("Enter");
    await expectNodeCount(page, 4);
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.getAttribute("data-slot")))
      .toBe("workflow-builder-surface");

    await pressShortcut(page, "Mod+A");
    await pressShortcut(page, "Mod+G");
    await expect(announcer).toHaveText(/^Grouped 4 nodes as /);
  });

  test("passes automated accessibility checks in read-only mode", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo, { readonly: "1" });
    await selectNode(page, "Input");
    await expectNoAxeViolations(page);
  });

  test("keeps keyboard shortcuts blocked in read-only mode", async ({ page }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo, { readonly: "1" });
    await selectNode(page, "Input");

    await page.keyboard.press("Delete");
    await pressShortcut(page, "Mod+D");
    await pressShortcut(page, "Mod+V");

    await expectNodeCount(page, 3);
    await expectEdgeCount(page, 1);
    await expect(page.getByTestId("selection-json")).toContainText('"id":"input"');
  });

  test("passes automated accessibility checks in empty palette and edge states", async ({
    page,
  }, testInfo) => {
    await gotoWorkflowEditor(page, testInfo);

    await selectEdge(page, "input-transform");
    await showInspector(page);
    await expect(page.getByRole("heading", { name: "Workflow edge" })).toBeVisible();
    await expectNoAxeViolations(page);

    await page.getByLabel("Search node palette").fill("not-a-template");
    await expect(page.getByText("No matching node templates")).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test("loads and edits on a mobile viewport", async ({ page, isMobile }, testInfo) => {
    test.skip(!isMobile, "Mobile smoke coverage");
    await gotoWorkflowEditor(page, testInfo);

    await expect(page.getByTestId("document-count")).toHaveText("1");
    await expect(page.getByTestId("node-count")).toHaveText("3");
    await page
      .getByRole("button", { name: /Decision/ })
      .first()
      // The desktop-shaped fixture overlaps its toolbars on a phone, like the clicks below.
      .click({ force: true });

    await expect(page.getByTestId("node-count")).toHaveText("4");

    await selectNode(page, "Input");
    await showInspector(page);
    await expect(
      page
        .locator('[data-workflow-pane="inspector"]')
        .getByRole("heading", { name: "Input", exact: true }),
    ).toBeVisible();
    await page.getByText("Node details", { exact: true }).click();
    await page.locator('input[aria-label="Label"]:visible').fill("Mobile Input");
    await page
      .getByRole("button", { name: "Apply" })
      .filter({ visible: true })
      .first()
      .click({ force: true });
    await expect(
      page.locator('[data-slot="workflow-node-select"][aria-label="Mobile Input"]:visible'),
    ).toBeVisible();

    await page
      .getByRole("button", { name: "Duplicate", exact: true })
      .filter({ visible: true })
      .first()
      .click({ force: true });
    await expect(page.getByTestId("node-count")).toHaveText("5");
    await page
      .getByRole("button", { name: "Delete", exact: true })
      .filter({ visible: true })
      .first()
      .click({ force: true });
    await expect(page.getByTestId("node-count")).toHaveText("4");
    await expectNoAxeViolations(page);
  });
});
