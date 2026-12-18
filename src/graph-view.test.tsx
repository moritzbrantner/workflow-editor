import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import {
  WorkflowWorkbench,
  normalizeWorkflowEditorDocument,
  type WorkflowEditorDocument,
  type WorkflowEditorSelectionState,
} from "@moritzbrantner/workflow-editor";
import { compileWorkflowEditorDocument } from "./compiler";
import {
  alignWorkflowEditorSelection,
  canAlignWorkflowEditorSelection,
  setWorkflowEditorGroupsCollapsed,
} from "./react/workbench-graph-view";

// #298: graph-editor's GraphCanvas owns group collapse, find, align and the viewport; the workflow
// keeps the state and turns each change into one workflow document step.

const text = { kind: "string" } as const;
const flow: WorkflowEditorDocument = normalizeWorkflowEditorDocument({
  nodes: [
    { id: "a", label: "A", x: 0, y: 0, outputs: [{ id: "out", label: "Out", type: text }] },
    {
      id: "b",
      label: "B",
      x: 320,
      y: 60,
      inputs: [{ id: "in", label: "In", type: text }],
      outputs: [{ id: "out", label: "Out", type: text }],
    },
    { id: "c", label: "C", x: 700, y: 200, inputs: [{ id: "in", label: "In", type: text }] },
  ],
  edges: [
    { id: "a-b", sourceNodeId: "a", sourcePortId: "out", targetNodeId: "b", targetPortId: "in" },
    { id: "b-c", sourceNodeId: "b", sourcePortId: "out", targetNodeId: "c", targetPortId: "in" },
  ],
  groups: [{ id: "pair", label: "Pair", nodeIds: ["a", "b"] }],
}).document;

const select = (nodeIds: string[], groupIds: string[] = []): WorkflowEditorSelectionState => ({
  nodeIds,
  edgeIds: [],
  groupIds,
});

afterEach(cleanup);

function compileOrDiagnostics(document: WorkflowEditorDocument) {
  try {
    return compileWorkflowEditorDocument(document);
  } catch (error) {
    return error instanceof Error && "diagnostics" in error ? error.diagnostics : error;
  }
}

describe("workflow group collapse, align and reveal", () => {
  test("collapsing changes presentation only: compile output and topology stay the same", () => {
    const collapsed = setWorkflowEditorGroupsCollapsed(flow, ["pair"], true);
    expect(collapsed.groups?.[0]?.minimized).toBe(true);
    expect(collapsed.nodes).toEqual(flow.nodes);
    expect(collapsed.edges).toEqual(flow.edges);
    expect(compileOrDiagnostics(collapsed)).toEqual(compileOrDiagnostics(flow));
    // Expanding removes the flag, so the document saves as before.
    expect(setWorkflowEditorGroupsCollapsed(collapsed, ["pair"], false)).toEqual(flow);
    expect(setWorkflowEditorGroupsCollapsed(flow, ["pair"], false)).toBe(flow);
  });

  test("align and distribute move only node positions, on the canvas geometry", () => {
    const top = alignWorkflowEditorSelection(flow, "align-top", select(["b", "c"]));
    expect(top.nodes.map((node) => [node.id, node.y])).toEqual([
      ["a", 0],
      ["b", 60],
      ["c", 60],
    ]);
    expect(top.edges).toEqual(flow.edges);
    expect(top.groups).toEqual(flow.groups);
    // A selected group is one item: its members keep their shape.
    const grouped = alignWorkflowEditorSelection(flow, "align-top", select([], ["pair"]));
    expect(grouped).toBe(flow);
    const withC = alignWorkflowEditorSelection(flow, "align-bottom", select(["c"], ["pair"]));
    const [a, b, c] = withC.nodes;
    expect(b!.y - a!.y).toBe(60);
    expect(a!.y).toBeGreaterThan(0);
    expect(c!.y).toBe(200);
    // Too few items, or nothing to move, changes nothing.
    expect(canAlignWorkflowEditorSelection(flow, "distribute-horizontal", select(["a", "b"]))).toBe(
      false,
    );
    expect(alignWorkflowEditorSelection(flow, "align-left", select(["a"]))).toBe(flow);
  });
});

function Harness() {
  const [document, setDocument] = useState(flow);
  const [selection, setSelection] = useState<WorkflowEditorSelectionState>(select([]));
  return (
    <>
      <WorkflowWorkbench
        document={document}
        selectedNodeIds={selection.nodeIds}
        selectedEdgeIds={selection.edgeIds}
        selectedGroupIds={selection.groupIds}
        onDocumentChange={setDocument}
        onSelectionStateChange={setSelection}
        chrome={{
          palette: "hidden",
          inspector: "hidden",
          toolbar: (controller) => (
            <>
              <button
                type="button"
                onClick={() => {
                  // One event: a collapse, a selection and a viewport change (graph-editor #208).
                  controller.graph.actions.setGroupsCollapsed(["pair"], true);
                  controller.graph.actions.setSelection(select(["c"]));
                  controller.graph.view.setZoom(0.8);
                }}
              >
                Collapse and focus
              </button>
              <button type="button" onClick={() => controller.graph.actions.revealNodes(["b"])}>
                Reveal B
              </button>
              <button type="button" onClick={() => controller.graph.actions.undo()}>
                Undo
              </button>
              <button
                type="button"
                onClick={() => controller.graph.actions.runCommand("collapse-groups")}
              >
                Collapse selected
              </button>
            </>
          ),
        }}
      />
      <pre data-testid="document">{JSON.stringify(document)}</pre>
      <pre data-testid="selection">{JSON.stringify(selection)}</pre>
    </>
  );
}

const readDocument = () =>
  JSON.parse(screen.getByTestId("document").textContent ?? "") as WorkflowEditorDocument;
const readSelection = () =>
  JSON.parse(screen.getByTestId("selection").textContent ?? "") as WorkflowEditorSelectionState;

describe("WorkflowWorkbench graph view", () => {
  test("a collapse, a selection and a viewport change in one event all land", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Collapse and focus" }));

    expect(readDocument().groups?.[0]?.minimized).toBe(true);
    expect(readDocument().viewport?.zoom).toBe(0.8);
    expect(readSelection().nodeIds).toEqual(["c"]);
    // GraphCanvas draws the card and hides the members; the workflow draws no frame of its own.
    expect(
      globalThis.document.querySelector(
        "[data-slot='workflow-builder-group'][data-group-id='pair'][data-collapsed='true']",
      ),
    ).not.toBeNull();
    expect(
      globalThis.document.querySelector("[data-slot='workflow-builder-node'][data-node-id='a']"),
    ).toBeNull();
    expect(globalThis.document.querySelector("[data-slot='workflow-group']")).toBeNull();

    // The collapse was one step; the viewport change was none.
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(readDocument().groups?.[0]?.minimized).toBeUndefined();
  });

  test("revealing a hidden node expands its group and selects it", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Collapse and focus" }));
    fireEvent.click(screen.getByRole("button", { name: "Reveal B" }));

    expect(readDocument().groups?.[0]?.minimized).toBeUndefined();
    expect(readSelection().nodeIds).toEqual(["b"]);
    expect(
      globalThis.document.querySelector("[data-slot='workflow-builder-node'][data-node-id='b']"),
    ).not.toBeNull();

    // The collapse command acts on the group holding the selected node.
    fireEvent.click(screen.getByRole("button", { name: "Collapse selected" }));
    expect(readDocument().groups?.[0]?.minimized).toBe(true);
    expect(readSelection().groupIds).toEqual(["pair"]);
  });
});
