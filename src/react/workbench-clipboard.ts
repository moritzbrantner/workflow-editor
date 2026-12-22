import {
  readEditorClipboardJson,
  writeEditorClipboardJson,
  type EditorClipboardFallback,
} from "@moenarch/editor-core/browser";

import {
  copyWorkflowEditorSelection,
  pasteWorkflowEditorClipboardPayload,
  type WorkflowEditorClipboardPayload,
  type WorkflowEditorDocument,
  type WorkflowEditorPasteResult,
  type WorkflowEditorSelectionState,
} from "../core";

/**
 * The in-page copy of the last copied selection, shared by every workbench. Paste uses it when the
 * system clipboard is unavailable or holds no workflow selection.
 */
const workflowWorkbenchClipboardFallback: EditorClipboardFallback = {};

/**
 * Copies the selection to the system clipboard through editor-core and keeps the in-page copy.
 * Both workbench controllers copy through here (#262).
 */
export function copyWorkflowWorkbenchSelection<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  selection: WorkflowEditorSelectionState,
): void {
  const payload = copyWorkflowEditorSelection(document, selection);
  // Kept even when the system write succeeds, so a later paste still finds this selection when
  // the system clipboard can't be read or has since been given other content.
  workflowWorkbenchClipboardFallback.text = JSON.stringify(payload);
  void writeEditorClipboardJson(payload, { fallback: workflowWorkbenchClipboardFallback });
}

/**
 * Pastes the copied selection into the document `getDocument` returns once the clipboard has been
 * read, so edits made meanwhile are kept, and hands the result to `commit` in the same step, so a
 * second paste waiting for the same clipboard prompt builds on it. Resolves `null` when there is
 * nothing to paste.
 *
 * As in editor-core and graph-editor, the system clipboard comes first, so a selection copied in
 * another tab or editor wins over the in-page copy (#262).
 */
export async function pasteWorkflowWorkbenchClipboard<TNodeData, TEdgeData>(
  getDocument: () => WorkflowEditorDocument<TNodeData, TEdgeData>,
  commit: (result: WorkflowEditorPasteResult<TNodeData, TEdgeData>) => void,
): Promise<WorkflowEditorPasteResult<TNodeData, TEdgeData> | null> {
  const systemPayload = await readEditorClipboardJson({
    fallback: workflowWorkbenchClipboardFallback,
  });
  for (const payload of [systemPayload, readInPagePayload()]) {
    if (!payload) {
      continue;
    }
    let result: WorkflowEditorPasteResult<TNodeData, TEdgeData>;
    try {
      result = pasteWorkflowEditorClipboardPayload(
        getDocument(),
        payload as WorkflowEditorClipboardPayload<TNodeData, TEdgeData>,
      );
    } catch {
      // Not a workflow selection: try the next source.
      continue;
    }
    commit(result);
    return result;
  }
  return null;
}

function readInPagePayload(): unknown {
  const text = workflowWorkbenchClipboardFallback.text;
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
