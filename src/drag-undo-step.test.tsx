import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import {
  WorkflowWorkbench,
  canUndoWorkflowEditorHistory,
  commitWorkflowEditorHistory,
  createWorkflowEditorHistory,
  normalizeWorkflowEditorDocument,
  redoWorkflowEditorHistory,
  undoWorkflowEditorHistory,
  type WorkflowEditorDocument,
  type WorkflowEditorHistoryState,
  type WorkflowEditorSelectionState,
  type WorkflowWorkbenchDocumentChange,
} from "@moritzbrantner/workflow-editor";

// One node drag is one undo step (#300), in the workbench's own history and in a host's history
// fed by onDocumentChange. Drag frames are transient; the drag's end records the whole drag.

const text = { kind: "string" } as const;
// Far apart and without compatible ports near each other, so no drag snaps.
const flow: WorkflowEditorDocument = normalizeWorkflowEditorDocument({
  nodes: [
    { id: "a", label: "A", x: 0, y: 0, outputs: [{ id: "out", label: "Out", type: text }] },
    { id: "b", label: "B", x: 0, y: 400, outputs: [{ id: "out", label: "Out", type: text }] },
    { id: "c", label: "C", x: 900, y: 0, inputs: [{ id: "in", label: "In", type: text }] },
  ],
  edges: [],
  groups: [{ id: "pair", label: "Pair", nodeIds: ["a", "b"] }],
}).document;

const nothingSelected: WorkflowEditorSelectionState = { nodeIds: [], edgeIds: [] };

type Emission = { document: WorkflowEditorDocument; change?: WorkflowWorkbenchDocumentChange };
let emissions: Emission[] = [];

/** The workbench keeps its own history. */
function Harness({ document: initial = flow }: { document?: WorkflowEditorDocument }) {
  const [document, setDocument] = useState(initial);
  return (
    <>
      <WorkflowWorkbench
        document={document}
        onDocumentChange={(next, change) => {
          emissions.push({ document: next, ...(change ? { change } : {}) });
          setDocument(next);
        }}
      />
      <pre data-testid="document-json">{JSON.stringify(document)}</pre>
    </>
  );
}

/** A host owns history and passes each change on to commitWorkflowEditorHistory. */
function HostHistoryHarness() {
  const [history, setHistory] = useState(() => createWorkflowEditorHistory(flow));
  return (
    <>
      <WorkflowWorkbench
        document={history.present}
        onDocumentChange={(next, change) =>
          setHistory((current) => commitWorkflowEditorHistory(current, next, change))
        }
        history={{
          canUndo: canUndoWorkflowEditorHistory(history),
          canRedo: history.future.length > 0,
          undo: () => setHistory(undoWorkflowEditorHistory),
          redo: () => setHistory(redoWorkflowEditorHistory),
        }}
      />
      <pre data-testid="document-json">{JSON.stringify(history.present)}</pre>
      <output data-testid="edits">{history.past.length}</output>
    </>
  );
}

function positions() {
  const document = JSON.parse(
    screen.getByTestId("document-json").textContent ?? "null",
  ) as WorkflowEditorDocument;
  return Object.fromEntries(document.nodes.map((node) => [node.id, { x: node.x, y: node.y }]));
}

function element(selector: string) {
  const found = window.document.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`${selector} is not rendered`);
  return found;
}

const surface = () => element("[data-slot='workflow-builder-surface']");
const nodeSelect = (id: string) =>
  element(
    `[data-slot="workflow-builder-node"][data-node-id="${id}"] [data-slot="workflow-node-select"]`,
  );

/** Lets a scheduled drag frame report. */
async function nextFrame() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
}

/** Drags node `id` by the given steps (screen pixels from the press), one frame each. */
async function dragNode(id: string, steps: Array<[number, number]>, release = true) {
  fireEvent.mouseDown(nodeSelect(id), { button: 0, clientX: 0, clientY: 0 });
  for (const [clientX, clientY] of steps) {
    fireEvent.mouseMove(surface(), { clientX, clientY });
    // oxlint-disable-next-line no-await-in-loop -- each move is its own frame.
    await nextFrame();
  }
  if (release) {
    const [clientX, clientY] = steps.at(-1) ?? [0, 0];
    fireEvent.mouseUp(surface(), { clientX, clientY });
    await nextFrame();
  }
}

function undo() {
  fireEvent.keyDown(window, { key: "z", ctrlKey: true });
}

afterEach(() => {
  cleanup();
  emissions = [];
});

