/**
 * Editor-family conformance (#165, editor-core#3): runs `checkEditorConformanceSuite` from
 * `@moenarch/editor-core/conformance` against Workflow Editor's public entry points
 * (`@moritzbrantner/workflow-editor`, `/history`, `/persistence`, `/react`).
 *
 * Every capability the suite offers is either adapted below or listed in
 * `notApplicableCapabilities` with the reason it is not adapted. Domain rules stay in this repo;
 * the adapter only maps workflow commands onto the suite's generic mechanics.
 */
import { act, cleanup, renderHook } from "@testing-library/react";
import {
  checkEditorConformanceSuite,
  type EditorConformanceImportDiagnostic,
  type EditorConformanceSuite,
} from "@moenarch/editor-core/conformance";
import { afterEach, describe, expect, test } from "vitest";

import {
  addWorkflowEditorNode,
  commitWorkflowEditorHistory,
  connectWorkflowEditorNodes,
  createWorkflowEditorGroup,
  createWorkflowEditorHistory,
  moveWorkflowEditorGroup,
  normalizeWorkflowEditorDocument,
  normalizeWorkflowEditorSelection,
  redoWorkflowEditorHistory,
  removeWorkflowEditorSelection,
  undoWorkflowEditorHistory,
  updateWorkflowEditorNode,
  WorkflowEditorDocumentValidationError,
  type WorkflowEditorConnectionInput,
  type WorkflowEditorDocument,
  type WorkflowEditorHistoryState,
  type WorkflowEditorNode,
  type WorkflowEditorSelectionState,
} from "./index";
import {
  activeWorkflowEditorEntry,
  buildWorkflowEditorDocumentFile,
  createWorkflowEditorEntry,
  createWorkflowEditorLibrary,
  parseWorkflowEditorDocumentFile,
  parseWorkflowEditorLibrary,
} from "./persistence";
import { useWorkflowWorkbenchController } from "./react";

type Document = WorkflowEditorDocument;

type Action =
  | { type: "add-node"; node: WorkflowEditorNode }
  | { type: "connect"; connection: WorkflowEditorConnectionInput }
  | { type: "move-node"; nodeId: string; x: number; y: number }
  | { type: "update-node"; nodeId: string; patch: Partial<WorkflowEditorNode> }
  | { type: "group"; groupId: string; nodeIds: string[] }
  | { type: "select"; selection: WorkflowEditorSelectionState }
  | { type: "delete-selection"; selection: WorkflowEditorSelectionState };

const exportedAt = "2026-01-01T00:00:00.000Z";

function selectNodes(...nodeIds: string[]): WorkflowEditorSelectionState {
  return { nodeIds, edgeIds: [], primary: { type: "node", id: nodeIds.at(-1)! } };
}

/**
 * The editor only ever holds normalized documents (library entries, imports and history all
 * normalize on entry), so the suite starts from one.
 */
function createDocument(): Document {
  return normalized({
    nodes: [
      {
        id: "source",
        label: "Source",
        x: 0,
        y: 0,
        outputs: [{ id: "out", label: "Out", type: { kind: "string" } }],
        data: { plugin: { opaque: [1, "two", null] } },
      },
      {
        id: "sink",
        label: "Sink",
        x: 320,
        y: 0,
        inputs: [{ id: "in", label: "In", type: { kind: "string" } }],
      },
      { id: "note", label: "Note", x: 0, y: 240 },
    ],
    edges: [],
  });
}

/** Every action targets nodes of the initial document, so each command also runs on its own. */
const actions: readonly Action[] = [
  {
    type: "add-node",
    node: {
      id: "transform",
      label: "Transform",
      x: 160,
      y: 120,
      inputs: [{ id: "in", label: "In", type: { kind: "string" } }],
      outputs: [{ id: "out", label: "Out", type: { kind: "string" } }],
    },
  },
  {
    type: "connect",
    connection: {
      sourceNodeId: "source",
      sourcePortId: "out",
      targetNodeId: "sink",
      targetPortId: "in",
    },
  },
  { type: "select", selection: selectNodes("sink") },
  { type: "move-node", nodeId: "source", x: 40, y: 80 },
  {
    type: "update-node",
    nodeId: "sink",
    patch: { label: "Result", data: { custom: { nested: { flag: true } } } },
  },
  { type: "group", groupId: "pipeline", nodeIds: ["source", "sink"] },
  { type: "delete-selection", selection: selectNodes("note") },
];

