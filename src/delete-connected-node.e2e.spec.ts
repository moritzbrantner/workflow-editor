// Acceptance for #302 in the Pages editor: Delete or Backspace with canvas focus, the canvas
// toolbar and the mobile actions toolbar remove a selected connected node and its connections
// exactly once, as one undo step.
import { expect, test, type Page } from "@playwright/test";

import { readWorkbenchUrl } from "../test-environment";

const workbench = readWorkbenchUrl(process.env);
const storageKey = "moritzbrantner.workflow-editor.examples.v1";
// The seeded Sales Data Pipeline's normalize step has two incoming and one outgoing connection.
const nodeId = "normalize";
const nodeLabel = "Normalize amounts";

type StoredDocument = {
  nodes: Array<{ id: string }>;
  edges: Array<{ id: string; sourceNodeId: string; targetNodeId: string }>;
};
type StoredLibrary = {
  activeDocumentId?: string;
  documents: Array<{ id: string; document: StoredDocument }>;
};

async function activeDocument(page: Page) {
  const library = await page.evaluate(
    (key) => JSON.parse(window.localStorage.getItem(key) ?? "null") as StoredLibrary | null,
    storageKey,
  );
  const entry =
    library?.documents.find((candidate) => candidate.id === library.activeDocumentId) ??
    library?.documents[0];
  return entry?.document ?? { nodes: [], edges: [] };
}

function graphIds(document: StoredDocument) {
  return {
    nodes: document.nodes.map((node) => node.id).sort(),
    edges: document.edges.map((edge) => edge.id).sort(),
  };
}

function withoutNode(document: StoredDocument) {
  return graphIds({
    nodes: document.nodes.filter((node) => node.id !== nodeId),
    edges: document.edges.filter(
      (edge) => edge.sourceNodeId !== nodeId && edge.targetNodeId !== nodeId,
    ),
  });
}

async function openPipeline(page: Page) {
  await page.addInitScript(() => {
    if (!window.sessionStorage.getItem("delete-connected-node-initialized")) {
      window.localStorage.clear();
      window.sessionStorage.setItem("delete-connected-node-initialized", "1");
    }
  });
  await page.goto(workbench);
  await expect.poll(async () => graphIds(await activeDocument(page)).nodes).toContain(nodeId);
  const before = await activeDocument(page);
  expect(withoutNode(before).edges.length).toBe(before.edges.length - 3);
  return before;
}

function canvasNode(page: Page) {
  return page.locator(`[data-slot="workflow-builder-node"][data-node-id="${nodeId}"]:visible`);
}

async function expectDeletedOnce(page: Page, before: StoredDocument) {
  await expect(canvasNode(page)).toHaveCount(0);
  await expect.poll(async () => graphIds(await activeDocument(page))).toEqual(withoutNode(before));
}

async function undoOnceRestores(page: Page, before: StoredDocument) {
  await page.getByRole("button", { name: "Undo", exact: true }).filter({ visible: true }).click();
  await expect(canvasNode(page)).toHaveCount(1);
  await expect.poll(async () => graphIds(await activeDocument(page))).toEqual(graphIds(before));
}

for (const key of ["Delete", "Backspace"]) {
  test(`${key} with canvas focus removes a connected node and its connections once`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "Desktop keyboard acceptance");
    const before = await openPipeline(page);

    await page
      .locator(`[data-slot="workflow-node-select"][aria-label="${nodeLabel}"]:visible`)
      .click();
    await expect(canvasNode(page)).toHaveAttribute("data-selected", "true");
    expect(
      await page.evaluate(
        () => !!document.activeElement?.closest("[data-slot='workflow-builder']"),
      ),
    ).toBe(true);

    await page.keyboard.press(key);

    await expectDeletedOnce(page, before);
    await undoOnceRestores(page, before);
  });
}

test("the canvas toolbar removes a connected node and its connections once", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop canvas toolbar acceptance");
  const before = await openPipeline(page);

  await page
    .locator(`[data-slot="workflow-node-select"][aria-label="${nodeLabel}"]:visible`)
    .click();
  await expect(canvasNode(page)).toHaveAttribute("data-selected", "true");
  await page.getByRole("button", { name: "Delete selected", exact: true }).click();

  await expectDeletedOnce(page, before);
  await undoOnceRestores(page, before);
});

test("the mobile actions toolbar removes a connected node and its connections once", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chrome", "Mobile toolbar acceptance");
  const before = await openPipeline(page);
  const layout = page.locator('[data-slot="workbench-layout"]');
  const dock = page.locator("[data-mobile-workbench-dock]");

  await page.locator(`[data-slot="workflow-node-select"][aria-label="${nodeLabel}"]:visible`).tap();
  await expect(canvasNode(page)).toHaveAttribute("data-selected", "true");
  await dock.getByRole("button", { name: "Actions", exact: true }).click();
  await layout
    .locator(':scope > [data-slot="workbench-toolbar"]')
    .getByRole("button", { name: "Delete", exact: true })
    .click();

  await expectDeletedOnce(page, before);
  await undoOnceRestores(page, before);
});
