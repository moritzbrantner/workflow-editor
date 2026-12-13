import {
  normalizeWorkflowEditorDocument,
  workflowEditorValidationPolicies,
  type WorkflowEditorDocument,
  type WorkflowEditorSelectionState,
} from "./core";

// Editing history holds user documents, so it keeps import-policy warnings rather than dropping them.
const historyValidation = { policy: workflowEditorValidationPolicies.import };

export const defaultWorkflowEditorHistoryLimit = 100;

export type WorkflowEditorHistoryState<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
> = {
  past: Array<WorkflowEditorDocument<TNodeData, TEdgeData>>;
  present: WorkflowEditorDocument<TNodeData, TEdgeData>;
  future: Array<WorkflowEditorDocument<TNodeData, TEdgeData>>;
  /**
   * The selection around each undoable edit, aligned with `past`: entry `i` belongs to the edit
   * that replaced `past[i]`. `null` (or a missing entry) records no selection for that edit.
   */
  pastSelections?: Array<WorkflowEditorHistorySelection | null>;
  /**
   * The selection around each redoable edit, aligned with `future`: entry `i` belongs to the edit
   * that produces `future[i]`.
   */
  futureSelections?: Array<WorkflowEditorHistorySelection | null>;
  /**
   * The selection recorded with `present`: the edit's selection after it once committed or redone,
   * the undone edit's selection before it once undone. Absent when none was recorded; the editor
   * then keeps its current selection. Ids are stored as given: editors prune them to the document
   * they show.
   */
  selection?: WorkflowEditorSelectionState;
};

/** The selection when an edit was made (undo restores it) and right after it (redo restores it). */
export type WorkflowEditorHistorySelection = {
  before: WorkflowEditorSelectionState;
  after: WorkflowEditorSelectionState;
};

export type WorkflowEditorHistoryOptions = {
  limit?: number;
};

/** Selection is recorded with an edit; a selection change never makes an edit of its own. */
export type WorkflowEditorHistoryCommitOptions = WorkflowEditorHistoryOptions & {
  selectionBefore?: WorkflowEditorSelectionState;
  selectionAfter?: WorkflowEditorSelectionState;
};

export function createWorkflowEditorHistory<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  return {
    past: [],
    present: normalizeWorkflowEditorDocument(document, historyValidation).document,
    future: [],
  };
}

export function commitWorkflowEditorHistory<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  history: WorkflowEditorHistoryState<TNodeData, TEdgeData>,
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  options: WorkflowEditorHistoryCommitOptions = {},
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  const nextDocument = normalizeWorkflowEditorDocument(document, historyValidation).document;
  if (documentsEqual(history.present, nextDocument)) {
    return history;
  }

  const limit = Math.max(1, Math.trunc(options.limit ?? defaultWorkflowEditorHistoryLimit));
  const before = options.selectionBefore ?? options.selectionAfter;
  const after = options.selectionAfter ?? options.selectionBefore;
  const entry = before && after ? { before, after } : null;
  return withPresentSelection(
    {
      past: [...history.past, history.present].slice(-limit),
      present: nextDocument,
      future: [],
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
  history: WorkflowEditorHistoryState<TNodeData, TEdgeData>,
  selection: WorkflowEditorSelectionState,
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  if (history.past.length === 0) {
    return history;
  }

  const pastSelections = pastSelectionsOf(history);
  const latest = pastSelections.at(-1);
  return {
    ...history,
    pastSelections: [
      ...pastSelections.slice(0, -1),
      { before: latest?.before ?? selection, after: selection },
    ],
    selection,
  };
}

export function undoWorkflowEditorHistory<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(
  history: WorkflowEditorHistoryState<TNodeData, TEdgeData>,
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  const previous = history.past.at(-1);
  if (!previous) {
    return history;
  }

  const pastSelections = pastSelectionsOf(history);
  const entry = pastSelections.at(-1) ?? null;
  return withPresentSelection(
    {
      past: history.past.slice(0, -1),
      present: previous,
      future: [history.present, ...history.future],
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
  history: WorkflowEditorHistoryState<TNodeData, TEdgeData>,
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  const next = history.future[0];
  if (!next) {
    return history;
  }

  const futureSelections = futureSelectionsOf(history);
  const entry = futureSelections[0] ?? null;
  return withPresentSelection(
    {
      past: [...history.past, history.present],
      present: next,
      future: history.future.slice(1),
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
>(history: WorkflowEditorHistoryState<TNodeData, TEdgeData>) {
  return history.past.length > 0;
}

export function canRedoWorkflowEditorHistory<
  TNodeData = Record<string, unknown>,
  TEdgeData = Record<string, unknown>,
>(history: WorkflowEditorHistoryState<TNodeData, TEdgeData>) {
  return history.future.length > 0;
}

function withPresentSelection<TNodeData, TEdgeData>(
  history: WorkflowEditorHistoryState<TNodeData, TEdgeData>,
  selection: WorkflowEditorSelectionState | undefined,
): WorkflowEditorHistoryState<TNodeData, TEdgeData> {
  return selection ? { ...history, selection } : history;
}

/** `pastSelections` aligned with `past`; a history without recorded selections pads the oldest. */
function pastSelectionsOf<TNodeData, TEdgeData>(
  history: WorkflowEditorHistoryState<TNodeData, TEdgeData>,
): Array<WorkflowEditorHistorySelection | null> {
  const length = history.past.length;
  const recorded = length === 0 ? [] : (history.pastSelections ?? []).slice(-length);
  return [...Array.from({ length: length - recorded.length }, () => null), ...recorded];
}

/** `futureSelections` aligned with `future`. */
function futureSelectionsOf<TNodeData, TEdgeData>(
  history: WorkflowEditorHistoryState<TNodeData, TEdgeData>,
): Array<WorkflowEditorHistorySelection | null> {
  const length = history.future.length;
  const recorded = (history.futureSelections ?? []).slice(0, length);
  return [...recorded, ...Array.from({ length: length - recorded.length }, () => null)];
}

function documentsEqual<TNodeData = Record<string, unknown>, TEdgeData = Record<string, unknown>>(
  left: WorkflowEditorDocument<TNodeData, TEdgeData>,
  right: WorkflowEditorDocument<TNodeData, TEdgeData>,
) {
  return (
    stableWorkflowEditorDocumentFingerprint(left) === stableWorkflowEditorDocumentFingerprint(right)
  );
}

function stableWorkflowEditorDocumentFingerprint(value: unknown): string {
  return JSON.stringify(sortWorkflowEditorDocumentValue(value));
}

function sortWorkflowEditorDocumentValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortWorkflowEditorDocumentValue);
  }

  if (!isRecord(value)) {
    return value;
  }

  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortWorkflowEditorDocumentValue(value[key])]),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
