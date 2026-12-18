import {
  canRedoEditorHistory,
  canUndoEditorHistory,
  commitEditorSnapshotHistory,
  createEditorSnapshotHistory,
  defaultEditorHistoryLimit,
  redoEditorSnapshotHistory,
  undoEditorSnapshotHistory,
  type EditorSnapshotHistory,
} from "@moenarch/editor-core/history";
import { createStableEditorJsonEquals } from "@moenarch/editor-core/json";

import {
  normalizeWorkflowEditorDocument,
  workflowEditorValidationPolicies,
  type WorkflowEditorDocument,
  type WorkflowEditorSelectionState,
} from "./core";

// Editing history holds user documents, so it keeps import-policy warnings rather than dropping them.
const historyValidation = { policy: workflowEditorValidationPolicies.import };

export const defaultWorkflowEditorHistoryLimit = defaultEditorHistoryLimit;

/*
 * The undo stacks are editor-core's snapshot history (#262): `past`, `present` and `future` are
 * created, pushed, bounded and popped by `@moenarch/editor-core/history`, and documents compare
 * by stable JSON. Core's snapshot history cannot express the rest, so it stays here, layered
 * around the core calls:
 * - per-edit selection (#273): undo restores the selection before an edit, redo the one after it;
 * - transient gesture frames coalescing into one edit (#300);
 * - the viewport as view state (#305): a viewport-only change updates `present` without an edit
 *   (core's `equals` hook can only skip such a commit, dropping the new view), and undo and redo
 *   keep the current view (core restores the stored snapshot whole).
 * editor-core#117 asks core for these; this wrapper can then shrink.
 */

export type WorkflowEditorHistoryState<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
> = EditorSnapshotHistory<WorkflowEditorDocument<TNodeData, TEdgeData>> & {
  /**
   * The selection around each undoable edit, aligned with `past`: entry `i` belongs to the edit
   * that replaced `past[i]`. `null` (or a missing entry) records no selection for that edit.
   */
  readonly pastSelections?: ReadonlyArray<WorkflowEditorHistorySelection | null>;
  /**
   * The selection around each redoable edit, aligned with `future`: entry `i` belongs to the edit
   * that produces `future[i]`.
   */
  readonly futureSelections?: ReadonlyArray<WorkflowEditorHistorySelection | null>;
  /**
   * The selection recorded with `present`: the edit's selection after it once committed or redone,
   * the undone edit's selection before it once undone. Absent when none was recorded; the editor
   * then keeps its current selection. Ids are stored as given: editors prune them to the document
   * they show.
   */
  readonly selection?: WorkflowEditorSelectionState;
  /**
   * While `present` shows transient frames of a gesture in progress, such as a node drag (#300):
   * the document before its first frame. The next commit without `transient` ends the gesture as
   * one edit from this document.
   */
  readonly gestureStart?: WorkflowEditorDocument<TNodeData, TEdgeData>;
};

/**
 * A history as the history functions accept it. `canUndo` and `canRedo` are derived from `past`
 * and `future`, so a history a host built or stored without them is still accepted; every
 * returned history carries them.
 */
export type WorkflowEditorHistoryInput<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
> = Omit<WorkflowEditorHistoryState<TNodeData, TEdgeData>, "canUndo" | "canRedo"> & {
  readonly canUndo?: boolean;
  readonly canRedo?: boolean;
};

/** The selection when an edit was made (undo restores it) and right after it (redo restores it). */
export type WorkflowEditorHistorySelection = {
  before: WorkflowEditorSelectionState;
  after: WorkflowEditorSelectionState;
};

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
   * available until the gesture ends with an edit.
   */
  transient?: boolean;
};

export function createWorkflowEditorHistory<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  return createEditorSnapshotHistory(document, { normalize: normalizeHistoryDocument });
}

