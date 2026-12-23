// Acceptance for #306 in the Pages editor: the workflow adopts graph-editor's align menu
// (graph-editor #217, #222), its group-menu seam (graph-editor #221) and canvas notes
// (graph-editor #218). Align and distribute is a contextual toolbar menu while two or more nodes or
// groups are selected, and one undo step per action. The group menu and its rename field are
// GraphCanvas's, with no local overlay. Notes are added, edited, found, undone and reopened from
// the saved library. Every journey runs by mouse on desktop and by touch on a phone. Fixture: the
// seeded Sales Data Pipeline.
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

import { readWorkbenchUrl } from "../test-environment";

const workbench = readWorkbenchUrl(process.env);
const storageKey = "moritzbrantner.workflow-editor.examples.v1";

type StoredNote = {
  id: string;
  text: string;
  x: number;
  y: number;
  attachedTo?: { type: "node" | "group"; id: string };
};
type StoredDocument = {
  nodes: Array<{ id: string; label: string; x: number; y: number }>;
  groups?: Array<{ id: string; label: string; nodeIds: string[] }>;
  annotations?: StoredNote[];
};
type StoredLibrary = {
  activeDocumentId?: string;
  documents: Array<{ id: string; document: StoredDocument }>;
};

async function readDocument(page: Page): Promise<StoredDocument> {
  const library = await page.evaluate(
    (key) => JSON.parse(window.localStorage.getItem(key) ?? "null") as StoredLibrary | null,
    storageKey,
  );
  const entry =
    library?.documents.find((candidate) => candidate.id === library.activeDocumentId) ??
    library?.documents[0];
  return entry?.document ?? { nodes: [] };
}

const node = (page: Page, id: string) =>
  page.locator(`[data-slot="workflow-builder-node"][data-node-id="${id}"]`);
const notes = (page: Page) => page.locator("[data-slot='workflow-builder-annotation']");
const undoButton = (page: Page) =>
  page.getByRole("button", { name: "Undo", exact: true }).filter({ visible: true }).first();
const alignMenu = (page: Page) =>
  page.getByRole("button", { name: "Align and distribute", exact: true });

