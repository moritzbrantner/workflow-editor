// Acceptance for issue #273 in the Pages editor: undo and redo restore the selection along with the
// document, as graph-editor's runtime history does. Undoing a delete brings the node back selected.
import { expect, test, type Page } from "@playwright/test";

import { readWorkbenchUrl } from "../test-environment";

const workbench = readWorkbenchUrl(process.env);

const storageKey = "moritzbrantner.workflow-editor.examples.v1";

type StoredLibrary = {
  activeDocumentId?: string;
  documents: Array<{ id: string; document: { nodes: Array<{ id: string }> } }>;
};

async function activeNodeIds(page: Page) {
  const library = await page.evaluate(
    (key) => JSON.parse(window.localStorage.getItem(key) ?? "null") as StoredLibrary | null,
    storageKey,
  );
  const entry =
    library?.documents.find((candidate) => candidate.id === library.activeDocumentId) ??
    library?.documents[0];
  return entry?.document.nodes.map((node) => node.id) ?? [];
}

test("undoing a delete reselects the node and redo clears the selection again", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "Desktop Pages acceptance");
  await page.addInitScript(() => {
    if (!window.sessionStorage.getItem("undo-selection-initialized")) {
      window.localStorage.clear();
      window.sessionStorage.setItem("undo-selection-initialized", "1");
    }
  });
  await page.goto(workbench);
  // The seeded Sales Data Pipeline's quarantine sink can be deleted freely.
  const nodeId = "quarantine";
  await expect.poll(() => activeNodeIds(page)).toContain(nodeId);
  const node = page
    .locator(`[data-slot="workflow-builder-node"][data-node-id="${nodeId}"]:visible`)
    .first();
  await page
    .locator('[data-slot="workflow-node-select"][aria-label="Quarantine batch"]:visible')
    .first()
    .evaluate((element) => (element as HTMLElement).click());
  await expect(node).toHaveAttribute("data-selected", "true");

  await page.getByRole("button", { name: "Delete", exact: true }).filter({ visible: true }).click();
  await expect(node).toHaveCount(0);
  await expect.poll(() => activeNodeIds(page)).not.toContain(nodeId);

  await page.getByRole("button", { name: "Undo", exact: true }).filter({ visible: true }).click();
  await expect(node).toHaveAttribute("data-selected", "true");
  await expect.poll(() => activeNodeIds(page)).toContain(nodeId);

  await page.getByRole("button", { name: "Redo", exact: true }).filter({ visible: true }).click();
  await expect(node).toHaveCount(0);
  await expect(
    page.locator('[data-slot="workflow-builder-node"][data-selected="true"]'),
  ).toHaveCount(0);
});