/** Applies an action through the workflow commands the editor and workbench commit. */
function apply(document: Document, action: Action): Document {
  switch (action.type) {
    case "add-node":
      return addWorkflowEditorNode(document, action.node);
    case "connect":
      return connectWorkflowEditorNodes(document, action.connection);
    case "move-node":
      return updateWorkflowEditorNode(document, action.nodeId, { x: action.x, y: action.y });
    case "update-node":
      return updateWorkflowEditorNode(document, action.nodeId, action.patch);
    case "group":
      return createWorkflowEditorGroup(document, action.nodeIds, { id: action.groupId });
    case "select":
      // Selection is editor state, never part of the Workflow Document.
      return document;
    case "delete-selection":
      return removeWorkflowEditorSelection(document, action.selection);
  }
}

function normalized(document: Document): Document {
  return normalizeWorkflowEditorDocument(document).document;
}

const customDataCases = [
  {
    name: "opaque node data and plugin metadata",
    document: normalized({
      nodes: [
        {
          id: "plugin",
          label: "Plugin node",
          x: 0,
          y: 0,
          data: {
            unknownPlugin: { version: 3, settings: { nested: [{ deep: true }, null, "ü"] } },
            emptyObject: {},
            emptyArray: [],
            zero: 0,
            negative: -1.5,
          },
          metadata: { "x-vendor": { trace: ["a", "b"] } },
        },
      ],
      edges: [],
    }),
  },
  {
    name: "opaque edge data and metadata",
    document: normalized({
      nodes: [
        {
          id: "a",
          label: "A",
          x: 0,
          y: 0,
          outputs: [{ id: "out", label: "Out", type: { kind: "string" } }],
        },
        {
          id: "b",
          label: "B",
          x: 200,
          y: 0,
          inputs: [{ id: "in", label: "In", type: { kind: "string" } }],
        },
      ],
      edges: [
        {
          id: "a-b",
          sourceNodeId: "a",
          sourcePortId: "out",
          targetNodeId: "b",
          targetPortId: "in",
          data: { routing: { waypoints: [{ x: 1, y: 2 }] }, label: null },
          metadata: { "x-vendor": true },
        },
      ],
    }),
  },
];

/** Library entries are what autosave writes: `saveLibrary` stores exactly this JSON. */
function serializeLibrary(document: Document): string {
  return JSON.stringify(
    createWorkflowEditorLibrary({
      documents: [
        createWorkflowEditorEntry({
          id: "entry",
          name: "Conformance",
          createdAt: exportedAt,
          document,
        }),
      ],
      activeDocumentId: "entry",
    }),
  );
}

function parseLibrary(raw: string): Document {
  const result = parseWorkflowEditorLibrary(raw);
  if (result.status !== "loaded") {
    throw new Error(`Stored library did not load: ${result.status}`);
  }
  const entry = activeWorkflowEditorEntry(result.library);
  if (!entry) {
    throw new Error("Stored library has no active entry");
  }
  return entry.document;
}

/** The editor's document-file import: a rejected file leaves the open document untouched. */
function attemptDocumentImport(document: Document, text: string) {
  try {
    return { document: parseWorkflowEditorDocumentFile(text).document, diagnostics: [] };
  } catch (error) {
    const diagnostics: EditorConformanceImportDiagnostic[] =
      error instanceof WorkflowEditorDocumentValidationError
        ? error.diagnostics.map(({ message, path }) => ({ message, path }))
        : [{ message: error instanceof Error ? error.message : String(error) }];
    return { document, diagnostics };
  }
}

function documentFileText(document: unknown, overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    format: "@moritzbrantner/workflow-editor/document",
    version: 1,
    exportedAt,
    document,
    ...overrides,
  });
}

/**
 * Runs one suite action as the registered workbench command through the public
 * `useWorkflowWorkbenchController`, returning the document it emits (or the input when it emits
 * none). Selection-dependent commands first select their targets, as the canvas does.
 */
function executeWorkbenchCommand(document: Document, action: Action, readOnly: boolean): Document {
  let emitted: Document | undefined;
  const { result, unmount } = renderHook(() =>
    useWorkflowWorkbenchController({
      document,
      readOnly,
      nodeTemplates: [{ id: "transform", label: "Transform" }],
      onDocumentChange: (next) => {
        emitted = next;
      },
    }),
  );
  const run = (command: () => void) => act(command);
  const select = (selection: WorkflowEditorSelectionState) =>
    run(() => result.current.actions.setSelection(selection));

  switch (action.type) {
    case "add-node":
      run(() =>
        result.current.actions.addTemplateNode(result.current.palette.items[0]!, {
          x: action.node.x,
          y: action.node.y,
        }),
      );
      break;
    case "connect":
      run(() =>
        result.current.actions.updateDocument(
          connectWorkflowEditorNodes(result.current.document, action.connection),
        ),
      );
      break;
    case "move-node":
      select(selectNodes(action.nodeId));
      run(() => result.current.actions.updateSelectedNode({ x: action.x, y: action.y }));
      break;
    case "update-node":
      select(selectNodes(action.nodeId));
      run(() => result.current.actions.updateSelectedNode(action.patch));
      break;
    case "group":
      select(selectNodes(...action.nodeIds));
      run(() => result.current.actions.groupSelection());
      break;
    case "select":
      select(action.selection);
      break;
    case "delete-selection":
      select(action.selection);
      run(() => result.current.actions.deleteSelection());
      break;
  }
  unmount();
  return emitted ?? document;
}

