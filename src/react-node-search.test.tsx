// #255: the workbench opens the node search from the empty canvas, Tab and the toolbar, creates the
// chosen template at the graph point, and wires it from a port menu or a wire released on the
// canvas, each as one document change.
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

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

/**
 * A wire dragged from a port and released over the empty canvas (GraphCanvas `onConnectionDrop`,
 * graph-editor#193). jsdom has neither layout, pointer capture nor `PointerEvent`, so the tests
 * stand in for them: a minimal capture, a hit test (`document.elementFromPoint`) and pointer
 * events that keep their coordinates.
 */
describe("node search from a released wire", () => {
  const captures = new Map<number, Element>();
  let hit: () => Element | null = () => null;

  beforeAll(() => {
    if (!("PointerEvent" in globalThis)) {
      vi.stubGlobal(
        "PointerEvent",
        class PointerEvent extends MouseEvent {
          readonly pointerId: number;
          readonly pointerType: string;
          readonly isPrimary: boolean;
          constructor(type: string, init: PointerEventInit = {}) {
            super(type, init);
            this.pointerId = init.pointerId ?? 0;
            this.pointerType = init.pointerType ?? "";
            this.isPrimary = init.isPrimary ?? false;
          }
        },
      );
    }
  });

  beforeEach(() => {
    captures.clear();
    hit = () => null;
    Element.prototype.setPointerCapture = function setPointerCapture(pointerId: number) {
      captures.set(pointerId, this);
    };
    Element.prototype.hasPointerCapture = function hasPointerCapture(pointerId: number) {
      return captures.get(pointerId) === this;
    };
    Element.prototype.releasePointerCapture = function releasePointerCapture(pointerId: number) {
      if (captures.get(pointerId) === this) captures.delete(pointerId);
    };
    globalThis.document.elementFromPoint = (() => hit()) as typeof document.elementFromPoint;
  });

  afterEach(() => {
    const prototype = Element.prototype as Partial<Element>;
    delete prototype.setPointerCapture;
    delete prototype.hasPointerCapture;
    delete prototype.releasePointerCapture;
    delete (globalThis.document as Partial<Document>).elementFromPoint;
  });

  const outputPort = () =>
    globalThis.document.querySelector<HTMLElement>(
      "[data-node-id='input'] [data-slot='workflow-node-port'][data-port-direction='output'][data-port-id='out']",
    )!;

  /** Drags a wire from the Input node's output and releases it at a client point. */
  async function dragWire(
    surface: HTMLElement,
    to: { x: number; y: number },
    pointerType = "mouse",
  ) {
    const pointer = { button: 0, pointerId: 1, pointerType, isPrimary: true };
    const target = () => captures.get(1) ?? surface;
    act(() => {
      fireEvent.pointerDown(outputPort(), { ...pointer, clientX: 40, clientY: 40 });
    });
    for (const at of [{ x: (40 + to.x) / 2, y: (40 + to.y) / 2 }, to]) {
      // oxlint-disable-next-line no-await-in-loop -- pointer moves are dispatched in order.
      await act(async () => {
        fireEvent.pointerMove(target(), { ...pointer, clientX: at.x, clientY: at.y });
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    }
    act(() => {
      fireEvent.pointerUp(target(), { ...pointer, clientX: to.x, clientY: to.y });
      captures.delete(1);
    });
  }

  test("opens the port's search at the release point and creates connected there in one change", async () => {
    const { changes, surface } = renderWorkbench();
    hit = () => surface;

    await dragWire(surface, { x: 310, y: 220 });

    const dialog = screen.getByRole("dialog", { name: "Add node connected to Input Out" });
    expect(dialog.style.left).toBe("310px");
    expect(dialog.style.top).toBe("220px");
    expect(searchField()).toBe(globalThis.document.activeElement);
    // The same qualification as "Create connected node…": the number sink is refused.
    const options = within(dialog).getAllByRole("option");
    expect(options.map((option) => option.getAttribute("aria-disabled"))).toEqual([null, "true"]);
    expect(options[1]!.textContent).toContain("No input accepts string");
    expect(changes).toEqual([]);

    fireEvent.keyDown(searchField(), { key: "Enter" });
    expect(changes).toHaveLength(1);
    const created = changes[0]!.nodes.find((node) => node.label === "Text sink")!;
    // The new node starts where the wire ended: graph point (300, 200), input side first.
    expect(created.x).toBe(300);
    expect(changes[0]!.edges).toEqual([
      expect.objectContaining({
        sourceNodeId: "input",
        sourcePortId: "out",
        targetNodeId: created.id,
        targetPortId: "in",
      }),
    ]);

    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    const undone = changes.at(-1)!;
    expect(undone.nodes.map((node) => node.id)).toEqual(["input"]);
    expect(undone.edges).toEqual([]);
  });

  test("Escape or a press outside cancels without changing the document", async () => {
    const { changes, surface } = renderWorkbench();
    hit = () => surface;

    await dragWire(surface, { x: 310, y: 220 }, "touch");
    fireEvent.keyDown(searchField(), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    await dragWire(surface, { x: 400, y: 300 });
    expect(screen.getByRole("dialog", { name: "Add node connected to Input Out" })).toBeTruthy();
    fireEvent.pointerDown(globalThis.document.body);
    expect(screen.queryByRole("dialog")).toBeNull();

    expect(changes).toEqual([]);
    expect(
      globalThis.document.querySelector("[data-slot='workflow-builder-connection-preview']"),
    ).toBeNull();
  });

  test("a release on a node body or on a read-only canvas opens no search", async () => {
    const { surface } = renderWorkbench();
    hit = () => outputPort().closest("[data-slot='workflow-builder-node']");
    await dragWire(surface, { x: 310, y: 220 });
    expect(screen.queryByRole("dialog")).toBeNull();
    cleanup();

    const readOnly = renderWorkbench(true);
    hit = () => readOnly.surface;
    await dragWire(readOnly.surface, { x: 310, y: 220 });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
