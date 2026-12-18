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
 * Pastes the copied selection into `document`, or resolves `null` when there is none. As in
 * editor-core and graph-editor, the system clipboard comes first, so a selection copied in
 * another tab or editor wins over the in-page copy (#262).
 */
export async function pasteWorkflowWorkbenchClipboard<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
): Promise<WorkflowEditorPasteResult<TNodeData, TEdgeData> | null> {
  const systemPayload = await readEditorClipboardJson({
    fallback: workflowWorkbenchClipboardFallback,
  });
  for (const payload of [systemPayload, readInPagePayload()]) {
    if (!payload) {
      continue;
    }
    try {
      return pasteWorkflowEditorClipboardPayload(
        document,
        payload as WorkflowEditorClipboardPayload<TNodeData, TEdgeData>,
      );
    } catch {
      // Not a workflow selection: try the next source.
    }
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
