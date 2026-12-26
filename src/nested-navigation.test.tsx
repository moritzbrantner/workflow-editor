import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import {
  WorkflowEditor,
  composeWorkflowEditorNodes,
  createWorkflowEditorEntry,
  createWorkflowEditorLibrary,
  normalizeWorkflowEditorDocument,
  type WorkflowEditorDocumentPathItem,
  type WorkflowEditorLibrary,
  type WorkflowEditorNode,
  type WorkflowWorkbenchSelection,
} from "@moritzbrantner/workflow-editor";

// Nested navigation in the editor shell (#257): one trail for workflow references, iteration
// bodies and compositions, with each level's selection restored on return.

const text = { kind: "string" } as const;
const step = (id: string, label: string, x = 0): WorkflowEditorNode => ({
  id,
  label,
  x,
  y: 0,
  inputs: [{ id: "in", label: "In", type: text }],
  outputs: [{ id: "out", label: "Out", type: text }],
});

function nestedLibrary() {
  const parent = composeWorkflowEditorNodes(
    normalizeWorkflowEditorDocument({
      nodes: [
        { ...step("billing", "Billing"), workflowRef: { documentId: "child" } },
        { ...step("shipping", "Shipping", 260), workflowRef: { documentId: "child" } },
        { ...step("legacy", "Legacy", 520), workflowRef: { documentId: "archived" } },
        step("trim", "Trim", 780),
        step("lower", "Lower", 1040),
      ],
      edges: [
        {
          id: "trim-lower",
          sourceNodeId: "trim",
          sourcePortId: "out",
          targetNodeId: "lower",
          targetPortId: "in",
        },
      ],
    }).document,
    ["trim", "lower"],
    { id: "normalize", label: "Normalize" },
  );
  return createWorkflowEditorLibrary({
    activeDocumentId: "parent",
    documents: [
      createWorkflowEditorEntry({ id: "parent", name: "Parent", document: parent }),
      createWorkflowEditorEntry({
        id: "child",
        name: "Child",
        document: {
          nodes: [{ ...step("lookup", "Lookup"), workflowRef: { documentId: "grandchild" } }],
          edges: [],
        },
      }),
      createWorkflowEditorEntry({
        id: "grandchild",
        name: "Grandchild",
        document: { nodes: [step("geocode", "Geocode")], edges: [] },
      }),
    ],
  });
}

function renderEditor() {
  const paths: WorkflowEditorDocumentPathItem[][] = [];
  const selections: WorkflowWorkbenchSelection[] = [];
  let latestLibrary: WorkflowEditorLibrary | undefined;
  const storage = {
    loadLibrary: vi.fn(async () => ({ status: "empty" as const })),
    saveLibrary: vi.fn(async () => {}),
  };
  render(
    <WorkflowEditor
      initialLibrary={nestedLibrary()}
      storage={storage}
      onDocumentPathChange={(path) => paths.push(path)}
      onSelectionChange={(selection) => selections.push(selection)}
      onLibraryChange={(library) => {
        latestLibrary = library;
      }}
    />,
  );
  return {
    path: () => paths.at(-1),
    selectedId: () => selections.at(-1)?.id ?? null,
    library: () => latestLibrary,
  };
}

const trail = () => screen.getByRole("navigation", { name: "Workflow hierarchy" });

afterEach(() => cleanup());