/** The editor's undo stack and the selection it shows. Selecting never enters `history`. */
type EditorHistory = {
  history: WorkflowEditorHistoryState;
  selection: WorkflowEditorSelectionState;
};

const emptySelection: WorkflowEditorSelectionState = { nodeIds: [], edgeIds: [] };

/**
 * Commits as WorkflowEditor does: the edit records the shown selection before it and the
 * selection the command produces after it.
 */
function commit(
  state: EditorHistory,
  document: Document,
  selectionAfter = normalizeWorkflowEditorSelection(document, state.selection),
): EditorHistory {
  const history = commitWorkflowEditorHistory(state.history, document, {
    selectionBefore: state.selection,
    selectionAfter,
  });
  return history === state.history ? state : { history, selection: selectionAfter };
}

/** Selection-dependent commands first select their targets, as the canvas does. */
function applyToHistory(state: EditorHistory, action: Action): EditorHistory {
  const document = apply(state.history.present, action);
  switch (action.type) {
    case "select":
      return { ...state, selection: action.selection };
    case "add-node":
      return commit(state, document, selectNodes(action.node.id));
    case "connect":
      return commit(state, document);
    case "move-node":
    case "update-node":
      return commit({ ...state, selection: selectNodes(action.nodeId) }, document);
    case "group":
      return commit({ ...state, selection: selectNodes(...action.nodeIds) }, document);
    case "delete-selection":
      return commit({ ...state, selection: action.selection }, document, emptySelection);
  }
}

/** Undo and redo restore the selection recorded with the edit, as WorkflowEditor does. */
function restore(state: EditorHistory, history: WorkflowEditorHistoryState): EditorHistory {
  return { history, selection: history.selection ?? state.selection };
}

const suite: EditorConformanceSuite<
  Document,
  Action,
  EditorHistory,
  string,
  string,
  WorkflowEditorSelectionState,
  string
> = {
  createDocument,
  actions,
  apply,
  normalization: { normalize: normalized },
  // `/history` is the editor's undo stack; undo and redo restore selection with it (#273).
  history: {
    // A non-empty starting selection keeps the selection check from passing vacuously.
    create: (document) => ({
      history: createWorkflowEditorHistory(document),
      selection: selectNodes("note"),
    }),
    apply: applyToHistory,
    undo: (state) => restore(state, undoWorkflowEditorHistory(state.history)),
    redo: (state) => restore(state, redoWorkflowEditorHistory(state.history)),
    getDocument: (state) => state.history.present,
    // The editor shows the selection pruned to the document it shows.
    getSelection: (state) =>
      normalizeWorkflowEditorSelection(state.history.present, state.selection),
  },
  // Export / import of a single document file.
  serialization: {
    serialize: (document) =>
      JSON.stringify(buildWorkflowEditorDocumentFile(document, { exportedAt })),
    parse: (text) => parseWorkflowEditorDocumentFile(text).document,
    cases: customDataCases,
  },
  // The stored Workflow Library that autosave writes and the editor reloads.
  persistence: {
    serialize: serializeLibrary,
    parse: parseLibrary,
    cases: customDataCases,
  },
  invalidImports: {
    cases: [
      { name: "malformed JSON", input: "{ not json" },
      { name: "not a workflow document file", input: JSON.stringify({ nodes: [], edges: [] }) },
      {
        name: "unsupported future file version",
        input: documentFileText(createDocument(), { version: 2 }),
      },
      {
        name: "duplicate node ids",
        input: documentFileText({
          nodes: [
            { id: "a", label: "A", x: 0, y: 0 },
            { id: "a", label: "A again", x: 10, y: 0 },
          ],
          edges: [],
        }),
      },
      {
        name: "cyclic workflow",
        input: documentFileText({
          nodes: [
            {
              id: "a",
              label: "A",
              x: 0,
              y: 0,
              inputs: [{ id: "in", label: "In", type: { kind: "string" } }],
              outputs: [{ id: "out", label: "Out", type: { kind: "string" } }],
            },
            {
              id: "b",
              label: "B",
              x: 200,
              y: 0,
              inputs: [{ id: "in", label: "In", type: { kind: "string" } }],
              outputs: [{ id: "out", label: "Out", type: { kind: "string" } }],
            },
          ],
          edges: [
            {
              id: "ab",
              sourceNodeId: "a",
              sourcePortId: "out",
              targetNodeId: "b",
              targetPortId: "in",
            },
            {
              id: "ba",
              sourceNodeId: "b",
              sourcePortId: "out",
              targetNodeId: "a",
              targetPortId: "in",
            },
          ],
        }),
      },
    ],
    attempt: attemptDocumentImport,
  },
  // Each suite action runs as the registered workbench command on a read-only workbench.
  readOnly: {
    execute: (document, action) => executeWorkbenchCommand(document, action, true),
  },
  /**
   * The node and group drags are graph-editor gestures (graph-editor#80 checks the gesture
   * itself). What Workflow Editor owns is the commit: a cancelled gesture hands back the restored
   * document, and committing that must not create an undo entry.
   */
  interactions: {
    cancelled: [
      {
        name: "node drag cancelled: restored positions are committed",
        cancel: (state) => commit(state, structuredClone(state.history.present)),
      },
      {
        name: "group drag cancelled: returned to its origin",
        cancel: (state) =>
          commit(state, moveWorkflowEditorGroup(state.history.present, "pipeline", { x: 0, y: 0 })),
      },
      {
        name: "connection drag dropped on an incompatible port",
        cancel: (state) =>
          commit(
            state,
            connectWorkflowEditorNodes(state.history.present, {
              sourceNodeId: "transform",
              sourcePortId: "out",
              targetNodeId: "source",
              targetPortId: "missing",
            }),
          ),
      },
    ],
  },
};

