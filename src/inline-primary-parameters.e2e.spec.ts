import path from "node:path";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { readWorkbenchUrl } from "../test-environment";

// Acceptance for #259 in the Pages workbench (Lead Intake Automation): the host designates
// primary fields (`inlinePort`), so common edits happen on the node — Score lead's "Qualified at"
// number with its unit and Qualification rule's "Strict" boolean — while advanced settings
// (a bounded fraction with a slider, a signed offset) stay in the contextual inspector. Both
// editors write the same document value, each commit is one undo step, a press on a node control
// never drags the node, collapsing keeps every value and connection, and a reload and the compiler
// keep the edited values.

const workbench = readWorkbenchUrl(process.env);
const storageKey = "moritzbrantner.workflow-editor.examples.v1";
const reviewDir = path.join(process.cwd(), "docs/review/259-primary-parameters");

type StoredNode = {
  id: string;
  x: number;
  y: number;
  minimized?: boolean;
  data?: Record<string, unknown>;
};

async function storedLeadIntake(page: Page) {
  return page.evaluate((key) => {
    const library = JSON.parse(window.localStorage.getItem(key) ?? "null");
    return library?.documents.find((entry: { id: string }) => entry.id === "lead-intake")
      ?.document as { nodes: StoredNode[]; edges: unknown[] } | undefined;
  }, storageKey);
}

async function storedNode(page: Page, id: string) {
  return (await storedLeadIntake(page))?.nodes.find((node) => node.id === id);
}

const nodeLocator = (page: Page, id: string) =>
  page.locator(`[data-slot="workflow-builder-node"][data-node-id="${id}"]:visible`).first();

async function openLeadIntake(page: Page) {
  const leadIntake = page.getByRole("button", { name: "Lead Intake Automation", exact: true });
  const anyTitle = page.locator('button[aria-haspopup="dialog"]').first();
  await expect(anyTitle).toBeVisible();
  if (!(await leadIntake.isVisible())) {
    await anyTitle.click();
    await page.getByLabel("Workflow document", { exact: true }).selectOption("lead-intake");
    await page.keyboard.press("Escape");
  }
  await expect(leadIntake).toBeVisible();
}

async function selectNode(page: Page, label: string) {
  await page
    .locator(`[data-slot="workflow-node-select"][aria-label="${label}"]:visible`)
    .first()
    .evaluate((element) => (element as HTMLElement).click());
}

/** Fits the graph, then zooms in until nodes show their inline fields (semantic zoom, #298). */
async function fitViewAtFullDetail(page: Page) {
  await page.getByRole("button", { name: "Fit view", exact: true }).click();
  const surface = page.locator('[data-slot="workflow-builder-surface"]:visible').first();
  for (let step = 0; step < 5; step += 1) {
    // oxlint-disable-next-line no-await-in-loop -- one zoom step at a time.
    if ((await surface.getAttribute("data-detail-level")) === "full") return;
    // oxlint-disable-next-line no-await-in-loop -- one zoom step at a time.
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  }
  await expect(surface).toHaveAttribute("data-detail-level", "full");
}

/** Presses on a control and drags 90px as if dragging the node; the node must stay put. */
async function dragFrom(page: Page, control: Locator) {
  const box = (await control.boundingBox())!;
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 90, start.y + 40, { steps: 6 });
  await page.mouse.up();
}

