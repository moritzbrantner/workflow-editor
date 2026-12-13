import { useRef, type Dispatch, type SetStateAction } from "react";

import type { WorkflowEditorSelectionState } from "../core";
import {
  recordWorkflowEditorHistorySelectionAfter,
  type WorkflowEditorHistoryState,
} from "../history";

/**
 * Undo and redo restore the selection along with the document (#273), as graph-editor's runtime
 * history does. A workbench command emits its document and the selection it produces together,
 * in either order, before the editor renders again; so an edit's after-selection is the selection
 * set in the same update, whichever came first. Selection changes never make history entries.
 */
export function useWorkflowEditorHistorySelection<TNodeData, TEdgeData>({
  setSelection,
  setHistoryByDocumentId,
}: {
  setSelection: Dispatch<SetStateAction<WorkflowEditorSelectionState>>;
  setHistoryByDocumentId: Dispatch<
    SetStateAction<Record<string, WorkflowEditorHistoryState<TNodeData, TEdgeData>>>
  >;
}) {
  // Both refs describe the update since the last render, so each render starts them afresh.
  const editedDocumentIdRef = useRef<string | null>(null);
  const selectionSinceRenderRef = useRef<WorkflowEditorSelectionState | null>(null);
  editedDocumentIdRef.current = null;
  selectionSinceRenderRef.current = null;

  return {
    /** The selection to record after an edit: one set in this update, else `fallback`. */
    selectionAfterEdit: (fallback: WorkflowEditorSelectionState) =>
      selectionSinceRenderRef.current ?? fallback,
    /** Marks a committed edit of `documentId`, so a selection set next in this update joins it. */
    recordEdit: (documentId: string) => {
      editedDocumentIdRef.current = documentId;
    },
    /**
     * Sets the selection; right after an edit it is also recorded as the edit's after-selection.
     * An updater function is applied as is and joins no edit.
     */
    setSelection: (nextSelection: SetStateAction<WorkflowEditorSelectionState>) => {
      if (typeof nextSelection === "function") {
        setSelection(nextSelection);
        return;
      }
      selectionSinceRenderRef.current = nextSelection;
      setSelection(nextSelection);
      const documentId = editedDocumentIdRef.current;
      if (documentId === null) {
        return;
      }
      setHistoryByDocumentId((current) => {
        const history = current[documentId];
        return history
          ? {
              ...current,
              [documentId]: recordWorkflowEditorHistorySelectionAfter(history, nextSelection),
            }
          : current;
      });
    },
    /** Applies the selection an undo or redo restored; ids are pruned to the shown document. */
    restore: (history: WorkflowEditorHistoryState<TNodeData, TEdgeData>) => {
      editedDocumentIdRef.current = null;
      if (history.selection) {
        selectionSinceRenderRef.current = history.selection;
        setSelection(history.selection);
      }
    },
  };
}