/**
 * Capabilities without an adapter, and why. Adding one of these adapters means removing it here.
 */
const notApplicableCapabilities = {
  migration:
    "No versioned migration exists: the document file and the stored library are both at schema " +
    "version 1, a future version is rejected (covered by invalidImports), and a migration hook is " +
    "added only when a real version 2 exists (DECISION-ATLAS, storage recovery).",
  dirtyState:
    "Dirty tracking exists only as WorkflowEditor's autosave status (`saveState`), which is " +
    "cleared by an asynchronous storage write settling. There is no synchronous headless " +
    "dirty/markSaved API the suite's synchronous adapter could drive without inventing one.",
} as const;

afterEach(() => {
  cleanup();
});

describe("editor-core conformance", () => {
  test("Workflow Editor passes the editor-family conformance suite", () => {
    const result = checkEditorConformanceSuite(suite);
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
  });

  test("records every capability it does not adapt", () => {
    expect(suite.history?.getSelection).toBeDefined();
    expect(suite.migration).toBeUndefined();
    expect(suite.dirtyState).toBeUndefined();
    for (const reason of Object.values(notApplicableCapabilities)) {
      expect(reason.length).toBeGreaterThan(0);
    }
  });

  test("the read-only adapter reaches commands that do edit when the workbench is writable", () => {
    // Guards against a vacuous read-only check: the same commands must change the document.
    for (const action of actions.filter((candidate) => candidate.type !== "select")) {
      const document = createDocument();
      expect(executeWorkbenchCommand(document, action, false), action.type).not.toEqual(document);
    }
  });

  test("the conformance adapter detects a cancelled interaction that enters history", () => {
    // Guards against a vacuous interaction check: committing a real drag must be reported.
    const result = checkEditorConformanceSuite({
      ...suite,
      interactions: {
        cancelled: [
          {
            name: "uncancelled drag",
            cancel: (state) =>
              commit(state, updateWorkflowEditorNode(state.history.present, "source", { x: 999 })),
          },
        ],
      },
    });
    expect(result.issues.map((issue) => issue.capability)).toContain("interaction");
  });

  test("the conformance adapter detects undo and redo that leave selection alone", () => {
    // Guards against a vacuous selection check: history that keeps the current selection fails.
    const history = suite.history!;
    const result = checkEditorConformanceSuite({
      ...suite,
      history: {
        ...history,
        undo: (state) => ({ ...state, history: undoWorkflowEditorHistory(state.history) }),
        redo: (state) => ({ ...state, history: redoWorkflowEditorHistory(state.history) }),
      },
    });
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          capability: "history",
          message: expect.stringContaining("initial selection"),
        }),
      ]),
    );
  });
});
