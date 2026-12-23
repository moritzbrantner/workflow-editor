import { useEffect, useState, type MouseEvent as ReactMouseEvent, type RefObject } from "react";
import type { useWorkflowWorkbenchRuntime } from "./workbench-runtime";

/** Which node's title is being renamed on the canvas, and the two ways a rename starts there. */
export function useWorkflowNodeRename<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
>({
  containerRef,
  readOnly,
  runtime: { documentContext, emitSelectionState },
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  readOnly: boolean;
  runtime: ReturnType<typeof useWorkflowWorkbenchRuntime<TNodeData, TEdgeData>>;
}) {
  const [renamingNodeId, setRenamingNodeId] = useState<string | null>(null);

  useEffect(() => {
    if (!renamingNodeId) {
      return;
    }

    if (readOnly || !documentContext.nodeById.has(renamingNodeId)) {
      setRenamingNodeId(null);
    }
  }, [documentContext, readOnly, renamingNodeId]);

  // The node menu returns focus to its trigger once it has closed (after its exit animation); a
  // rename field focused before that would lose focus and commit at once. Start once focus is back
  // on the trigger, or once no menu remains open, or after a last-resort timeout.
  const startAfterMenuFocusReturn = (nodeId: string) => {
    const ownerDocument = containerRef.current?.ownerDocument ?? window.document;
    const view = ownerDocument.defaultView ?? window;
    let started = false;
    let frame = 0;
    const deadline = view.setTimeout(() => start(), 1000);
    const start = () => {
      if (started) {
        return;
      }
      started = true;
      ownerDocument.removeEventListener("focusin", handleFocusIn, true);
      view.cancelAnimationFrame(frame);
      view.clearTimeout(deadline);
      view.setTimeout(() => setRenamingNodeId(nodeId), 0);
    };
    const handleFocusIn = (event: FocusEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest("[data-slot='workflow-node-menu-trigger']")
      ) {
        start();
      }
    };
    const waitForMenuToClose = () => {
      if (!ownerDocument.querySelector("[role='menu']")) {
        start();
        return;
      }
      frame = view.requestAnimationFrame(waitForMenuToClose);
    };
    ownerDocument.addEventListener("focusin", handleFocusIn, true);
    frame = view.requestAnimationFrame(waitForMenuToClose);
  };

  const startFromDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (readOnly) {
      return;
    }

    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    const selectElement = target.closest("[data-slot='workflow-node-select']");
    if (!selectElement) {
      return;
    }

    if (
      target.closest(
        "[data-slot='workflow-node-port'], [data-slot='workflow-builder-edge'], [data-slot='workflow-builder-edge-hit'], [data-slot='workflow-builder-edge-handle'], input, textarea, select, [contenteditable='true'], [role='textbox'], [data-slot='dropdown-menu-content']",
      )
    ) {
      return;
    }

    const interactiveElement = target.closest("button");
    if (interactiveElement && interactiveElement !== selectElement) {
      return;
    }

    const nodeElement = target.closest<HTMLElement>(
      "[data-slot='workflow-builder-node'][data-node-id]",
    );
    const nodeId = nodeElement?.dataset.nodeId;

    if (!nodeId || !documentContext.nodeById.has(nodeId)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    emitSelectionState({
      nodeIds: [nodeId],
      edgeIds: [],
      primary: { type: "node", id: nodeId },
    });
    setRenamingNodeId(nodeId);
  };

  return { renamingNodeId, setRenamingNodeId, startAfterMenuFocusReturn, startFromDoubleClick };
}