export function commitWorkflowEditorHistory<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  history: WorkflowEditorHistoryInput<TNodeData, TEdgeData>,
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  options: WorkflowEditorHistoryCommitOptions = {},
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  const nextDocument = normalizeHistoryDocument(document);
  if (options.transient) {
    return withHistoryFlags(
      documentsEqual(history.present, nextDocument)
        ? history
        : {
            ...history,
            present: nextDocument,
            gestureStart: history.gestureStart ?? history.present,
          },
    );
  }
  const { gestureStart, ...settled } = history;
  const start = gestureStart ?? history.present;
  if (documentsEqual(withViewportOf(start, nextDocument), nextDocument)) {
    // A gesture that ends where it began is no edit, and neither is a viewport change (#305).
    const present = documentsEqual(start, nextDocument) ? start : nextDocument;
    if (gestureStart) {
      return withHistoryFlags({ ...settled, present });
    }
    return withHistoryFlags(present === history.present ? history : { ...history, present });
  }

  const limit = Math.max(1, Math.trunc(options.limit ?? defaultWorkflowEditorHistoryLimit));
  const before = options.selectionBefore ?? options.selectionAfter;
  const after = options.selectionAfter ?? options.selectionBefore;
  const entry = before && after ? { before, after } : null;
  // The edit runs from the gesture's start, so that is the snapshot core pushes onto `past`.
  const committed = commitEditorSnapshotHistory(
    withHistoryFlags({ past: history.past, present: start, future: history.future }),
    nextDocument,
    { limit },
  );
  return withPresentSelection(
    {
      ...committed,
      pastSelections: [...pastSelectionsOf(history), entry].slice(-limit),
      futureSelections: [],
    },
    entry?.after,
  );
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
  if (history.past.length === 0) {
    return withHistoryFlags(history);
  }

  const pastSelections = pastSelectionsOf(history);
  const latest = pastSelections.at(-1);
  return withHistoryFlags({
    ...history,
    pastSelections: [
      ...pastSelections.slice(0, -1),
      { before: latest?.before ?? selection, after: selection },
    ],
    selection,
  });
}

export function undoWorkflowEditorHistory<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  history: WorkflowEditorHistoryInput<TNodeData, TEdgeData>,
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  const current = withHistoryFlags(history);
  if (!canUndoEditorHistory(current)) {
    return current;
  }

  const undone = undoEditorSnapshotHistory(current);
  const pastSelections = pastSelectionsOf(history);
  const entry = pastSelections.at(-1) ?? null;
  return withPresentSelection(
    {
      ...undone,
      present: withViewportOf(undone.present, history.present),
      pastSelections: pastSelections.slice(0, -1),
      futureSelections: [entry, ...futureSelectionsOf(history)],
    },
    entry?.before,
  );
}

export function redoWorkflowEditorHistory<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  history: WorkflowEditorHistoryInput<TNodeData, TEdgeData>,
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  const current = withHistoryFlags(history);
  if (!canRedoEditorHistory(current)) {
    return current;
  }

  const redone = redoEditorSnapshotHistory(current);
  const futureSelections = futureSelectionsOf(history);
  const entry = futureSelections[0] ?? null;
  return withPresentSelection(
    {
      ...redone,
      present: withViewportOf(redone.present, history.present),
      pastSelections: [...pastSelectionsOf(history), entry],
      futureSelections: futureSelections.slice(1),
    },
    entry?.after,
  );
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
  return canUndoEditorHistory(withHistoryFlags(history));
}

export function canRedoWorkflowEditorHistory<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(history: WorkflowEditorHistoryInput<TNodeData, TEdgeData>) {
  return canRedoEditorHistory(withHistoryFlags(history));
}

function normalizeHistoryDocument<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  return normalizeWorkflowEditorDocument(document, historyValidation).document;
}

const documentsEqual = createStableEditorJsonEquals<unknown>();

/**
 * `history` with `canUndo` and `canRedo` matching its stacks; returned as is when they already
 * match, so an unchanged history keeps its identity.
 */
function withHistoryFlags<TNodeData, TEdgeData>(
  history: WorkflowEditorHistoryInput<TNodeData, TEdgeData>,
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;
  return history.canUndo === canUndo && history.canRedo === canRedo
    ? (history as WorkflowEditorHistoryState<TNodeData, TEdgeData>)
    : { ...history, canUndo, canRedo };
}

/** `document` showing the view of `source`: the viewport is view state, never part of an edit. */
function withViewportOf<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  source: WorkflowEditorDocument<TNodeData, TEdgeData>,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  return document.viewport === source.viewport
    ? document
    : { ...document, viewport: source.viewport };
}

function withPresentSelection<TNodeData, TEdgeData>(
  history: WorkflowEditorHistoryState<TNodeData, TEdgeData>,
  selection: WorkflowEditorSelectionState | undefined,
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  return selection ? { ...history, selection } : history;
}

/** `pastSelections` aligned with `past`; a history without recorded selections pads the oldest. */
function pastSelectionsOf<TNodeData, TEdgeData>(
  history: WorkflowEditorHistoryInput<TNodeData, TEdgeData>,
): Array<WorkflowEditorHistorySelection | null> {
  const length = history.past.length;
  const recorded = length === 0 ? [] : (history.pastSelections ?? []).slice(-length);
  return [...Array.from({ length: length - recorded.length }, () => null), ...recorded];
}

/** `futureSelections` aligned with `future`. */
function futureSelectionsOf<TNodeData, TEdgeData>(
  history: WorkflowEditorHistoryInput<TNodeData, TEdgeData>,
): Array<WorkflowEditorHistorySelection | null> {
  const length = history.future.length;
  const recorded = (history.futureSelections ?? []).slice(0, length);
  return [...recorded, ...Array.from({ length: length - recorded.length }, () => null)];
}