test("edits primary parameters on the node and advanced ones in the inspector", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop node controls and inspector");
  await page.setViewportSize({ width: 1600, height: 940 });
  await page.goto(workbench);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await openLeadIntake(page);
  await selectNode(page, "Score lead");
  await fitViewAtFullDetail(page);

  const score = nodeLocator(page, "score");
  const qualification = nodeLocator(page, "qualification");
  const threshold = score.getByRole("spinbutton", { name: "Score lead · Qualified at" });
  const strict = qualification.getByRole("checkbox", { name: "Qualification rule · Strict" });
  const inspectorThreshold = page.getByRole("spinbutton", { name: "Qualified at", exact: true });
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const redo = page.getByRole("button", { name: "Redo", exact: true });
  const original = await storedLeadIntake(page);
  const position = (id: string) => {
    const node = original!.nodes.find((candidate) => candidate.id === id)!;
    return { x: node.x, y: node.y };
  };

  // The number keeps its unit on the node; the row hint names the port it covers.
  await expect(threshold).toHaveValue("70");
  await expect(threshold).toHaveAttribute("aria-valuetext", "70 pts");
  await expect(score.locator('[data-slot="workflow-inline-field"]')).toContainText("pts");
  await expect(score.locator('[data-slot="workflow-inline-field"]')).toHaveAttribute(
    "title",
    /Score output \(number\)/u,
  );

  // A press-and-drag that starts on a node control edits, it never drags the node.
  await dragFrom(page, threshold);
  await expect(threshold).toBeFocused();
  await page.keyboard.press("Escape");
  await dragFrom(page, strict);
  expect(await storedNode(page, "score")).toMatchObject(position("score"));
  expect(await storedNode(page, "qualification")).toMatchObject(position("qualification"));
  await expect(strict).toHaveAttribute("aria-checked", "false");

  // Exact keyboard entry on the node: one Enter is one commit, mirrored by the inspector. (A press
  // on a node control selects that node, as a press on its body does.)
  await selectNode(page, "Score lead");
  await threshold.fill("62.5");
  await threshold.press("Enter");
  await expect(inspectorThreshold).toHaveValue("62.5");
  await expect.poll(async () => (await storedNode(page, "score"))?.data?.threshold).toBe(62.5);

  // The boolean on the node commits immediately as one undo step.
  await expect(strict).toHaveAttribute("aria-checked", "false");
  await strict.click();
  await expect(strict).toHaveAttribute("aria-checked", "true");
  await expect.poll(async () => (await storedNode(page, "qualification"))?.data?.strict).toBe(true);
  await undo.click();
  await expect(strict).toHaveAttribute("aria-checked", "false");
  await redo.click();
  await expect(strict).toHaveAttribute("aria-checked", "true");

  // Advanced settings live in Score lead's inspector: a bounded fraction with a slider beside its
  // exact value, and a signed offset. One Apply is one undo step.
  await selectNode(page, "Score lead");
  const weight = page.getByRole("spinbutton", { name: "Engagement weight value", exact: true });
  const weightSlider = page.getByRole("slider", { name: "Engagement weight handle" });
  const offset = page.getByRole("spinbutton", { name: "Score offset", exact: true });
  const apply = page.getByRole("button", { name: "Apply" }).filter({ visible: true }).first();
  await expect(weight).toHaveValue("0.5");
  await weight.fill("0.37");
  await weight.press("Enter");
  // The typed value reaches the slider without being rounded to its 0.05 step.
  await expect(weightSlider).toHaveAttribute("aria-valuenow", "0.37");
  await weightSlider.focus();
  await page.keyboard.press("ArrowLeft");
  const coarse = Number(await weightSlider.getAttribute("aria-valuenow"));
  expect(coarse).toBeLessThan(0.37);
  await expect(weight).toHaveValue(String(coarse));
  await weight.fill("0.37");
  await weight.press("Enter");
  await expect(offset).toHaveAttribute("aria-valuemin", "-50");
  await offset.fill("-12.5");
  await offset.press("Enter");
  await expect(offset).toHaveAttribute("aria-valuetext", "-12.5 pts");
  // An unfinished draft is cancelled, never committed.
  await offset.fill("-");
  await offset.press("Escape");
  await expect(offset).toHaveValue("-12.5");
  await apply.click();
  await expect
    .poll(async () => (await storedNode(page, "score"))?.data)
    .toEqual({ threshold: 62.5, weights: { engagement: 0.37 }, offset: -12.5 });
  await undo.click();
  await expect
    .poll(async () => (await storedNode(page, "score"))?.data)
    .toEqual({ threshold: 62.5 });
  await expect(threshold).toHaveValue("62.5");
  await redo.click();
  await expect(offset).toHaveValue("-12.5");

  // Collapsing keeps values, connections and position; expanding shows the same field again.
  const edgesBefore = (await storedLeadIntake(page))!.edges;
  await score.getByRole("button", { name: "Minimize Score lead" }).click();
  await expect.poll(async () => (await storedNode(page, "score"))?.minimized).toBe(true);
  await expect(threshold).toBeHidden();
  await score.getByRole("button", { name: "Expand Score lead" }).click();
  await expect.poll(async () => (await storedNode(page, "score"))?.minimized).toBeFalsy();
  await expect(threshold).toHaveValue("62.5");
  const afterCollapse = await storedNode(page, "score");
  expect(afterCollapse).toMatchObject(position("score"));
  expect(afterCollapse?.data).toEqual({
    threshold: 62.5,
    weights: { engagement: 0.37 },
    offset: -12.5,
  });
  expect((await storedLeadIntake(page))!.edges).toEqual(edgesBefore);

  await expect(threshold).toBeInViewport();
  await expect(strict).toBeInViewport();
  await page.screenshot({ path: path.join(reviewDir, "chromium-node-and-inspector.png") });

  // A reload and the compiler keep the edited values.
  await page.reload();
  await expect(threshold).toHaveValue("62.5");
  await expect(strict).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Compile workflow", exact: true }).click();
  const contract = page.getByRole("region", { name: "Compiled contract" });
  await expect(contract).toContainText("62.5");
  await expect(contract).toContainText("-12.5");
  await expect(contract).toContainText('"strict": true');
});
