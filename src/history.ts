import {
  canRedoEditorHistory,
  canUndoEditorHistory,
  commitEditorSnapshotHistory,
  createEditorSnapshotHistory,
  defaultEditorHistoryLimit,
  recordEditorSnapshotHistorySelectionAfter,
  redoEditorSnapshotHistory,
  undoEditorSnapshotHistory,
  type EditorSnapshotHistory,
  type EditorSnapshotHistoryInput,
  type EditorSnapshotHistoryOptions,
  type EditorSnapshotHistorySelection,
} from "@moenarch/editor-core/history";
import { createStableEditorJsonEquals } from "@moenarch/editor-core/json";

import {
  normalizeWorkflowEditorDocument,
  workflowEditorValidationPolicies,
  type WorkflowEditorDocument,
  type WorkflowEditorSelectionState,
} from "./core";

/*
 * Workflow editing history is editor-core's snapshot history (#262, #319). Core owns the stacks,
 * per-edit selection (#273), gesture coalescing (#300) and view state kept out of history (#305);
 * this module supplies only the workflow parts: document normalisation, stable-JSON document
 * equality and the viewport as the document's view state.
 */

export const defaultWorkflowEditorHistoryLimit = defaultEditorHistoryLimit;

/**
 * Undo and redo stacks of workflow documents. Alongside `past`, `present` and `future`:
 * `pastSelections` / `futureSelections` hold the selection around each edit (undo restores its
 * `before`, redo its `after`), `selection` the one that goes with `present` (absent when none was
 * recorded; ids are stored as given and editors prune them to the document they show), and
 * `gestureStart` the document before a gesture's first transient frame while one is in progress.
 */
export type WorkflowEditorHistoryState<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
> = EditorSnapshotHistory<
  WorkflowEditorDocument<TNodeData, TEdgeData>,
  WorkflowEditorSelectionState
>;

/**
 * A history as the history functions accept it. `canUndo` and `canRedo` are derived from `past`
 * and `future`, so a history a host built or stored without them is still accepted; every
 * returned history carries them.
 */
export type WorkflowEditorHistoryInput<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
> = EditorSnapshotHistoryInput<
  WorkflowEditorDocument<TNodeData, TEdgeData>,
  WorkflowEditorSelectionState
>;

/** The selection when an edit was made (undo restores it) and right after it (redo restores it). */
export type WorkflowEditorHistorySelection =
  EditorSnapshotHistorySelection<WorkflowEditorSelectionState>;

export type WorkflowEditorHistoryOptions = {
  limit?: number;
};

/**
 * Selection is recorded with an edit; a selection change never makes an edit of its own. Neither
 * does a viewport change (pan, zoom, fit, find focus): it updates `present` only, and undo and redo
 * keep the current view (#305).
 */
export type WorkflowEditorHistoryCommitOptions = WorkflowEditorHistoryOptions & {
  selectionBefore?: WorkflowEditorSelectionState;
  selectionAfter?: WorkflowEditorSelectionState;
  /**
   * Shows the document as a transient frame of a gesture in progress, such as a node drag, without
   * adding an edit (#300). The next commit without it ends the gesture: one edit from the document
   * before the gesture's first frame, or none when the gesture ends where it began. Redo stays
   * available until the gesture ends with an edit; undo or redo mid-gesture drop its frames.
   */
  transient?: boolean;
};

export function createWorkflowEditorHistory<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  return createEditorSnapshotHistory(document, historyOptions());
}

export function commitWorkflowEditorHistory<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  history: WorkflowEditorHistoryInput<TNodeData, TEdgeData>,
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  options: WorkflowEditorHistoryCommitOptions = {},
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  return commitEditorSnapshotHistory(history, document, {
    ...historyOptions<TNodeData, TEdgeData>(),
    ...options,
    // Workflow history always keeps at least the latest edit.
    limit: Math.max(1, Math.trunc(options.limit ?? defaultWorkflowEditorHistoryLimit)),
  });
}

/**
 * Replaces the selection recorded after the latest edit. For editors that learn the selection an
 * edit produced only after committing its document. Never adds an edit.
 */
export function recordWorkflowEditorHistorySelectionAfter<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  history: WorkflowEditorHistoryInput<TNodeData, TEdgeData>,
  selection: WorkflowEditorSelectionState,
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  return recordEditorSnapshotHistorySelectionAfter(history, selection);
}

export function undoWorkflowEditorHistory<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  history: WorkflowEditorHistoryInput<TNodeData, TEdgeData>,
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  return undoEditorSnapshotHistory(history, historyOptions());
}

export function redoWorkflowEditorHistory<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  history: WorkflowEditorHistoryInput<TNodeData, TEdgeData>,
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  return redoEditorSnapshotHistory(history, historyOptions());
}

export function resetWorkflowEditorHistory<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  return createWorkflowEditorHistory(document);
}

export function canUndoWorkflowEditorHistory<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(history: WorkflowEditorHistoryInput<TNodeData, TEdgeData>) {
  return canUndoEditorHistory(history);
}

export function canRedoWorkflowEditorHistory<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(history: WorkflowEditorHistoryInput<TNodeData, TEdgeData>) {
  return canRedoEditorHistory(history);
}

// Editing history holds user documents, so it keeps import-policy warnings rather than dropping them.
const historyValidation = { policy: workflowEditorValidationPolicies.import };
const documentsEqual = createStableEditorJsonEquals<WorkflowEditorDocument<unknown, unknown>>();

function historyOptions<TNodeData, TEdgeData>(): EditorSnapshotHistoryOptions<
  WorkflowEditorDocument<TNodeData, TEdgeData>
> {
  return {
    normalize: (document) => normalizeWorkflowEditorDocument(document, historyValidation).document,
    equals: documentsEqual,
    // The viewport is view state, never part of an edit (#305).
    withView: (document, viewSource) =>
      document.viewport === viewSource.viewport
        ? document
        : { ...document, viewport: viewSource.viewport },
  };
}
