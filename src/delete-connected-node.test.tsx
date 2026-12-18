import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import {
  WorkflowWorkbench,
  normalizeWorkflowEditorDocument,
  type WorkflowEditorDocument,
  type WorkflowEditorSelectionState,
} from "@moritzbrantner/workflow-editor";
import { getWorkflowWorkbenchKeyboardCommand } from "./react/workbench-dom";

// Deleting a connected node (#302): one owner for Delete on the canvas, and changes reported
// together in one event build on each other instead of writing back the rendered document.

const text = { kind: "string" } as const;
const pipeline: WorkflowEditorDocument = normalizeWorkflowEditorDocument({
  nodes: [
    { id: "input", label: "Input", x: 0, y: 0, outputs: [{ id: "out", label: "Out", type: text }] },
    {
      id: "transform",
      label: "Transform",
      x: 260,
      y: 0,
      inputs: [{ id: "in", label: "In", type: text }],
      outputs: [{ id: "out", label: "Out", type: text }],
    },
    {
      id: "output",
      label: "Output",
      x: 520,
      y: 0,
      inputs: [{ id: "in", label: "In", type: text }],
    },
  ],
  edges: [
    {
      id: "input-transform",
      sourceNodeId: "input",
      sourcePortId: "out",
      targetNodeId: "transform",
      targetPortId: "in",
    },
    {
      id: "transform-output",
      sourceNodeId: "transform",
      sourcePortId: "out",
      targetNodeId: "output",
      targetPortId: "in",
    },
  ],
}).document;

const transformSelected: WorkflowEditorSelectionState = {
  nodeIds: ["transform"],
  edgeIds: [],
  primary: { type: "node", id: "transform" },
};

let emitted: WorkflowEditorDocument[] = [];

function Harness() {
  const [document, setDocument] = useState(pipeline);
  const [selection, setSelection] = useState(transformSelected);
  return (
    <>
      <WorkflowWorkbench
        document={document}
        selectedNodeIds={selection.nodeIds}
        selectedEdgeIds={selection.edgeIds}
        selectedGroupIds={selection.groupIds}
        onDocumentChange={(next) => {
          emitted.push(next);
          setDocument(next);
        }}
        onSelectionStateChange={setSelection}
      />
      <pre data-testid="document-json">{JSON.stringify(document)}</pre>
    </>
  );
}

function readDocument() {
  return JSON.parse(screen.getByTestId("document-json").textContent ?? "null") as {
    nodes: Array<{ id: string }>;
    edges: Array<{ id: string }>;
  };
}

function ids(items: Array<{ id: string }>) {
  return items.map((item) => item.id).sort();
}

function expectTransformDeleted() {
  const current = readDocument();
  expect(ids(current.nodes)).toEqual(["input", "output"]);
  expect(current.edges).toEqual([]);
}

function undoOnce() {
  fireEvent.keyDown(window, { key: "z", ctrlKey: true });
  const current = readDocument();
  expect(ids(current.nodes)).toEqual(["input", "output", "transform"]);
  expect(ids(current.edges)).toEqual(["input-transform", "transform-output"]);
}

function transformNodeSelect() {
  const element = window.document.querySelector<HTMLElement>(
    '[data-slot="workflow-builder-node"][data-node-id="transform"] [data-slot="workflow-node-select"]',
  );
  if (!element) throw new Error("The Transform node is not rendered");
  return element;
}

afterEach(() => {
  cleanup();
  emitted = [];
});

describe("deleting a connected node", () => {
  test.each(["Delete", "Backspace"])(
    "%s on the canvas removes the node and its connections once, as one undo step",
    (key) => {
      render(<Harness />);
      const node = transformNodeSelect();
      node.focus();

      fireEvent.keyDown(node, { key });

      expectTransformDeleted();
      expect(emitted).toHaveLength(1);
      undoOnce();
    },
  );

  test("the canvas toolbar delete composes its node and connection changes into one step", () => {
    render(<Harness />);

    // GraphCanvas reports this delete as onNodesChange and then onEdgesChange in one event.
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));

    expectTransformDeleted();
    expect(emitted.at(-1)?.nodes.map((node) => node.id)).toEqual(["input", "output"]);
    undoOnce();
  });

  test("a key press in a field or on a wire tie is not a workbench command", () => {
    const field = window.document.createElement("input");
    const tieFrame = window.document.createElement("div");
    tieFrame.dataset.slot = "workflow-builder-wire-tie-frame";
    const tie = window.document.createElement("button");
    tieFrame.append(tie);
    const canvas = window.document.createElement("div");
    const press = (key: string, target: EventTarget, modifiers: Partial<KeyboardEvent> = {}) =>
      getWorkflowWorkbenchKeyboardCommand({
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        ...modifiers,
        key,
        target,
      });

    expect(press("Delete", canvas)).toBe("delete");
    expect(press("Backspace", canvas)).toBe("delete");
    expect(press("Escape", canvas)).toBe("clear-selection");
    expect(press("g", canvas, { ctrlKey: true })).toBe("group-selection");
    expect(press("Delete", field)).toBeNull();
    expect(press("Backspace", tie)).toBeNull();
  });
});