describe("a node drag is one undo step", () => {
  test("one Undo returns a dragged node to where the drag started", async () => {
    render(<Harness document={{ ...flow, groups: [] }} />);
    const start = positions();

    await dragNode("c", [
      [-40, 30],
      [-80, 60],
      [-120, 90],
    ]);

    const end = positions();
    expect(end.c).not.toEqual(start.c);
    // Each frame is transient; the release ends the drag with one recorded change.
    expect(emissions.length).toBeGreaterThan(1);
    expect(emissions.slice(0, -1).every((emission) => emission.change?.transient)).toBe(true);
    expect(emissions.at(-1)?.change).toBeUndefined();

    undo();
    expect(positions()).toEqual(start);
  });

  test("a group drag moves every member as one step", async () => {
    render(<Harness />);
    const start = positions();

    await dragNode("a", [
      [50, 20],
      [100, 40],
    ]);

    const end = positions();
    expect(end.a!.x - start.a!.x).toBe(end.b!.x - start.b!.x);
    expect(end.a!.x).not.toBe(start.a!.x);
    undo();
    expect(positions()).toEqual(start);
  });

  test("each keyboard nudge is its own step", async () => {
    render(<Harness document={{ ...flow, groups: [] }} />);
    const start = positions();
    fireEvent.click(nodeSelect("c"));
    const node = nodeSelect("c");
    node.focus();

    fireEvent.keyDown(node, { key: "ArrowRight", shiftKey: true });
    const afterFirst = positions();
    fireEvent.keyDown(node, { key: "ArrowRight", shiftKey: true });
    expect(positions().c!.x).toBe(start.c!.x + 20);

    undo();
    expect(positions()).toEqual(afterFirst);
    undo();
    expect(positions()).toEqual(start);
  });

  test("a press that never leaves the click tolerance, or a drag released where it started, records nothing", async () => {
    render(<Harness document={{ ...flow, groups: [] }} />);
    const start = positions();
    await dragNode("b", [[60, 0]]);
    const afterFirstDrag = positions();
    expect(afterFirstDrag.b).not.toEqual(start.b);

    // Pressed and cancelled before moving.
    fireEvent.mouseDown(nodeSelect("c"), { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerCancel(surface(), { pointerId: 1 });
    await nextFrame();
    // Dragged away and back.
    await dragNode("c", [
      [-60, 40],
      [0, 0],
    ]);
    expect(positions()).toEqual(afterFirstDrag);

    // Neither added a step: the next Undo undoes the first drag.
    undo();
    expect(positions()).toEqual(start);
  });

  test("a host that owns history records the drag as one edit", async () => {
    render(<HostHistoryHarness />);
    const start = positions();

    await dragNode("c", [
      [-40, 30],
      [-80, 60],
      [-120, 90],
    ]);

    expect(positions().c).not.toEqual(start.c);
    expect(screen.getByTestId("edits").textContent).toBe("1");
    undo();
    expect(positions()).toEqual(start);
    expect(screen.getByTestId("edits").textContent).toBe("0");
  });
});

describe("transient history commits", () => {
  const moved = (x: number): WorkflowEditorDocument => ({
    ...flow,
    nodes: flow.nodes.map((node) => (node.id === "c" ? { ...node, x } : node)),
  });

  test("transient frames and the change that ends them are one edit", () => {
    let history: WorkflowEditorHistoryState = createWorkflowEditorHistory(flow);
    for (const x of [910, 920, 930]) {
      history = commitWorkflowEditorHistory(history, moved(x), { transient: true });
    }
    expect(history.past).toHaveLength(0);
    expect(history.present.nodes.find((node) => node.id === "c")?.x).toBe(930);

    history = commitWorkflowEditorHistory(history, moved(940), {
      selectionBefore: nothingSelected,
    });
    expect(history.past).toHaveLength(1);
    expect(history.gestureStart).toBeUndefined();

    history = undoWorkflowEditorHistory(history);
    expect(history.present.nodes.find((node) => node.id === "c")?.x).toBe(900);
  });

  test("a gesture that ends where it began is no edit and keeps redo", () => {
    let history = commitWorkflowEditorHistory(createWorkflowEditorHistory(flow), moved(950));
    history = undoWorkflowEditorHistory(history);
    history = commitWorkflowEditorHistory(history, moved(920), { transient: true });
    history = commitWorkflowEditorHistory(history, flow);

    expect(history.past).toHaveLength(0);
    expect(history.future).toHaveLength(1);
    expect(history.gestureStart).toBeUndefined();
  });
});
