import { describe, expect, test } from "vitest";

import {
  addWorkflowEditorNode,
  normalizeWorkflowEditorDocument,
  type WorkflowEditorDocument,
} from "@moritzbrantner/workflow-editor/core";
import {
  canRedoWorkflowEditorHistory,
  canUndoWorkflowEditorHistory,
  commitWorkflowEditorHistory,
  createWorkflowEditorHistory,
  recordWorkflowEditorHistorySelectionAfter,
  redoWorkflowEditorHistory,
  resetWorkflowEditorHistory,
  undoWorkflowEditorHistory,
} from "@moritzbrantner/workflow-editor/history";

const document: WorkflowEditorDocument = normalizeWorkflowEditorDocument({
  nodes: [
    {
      id: "input",
      label: "Input",
      x: 0,
      y: 0,
      outputs: [{ id: "out", label: "Out", type: { kind: "string" } }],
    },
    {
      id: "transform",
      label: "Transform",
      x: 240,
      y: 0,
      inputs: [{ id: "in", label: "In", type: { kind: "string" } }],
      outputs: [{ id: "out", label: "Out", type: { kind: "string" } }],
    },
    {
      id: "output",
      label: "Output",
      x: 480,
      y: 0,
      inputs: [{ id: "in", label: "In", type: { kind: "string" } }],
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
  ],
}).document;

describe("@moritzbrantner/workflow-editor history", () => {
  test("commits, ignores unchanged documents, undoes, redoes, resets, and limits history", () => {
    const nextDocument = addWorkflowEditorNode(document, {
      id: "review",
      label: "Review",
      x: 300,
      y: 120,
    });
    let history = createWorkflowEditorHistory(document);

    history = commitWorkflowEditorHistory(history, document);
    expect(history.past).toHaveLength(0);

    history = commitWorkflowEditorHistory(history, nextDocument, { limit: 1 });
    history = commitWorkflowEditorHistory(
      history,
      addWorkflowEditorNode(nextDocument, { id: "done", label: "Done", x: 480, y: 120 }),
      { limit: 1 },
    );
    expect(history.past).toHaveLength(1);
    expect(canUndoWorkflowEditorHistory(history)).toBe(true);

    history = undoWorkflowEditorHistory(history);
    expect(history.present.nodes.map((node) => node.id)).toContain("review");
    expect(history.present.nodes.map((node) => node.id)).not.toContain("done");
    expect(canRedoWorkflowEditorHistory(history)).toBe(true);

    history = redoWorkflowEditorHistory(history);
    expect(history.present.nodes.map((node) => node.id)).toContain("done");

    history = resetWorkflowEditorHistory(document);
    expect(canUndoWorkflowEditorHistory(history)).toBe(false);
    expect(canRedoWorkflowEditorHistory(history)).toBe(false);
  });
});

describe("@moritzbrantner/workflow-editor history selection (#273)", () => {
  const select = (...nodeIds: string[]) => ({
    nodeIds,
    edgeIds: [],
    ...(nodeIds.length > 0 ? { primary: { type: "node" as const, id: nodeIds.at(-1)! } } : {}),
  });
  const withReview = addWorkflowEditorNode(document, {
    id: "review",
    label: "Review",
    x: 300,
    y: 120,
  });
  const withDone = addWorkflowEditorNode(withReview, { id: "done", label: "Done", x: 480, y: 120 });

  test("undo restores the selection before each edit and redo the selection after it", () => {
    let history = createWorkflowEditorHistory(document);
    expect(history.selection).toBeUndefined();

    history = commitWorkflowEditorHistory(history, withReview, {
      selectionBefore: select("input"),
      selectionAfter: select("review"),
    });
    expect(history.selection).toEqual(select("review"));
    history = commitWorkflowEditorHistory(history, withDone, {
      selectionBefore: select("transform"),
      selectionAfter: select("done"),
    });

    history = undoWorkflowEditorHistory(history);
    expect(history.present).toEqual(withReview);
    expect(history.selection).toEqual(select("transform"));
    history = undoWorkflowEditorHistory(history);
    expect(history.present).toEqual(document);
    expect(history.selection).toEqual(select("input"));

    history = redoWorkflowEditorHistory(history);
    expect(history.selection).toEqual(select("review"));
    history = redoWorkflowEditorHistory(history);
    expect(history.present).toEqual(withDone);
    expect(history.selection).toEqual(select("done"));
  });

  test("undoing a delete reselects the deleted node; redoing clears it again", () => {
    const withoutOutput = normalizeWorkflowEditorDocument({
      ...document,
      nodes: document.nodes.filter((node) => node.id !== "output"),
    }).document;
    let history = commitWorkflowEditorHistory(
      createWorkflowEditorHistory(document),
      withoutOutput,
      {
        selectionBefore: select("output"),
        selectionAfter: select(),
      },
    );

    history = undoWorkflowEditorHistory(history);
    expect(history.present.nodes.map((node) => node.id)).toContain("output");
    expect(history.selection).toEqual(select("output"));
    history = redoWorkflowEditorHistory(history);
    expect(history.selection).toEqual(select());
  });

  test("a selection change alone never makes an edit", () => {
    const history = createWorkflowEditorHistory(document);
    const next = commitWorkflowEditorHistory(history, document, {
      selectionBefore: select(),
      selectionAfter: select("input"),
    });
    expect(next).toBe(history);
    expect(canUndoWorkflowEditorHistory(next)).toBe(false);
  });

  test("records the selection an edit produced after its document was committed", () => {
    let history = commitWorkflowEditorHistory(createWorkflowEditorHistory(document), withReview, {
      selectionBefore: select("input"),
      selectionAfter: select("input"),
    });
    history = recordWorkflowEditorHistorySelectionAfter(history, select("review"));
    expect(history.past).toHaveLength(1);
    expect(history.selection).toEqual(select("review"));

    history = redoWorkflowEditorHistory(undoWorkflowEditorHistory(history));
    expect(history.selection).toEqual(select("review"));
    // Without an edit there is nothing to record against.
    const fresh = createWorkflowEditorHistory(document);
    expect(recordWorkflowEditorHistorySelectionAfter(fresh, select("input"))).toBe(fresh);
  });

  test("keeps selections aligned with documents under the history limit", () => {
    let history = createWorkflowEditorHistory(document);
    history = commitWorkflowEditorHistory(history, withReview, {
      limit: 1,
      selectionBefore: select("input"),
      selectionAfter: select("review"),
    });
    history = commitWorkflowEditorHistory(history, withDone, {
      limit: 1,
      selectionBefore: select("review"),
      selectionAfter: select("done"),
    });
    expect(history.past).toHaveLength(1);
    expect(history.pastSelections).toHaveLength(1);

    history = undoWorkflowEditorHistory(history);
    expect(history.present).toEqual(withReview);
    expect(history.selection).toEqual(select("review"));
  });

  test("edits without a recorded selection restore none", () => {
    // Includes histories built by hosts before selections were recorded.
    const legacy = { past: [document], present: withReview, future: [] };
    const undone = undoWorkflowEditorHistory(legacy);
    expect(undone.present).toEqual(document);
    expect(undone.selection).toBeUndefined();
    expect(redoWorkflowEditorHistory(undone).selection).toBeUndefined();

    const unrecorded = commitWorkflowEditorHistory(
      createWorkflowEditorHistory(document),
      withReview,
    );
    expect(undoWorkflowEditorHistory(unrecorded).selection).toBeUndefined();
  });
});

describe("@moritzbrantner/workflow-editor history viewport (#305)", () => {
  const view = (x: number, zoom = 1) => ({ x, y: 0, zoom });
  const panned = <T extends WorkflowEditorDocument>(value: T, x: number, zoom = 1): T => ({
    ...value,
    viewport: view(x, zoom),
  });
  const grouped = normalizeWorkflowEditorDocument({
    ...document,
    groups: [{ id: "flow", label: "Flow", nodeIds: ["input", "transform"], minimized: true }],
  }).document;
  const expanded = normalizeWorkflowEditorDocument({
    ...document,
    groups: [{ id: "flow", label: "Flow", nodeIds: ["input", "transform"] }],
  }).document;

  test("a viewport change updates the stored document without adding an edit", () => {
    let history = createWorkflowEditorHistory(document);
    history = commitWorkflowEditorHistory(history, panned(document, 40));
    history = commitWorkflowEditorHistory(history, panned(document, 40, 1.5));
    expect(canUndoWorkflowEditorHistory(history)).toBe(false);
    expect(history.present.viewport).toEqual(view(40, 1.5));

    const unchanged = commitWorkflowEditorHistory(history, panned(document, 40, 1.5));
    expect(unchanged).toBe(history);
  });

  test("undo after an edit and a pan reverts the edit and keeps the view; redo keeps it too", () => {
    const withReview = addWorkflowEditorNode(document, {
      id: "review",
      label: "Review",
      x: 0,
      y: 0,
    });
    let history = createWorkflowEditorHistory(panned(document, 0));
    history = commitWorkflowEditorHistory(history, panned(withReview, 0));
    history = commitWorkflowEditorHistory(history, panned(withReview, 120));
    expect(history.past).toHaveLength(1);

    history = undoWorkflowEditorHistory(history);
    expect(history.present.nodes.map((node) => node.id)).not.toContain("review");
    expect(history.present.viewport).toEqual(view(120));
    expect(canUndoWorkflowEditorHistory(history)).toBe(false);

    history = commitWorkflowEditorHistory(history, panned(document, 300));
    expect(canRedoWorkflowEditorHistory(history)).toBe(true);
    history = redoWorkflowEditorHistory(history);
    expect(history.present.nodes.map((node) => node.id)).toContain("review");
    expect(history.present.viewport).toEqual(view(300));
  });

  test("find that expands a collapsed group, then focuses, is one undo step", () => {
    let history = createWorkflowEditorHistory(panned(grouped, 0));
    history = commitWorkflowEditorHistory(history, panned(expanded, 0));
    history = commitWorkflowEditorHistory(history, panned(expanded, -200, 1.25));
    expect(history.past).toHaveLength(1);

    history = undoWorkflowEditorHistory(history);
    expect(history.present.groups?.[0]?.minimized).toBe(true);
    expect(history.present.viewport).toEqual(view(-200, 1.25));
    expect(canUndoWorkflowEditorHistory(history)).toBe(false);
  });

  test("a gesture that only moved the view ends without an edit and keeps the view", () => {
    const moved = {
      ...document,
      nodes: document.nodes.map((node) => (node.id === "input" ? { ...node, x: 60 } : node)),
    };
    let history = createWorkflowEditorHistory(document);
    history = commitWorkflowEditorHistory(history, panned(moved, 0), { transient: true });
    history = commitWorkflowEditorHistory(history, panned(document, 80));
    expect(canUndoWorkflowEditorHistory(history)).toBe(false);
    expect(history.gestureStart).toBeUndefined();
    expect(history.present.nodes[0]?.x).toBe(0);
    expect(history.present.viewport).toEqual(view(80));
  });
});

describe("@moritzbrantner/workflow-editor history flags (#262)", () => {
  const withReview = addWorkflowEditorNode(document, {
    id: "review",
    label: "Review",
    x: 300,
    y: 120,
  });

  test("every returned history carries canUndo and canRedo matching its stacks", () => {
    let history = createWorkflowEditorHistory(document);
    expect(history).toMatchObject({ canUndo: false, canRedo: false });

    history = commitWorkflowEditorHistory(history, withReview);
    expect(history).toMatchObject({ canUndo: true, canRedo: false });

    history = undoWorkflowEditorHistory(history);
    expect(history).toMatchObject({ canUndo: false, canRedo: true });

    history = redoWorkflowEditorHistory(history);
    expect(history).toMatchObject({ canUndo: true, canRedo: false });
  });

  test("a history stored without the flags gains them", () => {
    const stored = { past: [document], present: withReview, future: [] };
    expect(canUndoWorkflowEditorHistory(stored)).toBe(true);
    expect(commitWorkflowEditorHistory(stored, withReview)).toMatchObject({
      canUndo: true,
      canRedo: false,
    });
    expect(
      recordWorkflowEditorHistorySelectionAfter(stored, { nodeIds: [], edgeIds: [] }),
    ).toMatchObject({ canUndo: true, canRedo: false });
  });
});
