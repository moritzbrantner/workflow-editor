import {
  getGraphWorkbenchCommandFromKeyboardEvent,
  isGraphCanvasAnnotationKeyboardEvent,
  isGraphCanvasWireTieKeyboardEvent,
  isGraphWorkbenchEditableTarget,
} from "@moritzbrantner/graph-editor/react";

import type { WorkflowEditorPoint } from "./workbench-types";

const workflowWorkbenchOverlayInteractionSelector =
  "[data-slot='workflow-palette-overlay'], [data-workflow-pane='inspector'], [data-slot='workflow-node-rename-control'], [data-slot='workflow-json-primitive-node-control'], [data-slot='workflow-object-constructor-node-control'], [data-slot='workflow-port-connection-menu'], [data-slot='workflow-node-search'], [data-slot='workflow-connection-conversion-offer'], [data-slot='select-content'], [data-slot='dropdown-menu-content']";

export function isWorkflowWorkbenchOverlayInteractionTarget(target: EventTarget | null) {
  return target instanceof Element && !!target.closest(workflowWorkbenchOverlayInteractionSelector);
}

export function isEditableEventTarget(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    !!target.closest(
      "input, textarea, select, [contenteditable='true'], [role='textbox'], [data-slot='workflow-json-primitive-node-control']",
    )
  );
}

/**
 * The workbench command a key press runs: graph-editor's command shortcuts plus Mod+G grouping,
 * Escape and Delete. A press in a field, on a focused wire tie (#168) or on a focused note (#306),
 * which handle their own arrows and Delete, runs none.
 */
export function getWorkflowWorkbenchKeyboardCommand(
  event: Pick<KeyboardEvent, "altKey" | "ctrlKey" | "key" | "metaKey" | "shiftKey" | "target">,
): string | null {
  if (
    isGraphWorkbenchEditableTarget(event.target) ||
    isEditableEventTarget(event.target) ||
    isGraphCanvasWireTieKeyboardEvent(event) ||
    isGraphCanvasAnnotationKeyboardEvent(event)
  ) {
    return null;
  }

  const mod = event.metaKey || event.ctrlKey;
  return (
    getGraphWorkbenchCommandFromKeyboardEvent(event) ??
    (mod && event.key.toLowerCase() === "g"
      ? event.shiftKey
        ? "ungroup-selection"
        : "group-selection"
      : event.key === "Escape"
        ? "clear-selection"
        : event.key === "Delete" || event.key === "Backspace"
          ? "delete"
          : null)
  );
}

export function getWorkflowEditorPointFromClient(
  container: HTMLDivElement | null,
  clientX: number,
  clientY: number,
  zoom: number,
): WorkflowEditorPoint | null {
  const viewport = container?.querySelector<HTMLElement>("[data-slot='workflow-builder-viewport']");
  const rect = viewport?.getBoundingClientRect();

  if (!rect || zoom <= 0) {
    return null;
  }

  return {
    x: (clientX - rect.left) / zoom,
    y: (clientY - rect.top) / zoom,
  };
}

const workflowWorkbenchCanvasContentSelector =
  "[data-slot='workflow-builder-node'], [data-slot='workflow-node-port'], [data-slot='workflow-builder-edge'], [data-slot='workflow-builder-edge-hit'], [data-slot='workflow-builder-edge-handle'], [data-slot='workflow-builder-group'], [data-slot='workflow-builder-minimap'], [data-slot='workflow-builder-toolbar'], [data-slot='workflow-builder-wire-tie'], [data-slot='workflow-builder-annotation'], button, input, textarea, select, a, [role='menu']";

/** A target inside a canvas note (#306), which owns its own double-click (opening its editor). */
export function isWorkflowWorkbenchAnnotationTarget(target: EventTarget | null) {
  return target instanceof Element && !!target.closest("[data-slot='workflow-builder-annotation']");
}

/**
 * A pointer target on the empty canvas: inside the graph surface but on no node, port, edge, note,
 * group, canvas chrome, control or overlay. Context menus and double-clicks there open the node
 * search at the cursor (#255).
 */
export function isWorkflowWorkbenchEmptyCanvasTarget(target: EventTarget | null) {
  return (
    target instanceof Element &&
    !!target.closest("[data-slot='workflow-builder-surface']") &&
    !target.closest(workflowWorkbenchCanvasContentSelector) &&
    !isWorkflowWorkbenchOverlayInteractionTarget(target)
  );
}

/**
 * Runs `callback` once no menu is open any more, so a field it focuses is not taken back by a
 * closing menu's focus trap or focus return. A last-resort timeout runs it after a second.
 */
export function runAfterWorkflowMenuCloses(ownerDocument: Document, callback: () => void) {
  const view = ownerDocument.defaultView ?? window;
  let done = false;
  let frame = 0;
  const run = () => {
    if (done) {
      return;
    }
    done = true;
    view.cancelAnimationFrame(frame);
    view.clearTimeout(deadline);
    callback();
  };
  const deadline = view.setTimeout(run, 1000);
  const waitForMenuToClose = () => {
    if (!ownerDocument.querySelector("[role='menu']")) {
      run();
      return;
    }
    frame = view.requestAnimationFrame(waitForMenuToClose);
  };
  frame = view.requestAnimationFrame(waitForMenuToClose);
}