describe("nested workflow navigation", () => {
  // Slow under four test workers in CI: measured up to 5.2 s, and the default limit is 5 s.
  test("opens two reference levels by keyboard and returns to an ancestor with its instance selected", async () => {
    const editor = renderEditor();
    await waitFor(() =>
      expect(screen.getByTestId("active-node-count").textContent).toBe("4 nodes"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Shipping" }));
    await waitFor(() => expect(editor.selectedId()).toBe("shipping"));
    fireEvent.keyDown(document.body, { key: "Enter" });

    await waitFor(() =>
      expect(editor.path()).toEqual([
        { documentId: "parent" },
        { documentId: "child", referenceNodeId: "shipping" },
      ]),
    );
    expect(within(trail()).getByRole("button", { name: "Parent" })).toBeTruthy();
    // Edits here reach both references, and the trail says so.
    expect(within(trail()).getByText("Shared by 2 nodes")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Lookup" }));
    fireEvent.click(
      screen
        .getAllByRole("button", { name: "Open workflow" })
        .find((button) => !(button as HTMLButtonElement).disabled)!,
    );
    await waitFor(() => expect(editor.path()).toHaveLength(3));
    expect(
      within(trail())
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Parent", "Child", "Grandchild"]);

    // Direct return to the top-level ancestor selects the instance it was left through.
    fireEvent.click(within(trail()).getByRole("button", { name: "Parent" }));
    await waitFor(() => expect(editor.path()).toEqual([{ documentId: "parent" }]));
    await waitFor(() => expect(editor.selectedId()).toBe("shipping"));
    expect(screen.queryByRole("navigation", { name: "Workflow hierarchy" })).toBeNull();
  }, 20_000);

  test("Alt+ArrowUp returns one level and restores the opening instance", async () => {
    const editor = renderEditor();
    await waitFor(() =>
      expect(screen.getByTestId("active-node-count").textContent).toBe("4 nodes"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Billing" }));
    await waitFor(() => expect(editor.selectedId()).toBe("billing"));
    fireEvent.keyDown(document.body, { key: "Enter" });
    await waitFor(() => expect(editor.path()).toHaveLength(2));
    expect(editor.path()?.[1]).toEqual({ documentId: "child", referenceNodeId: "billing" });

    fireEvent.keyDown(document.body, { key: "ArrowUp", altKey: true });
    await waitFor(() => expect(editor.path()).toHaveLength(1));
    await waitFor(() => expect(editor.selectedId()).toBe("billing"));
  });

  test("opens a composition read-only, leaving the document and compiler input untouched", async () => {
    const editor = renderEditor();
    await waitFor(() =>
      expect(screen.getByTestId("active-node-count").textContent).toBe("4 nodes"),
    );
    await waitFor(() => expect(editor.library()).toBeDefined());
    const before = JSON.stringify(editor.library()!.documents);

    fireEvent.click(screen.getByRole("button", { name: "Normalize" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open composition" }));
    await waitFor(() =>
      expect(editor.path()).toEqual([
        { documentId: "parent" },
        { documentId: "parent", nodeId: "normalize" },
      ]),
    );
    expect(within(trail()).getByText("Read-only")).toBeTruthy();
    expect(screen.getByTestId("active-node-count").textContent).toBe("2 nodes");

    // Deleting inside the read-only view changes nothing.
    fireEvent.click(screen.getByRole("button", { name: "Trim" }));
    act(() => {
      fireEvent.keyDown(document.body, { key: "Delete" });
    });
    expect(screen.getByTestId("active-node-count").textContent).toBe("2 nodes");

    fireEvent.keyDown(document.body, { key: "ArrowUp", altKey: true });
    await waitFor(() => expect(editor.path()).toHaveLength(1));
    await waitFor(() => expect(editor.selectedId()).toBe("normalize"));
    expect(JSON.stringify(editor.library()!.documents)).toBe(before);
  });

  test("explains a missing reference and offers a replacement", async () => {
    const editor = renderEditor();
    await waitFor(() =>
      expect(screen.getByTestId("active-node-count").textContent).toBe("4 nodes"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Legacy" }));
    await waitFor(() => expect(editor.selectedId()).toBe("legacy"));
    expect(
      screen
        .getAllByRole("button", { name: "Open workflow" })
        .every((button) => (button as HTMLButtonElement).disabled),
    ).toBe(true);
    expect(screen.getByText(/“archived” is not in the library/)).toBeTruthy();
    expect(
      screen.getAllByRole("button", { name: "Create nested workflow" }).length,
    ).toBeGreaterThan(0);

    // Enter on a missing reference stays on the level and announces why.
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(editor.path()).toEqual([{ documentId: "parent" }]);
  });
});