/** Click on desktop, tap on a phone. */
async function press(locator: Locator, testInfo: TestInfo) {
  if (testInfo.project.use.isMobile) await locator.tap();
  else await locator.click();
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

async function openPipeline(page: Page, flag: string) {
  await page.addInitScript((key) => {
    if (!window.sessionStorage.getItem(key)) {
      window.localStorage.clear();
      window.sessionStorage.setItem(key, "1");
    }
  }, flag);
  await page.goto(workbench);
  await expect(node(page, "normalize")).toBeVisible();
}

/**
 * Runs a GraphCanvas toolbar action: its button when the toolbar row has room, else the item in
 * the toolbar's More actions menu (graph-editor #224), as on a phone.
 */
async function canvasAction(page: Page, name: string, testInfo: TestInfo) {
  const button = page.getByRole("button", { name, exact: true }).filter({ visible: true });
  if ((await button.count()) > 0) {
    await press(button.first(), testInfo);
    return;
  }
  await press(page.getByRole("button", { name: "More actions", exact: true }), testInfo);
  await press(page.getByRole("menuitem", { name, exact: true }), testInfo);
}

async function openActions(page: Page, testInfo: TestInfo) {
  if (!testInfo.project.use.isMobile) return;
  const layout = page.locator('[data-slot="workbench-layout"]');
  if ((await layout.getAttribute("data-mobile-sheet")) === "actions") return;
  await page
    .locator("[data-mobile-workbench-dock]")
    .getByRole("button", { name: "Actions", exact: true })
    .tap();
  await expect(layout).toHaveAttribute("data-mobile-sheet", "actions");
}

async function nodeX(page: Page, ids: readonly string[]) {
  const document = await readDocument(page);
  return ids.map((id) => document.nodes.find((candidate) => candidate.id === id)!.x);
}

test("aligns two selected nodes from the toolbar menu as one undo step", async ({
  page,
}, testInfo) => {
  await openPipeline(page, "adoption-align");
  const members = ["sales-source", "normalize"];
  const before = await nodeX(page, members);
  expect(before[0]).not.toBe(before[1]);

  // One selected item offers no menu; two do. On a phone the workflow commands are in the
  // dock's Actions sheet, which a selection change closes.
  await selectNode(page, "sales-source", false);
  await openActions(page, testInfo);
  await expect(alignMenu(page)).toHaveCount(0);
  await selectNode(page, "normalize", true);
  await openActions(page, testInfo);
  await expect(alignMenu(page)).toBeVisible();

  await press(alignMenu(page), testInfo);
  // Distributing needs three items.
  await expect(page.getByRole("menuitem", { name: "Distribute horizontally" })).toBeDisabled();
  await press(page.getByRole("menuitem", { name: "Align left", exact: true }), testInfo);
  await expect.poll(async () => new Set(await nodeX(page, members)).size).toBe(1);
  expect((await nodeX(page, members))[0]).toBe(Math.min(...before));

  await press(undoButton(page), testInfo);
  await expect.poll(() => nodeX(page, members)).toEqual(before);
});

test("deletes a group's contents from GraphCanvas's group menu; no local overlay remains", async ({
  page,
}, testInfo) => {
  await openPipeline(page, "adoption-group");
  await selectNode(page, "sales-source", false);
  await selectNode(page, "normalize", true);
  await page.keyboard.press("ControlOrMeta+g");
  await expect.poll(async () => (await readDocument(page)).groups?.length).toBe(1);
  await expect(page.locator("[data-slot='workflow-group-actions']")).toHaveCount(0);

  await press(page.getByRole("button", { name: "Open Group 1 group menu", exact: true }), testInfo);
  await expect(page.getByRole("menuitem")).toHaveText(["Rename", "Ungroup", "Delete contents"]);
  await press(page.getByRole("menuitem", { name: "Delete contents", exact: true }), testInfo);
  await expect(node(page, "normalize")).toHaveCount(0);
  await expect.poll(async () => (await readDocument(page)).groups).toBeUndefined();

  await press(undoButton(page), testInfo);
  await expect(node(page, "normalize")).toBeVisible();
  await expect.poll(async () => (await readDocument(page)).groups?.length).toBe(1);
});

test("adds, edits, finds, undoes and reopens a canvas note", async ({ page }, testInfo) => {
  await openPipeline(page, "adoption-notes");
  await selectNode(page, "sales-source", false);

  // GraphCanvas's own Add note (in its More actions menu on a narrow toolbar): beside the
  // selected node, attached to it, editor open.
  await canvasAction(page, "Add note", testInfo);
  const editor = page.getByRole("textbox", { name: "Note text", exact: true });
  await expect(editor).toBeFocused();
  await editor.fill("Check currency rounding\nbefore the monthly export");
  await editor.press("ControlOrMeta+Enter");
  await expect(notes(page)).toHaveCount(1);
  await expect(notes(page)).toContainText("Check currency rounding");
  await expect
    .poll(async () => (await readDocument(page)).annotations)
    .toEqual([
      expect.objectContaining({
        text: "Check currency rounding\nbefore the monthly export",
        attachedTo: { type: "node", id: "sales-source" },
      }),
    ]);
  const [note] = (await readDocument(page)).annotations!;

  // Find searches note text.
  await canvasAction(page, "Find node", testInfo);
  await page.getByPlaceholder("Find node").fill("monthly export");
  await expect(
    page.locator(
      `[data-slot='workflow-builder-node-finder-result'][data-annotation-id='${note!.id}']`,
    ),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // One undo step per gesture: the edit, then the note.
  await press(undoButton(page), testInfo);
  await expect.poll(async () => (await readDocument(page)).annotations?.[0]?.text).toBe("");
  await press(undoButton(page), testInfo);
  await expect.poll(async () => (await readDocument(page)).annotations).toBeUndefined();
  await expect(notes(page)).toHaveCount(0);

  // A saved note reopens with the library.
  await selectNode(page, "normalize", false);
  await page.locator("[data-slot='workflow-builder-surface']").first().focus();
  await page.keyboard.press("Shift+N");
  await expect(editor).toBeFocused();
  await editor.fill("Amounts in cents");
  await editor.press("ControlOrMeta+Enter");
  await expect
    .poll(async () => (await readDocument(page)).annotations?.[0])
    .toMatchObject({ text: "Amounts in cents", attachedTo: { type: "node", id: "normalize" } });
  await page.reload();
  await expect(node(page, "normalize")).toBeVisible();
  await expect(notes(page)).toHaveCount(1);
  await expect(notes(page)).toContainText("Amounts in cents");
});
