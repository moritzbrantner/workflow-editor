// #255: the workbench opens the node search from the empty canvas, Tab and the toolbar, creates the
// chosen template at the graph point, and wires it from a port menu, each as one document change.
import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import {
  WorkflowWorkbench,
  normalizeWorkflowEditorDocument,
  type WorkflowEditorDocument,
  type WorkflowEditorNodeTemplate,
} from "@moritzbrantner/workflow-editor";

const stringType = { kind: "string" } as const;
const numberType = { kind: "number" } as const;

const graph: WorkflowEditorDocument = normalizeWorkflowEditorDocument({
  nodes: [
    {
      id: "input",
      label: "Input",
      x: 0,
      y: 0,
      outputs: [{ id: "out", label: "Out", type: stringType }],
    },
  ],
  edges: [],
}).document;

const templates: WorkflowEditorNodeTemplate[] = [
  {
    id: "text-sink",
    label: "Text sink",
    category: "Sinks",
    inputs: [{ id: "in", label: "In", type: stringType }],
  },
  {
    id: "number-sink",
    label: "Number sink",
    category: "Sinks",
    inputs: [{ id: "in", label: "In", type: numberType }],
  },
];

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class ResizeObserver {
      disconnect() {}
      observe() {}
      unobserve() {}
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(cleanup);

function renderWorkbench(readOnly = false) {
  const changes: WorkflowEditorDocument[] = [];
  function Host() {
    const [document, setDocument] = useState(graph);
    return (
      <WorkflowWorkbench
        document={document}
        nodeTemplates={templates}
        readOnly={readOnly}
        onDocumentChange={(next) => {
          changes.push(next);
          setDocument(next);
        }}
      />
    );
  }
  render(<Host />);
  const surface = globalThis.document.querySelector<HTMLElement>(
    "[data-slot='workflow-builder-surface']",
  )!;
  const viewport = globalThis.document.querySelector<HTMLElement>(
    "[data-slot='workflow-builder-viewport']",
  )!;
  // Graph point = (client - viewport origin) / zoom.
  viewport.getBoundingClientRect = () =>
    ({ left: 10, top: 20, right: 810, bottom: 620, width: 800, height: 600 }) as DOMRect;
  surface.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }) as DOMRect;
  return { changes, surface };
}

const searchField = () => screen.getByRole("combobox", { name: /Add node/ });

describe("node search", () => {
  test("a context menu on the empty canvas creates the chosen template at the cursor", () => {
    const { changes, surface } = renderWorkbench();

    fireEvent.contextMenu(surface, { clientX: 310, clientY: 220 });
    expect(searchField()).toBe(globalThis.document.activeElement);
    const listbox = screen.getByRole("listbox", { name: "Node templates" });
    expect(
      within(listbox)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Text sinkSinks", "Number sinkSinks"]);

    fireEvent.change(searchField(), { target: { value: "num" } });
    fireEvent.keyDown(searchField(), { key: "Enter" });

    expect(screen.queryByRole("dialog", { name: "Add node" })).toBeNull();
    expect(changes).toHaveLength(1);
    const created = changes[0]!.nodes.find((node) => node.label === "Number sink")!;
    // Centred on graph point (300, 200).
    expect(created.x + 0).toBeLessThan(300);
    expect(created.y).toBeLessThan(200);
    expect(changes[0]!.edges).toEqual([]);
  });

  test("Escape cancels without changing the document and returns focus to the canvas", () => {
    const { changes, surface } = renderWorkbench();
    surface.focus();
    fireEvent.keyDown(surface, { key: "Tab" });
    expect(searchField()).toBe(globalThis.document.activeElement);

    fireEvent.keyDown(searchField(), { key: "ArrowDown" });
    fireEvent.keyDown(searchField(), { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Add node" })).toBeNull();
    expect(changes).toEqual([]);
    expect(globalThis.document.activeElement).toBe(surface);
  });

  test("Shift+Tab on the canvas and Tab from a port keep ordinary focus traversal", () => {
    const { surface } = renderWorkbench();
    fireEvent.keyDown(surface, { key: "Tab", shiftKey: true });
    const port = globalThis.document.querySelector<HTMLElement>(
      "[data-node-id='input'] [data-slot='workflow-node-port'][data-port-id='out']",
    )!;
    fireEvent.keyDown(port, { key: "Tab" });
    expect(screen.queryByRole("dialog", { name: "Add node" })).toBeNull();
  });

  test("double-click on the empty canvas opens the search; the toolbar command opens it too", () => {
    const { surface } = renderWorkbench();
    fireEvent.doubleClick(surface, { clientX: 100, clientY: 100 });
    expect(screen.getByRole("dialog", { name: "Add node" })).toBeTruthy();
    fireEvent.keyDown(searchField(), { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: "Add node" }));
    expect(screen.getByRole("dialog", { name: "Add node" })).toBeTruthy();
  });

  test("a read-only canvas never opens the search", () => {
    const { surface } = renderWorkbench(true);
    fireEvent.contextMenu(surface, { clientX: 100, clientY: 100 });
    fireEvent.doubleClick(surface, { clientX: 100, clientY: 100 });
    fireEvent.keyDown(surface, { key: "Tab" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("a port menu creates a compatible node and connects it in one change", () => {
    const { changes } = renderWorkbench();
    const port = globalThis.document.querySelector<HTMLElement>(
      "[data-node-id='input'] [data-slot='workflow-node-port'][data-port-id='out']",
    )!;
    port.focus();
    fireEvent.keyDown(port, { key: "F10", shiftKey: true });
    fireEvent.click(screen.getByRole("menuitem", { name: "Create connected node…" }));

    const dialog = screen.getByRole("dialog", { name: "Add node connected to Input Out" });
    const options = within(dialog).getAllByRole("option");
    expect(options.map((option) => option.getAttribute("aria-disabled"))).toEqual([null, "true"]);
    expect(options[1]!.textContent).toContain("No input accepts string");

    // A disabled candidate is never created.
    fireEvent.click(options[1]!);
    expect(changes).toEqual([]);

    fireEvent.keyDown(searchField(), { key: "Enter" });
    expect(changes).toHaveLength(1);
    const created = changes[0]!.nodes.find((node) => node.label === "Text sink")!;
    expect(changes[0]!.edges).toEqual([
      expect.objectContaining({
        sourceNodeId: "input",
        sourcePortId: "out",
        targetNodeId: created.id,
        targetPortId: "in",
      }),
    ]);

    // One undo removes both the node and its connection; redo restores both.
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    const undone = changes.at(-1)!;
    expect(undone.nodes.map((node) => node.id)).toEqual(["input"]);
    expect(undone.edges).toEqual([]);
    fireEvent.keyDown(window, { key: "z", ctrlKey: true, shiftKey: true });
    const redone = changes.at(-1)!;
    expect(redone.nodes.map((node) => node.id)).toEqual(["input", created.id]);
    expect(redone.edges).toHaveLength(1);
  });
});
