import { getWorkflowEditorNestedTarget } from "../core-embedded-views";
import type { WorkflowEditorNode } from "../core-types";
import type { WorkflowEditorDocumentReferenceOption } from "../persistence";

/** The workbench's openers for nested levels (#257); the editor decides where each one leads. */
export type WorkflowWorkbenchNestedOpeners<TNodeData> = {
  documentReferences?: readonly WorkflowEditorDocumentReferenceOption[];
  onOpenWorkflowReference?: (node: WorkflowEditorNode<TNodeData>) => void;
  onOpenIterationBody?: (node: WorkflowEditorNode<TNodeData>) => void;
  onOpenComposition?: (node: WorkflowEditorNode<TNodeData>) => void;
  /** Why workflow references cannot be opened right now, such as the nesting depth limit. */
  workflowReferenceUnavailableReason?: string;
};

/**
 * The one "open" action of a node (#257), shared by the node menu, the inspector, Enter on the
 * canvas and double-click. `open` is absent when the level cannot be opened; `reason` then says
 * why and what to do instead.
 */
export type WorkflowWorkbenchNestedAction = {
  id: "open-workflow" | "open-iteration-body" | "open-composition";
  label: "Open workflow" | "Open body" | "Open composition";
  open?: () => void;
  /** A short state for menus, such as "Missing document". */
  status?: string;
  reason?: string;
};

function isPageTarget(target: Element) {
  const ownerDocument = target.ownerDocument;
  return target === ownerDocument.body || target === ownerDocument.documentElement;
}

/** Alt+ArrowUp applies from inside the workbench, or when focus rests on the page itself. */
export function isWorkflowWorkbenchNavigationTarget(
  target: EventTarget | null,
  workbench: Element | null,
) {
  if (!(target instanceof Element)) return true;
  return isPageTarget(target) || !!workbench?.contains(target);
}

/**
 * Enter opens a nested level from the canvas surface, the page itself, or the title of the node
 * already selected; on another node's title Enter keeps selecting that node.
 */
export function isWorkflowWorkbenchOpenTarget(
  target: EventTarget | null,
  workbench: Element | null,
  selectedNodeId: string | undefined,
) {
  if (!(target instanceof Element) || !selectedNodeId) return false;
  if (isPageTarget(target)) return true;
  if (!workbench?.contains(target)) return false;
  if (target.matches("[data-slot='workflow-builder-surface']")) return true;
  return (
    target.matches("[data-slot='workflow-node-select']") &&
    target.closest("[data-node-id]")?.getAttribute("data-node-id") === selectedNodeId
  );
}

export function getWorkflowWorkbenchNestedAction<TNodeData>(
  node: WorkflowEditorNode<TNodeData>,
  openers: WorkflowWorkbenchNestedOpeners<TNodeData>,
): WorkflowWorkbenchNestedAction | undefined {
  const target = getWorkflowEditorNestedTarget(
    node,
    openers.documentReferences
      ? {
          documentIds: openers.documentReferences
            .filter((reference) => !reference.missing)
            .map((reference) => reference.id),
        }
      : {},
  );
  if (!target) return undefined;
  if (target.kind === "iteration-body") {
    const open = openers.onOpenIterationBody;
    return open
      ? { id: "open-iteration-body", label: "Open body", open: () => open(node) }
      : undefined;
  }
  if (target.kind === "composition") {
    const open = openers.onOpenComposition;
    return open
      ? { id: "open-composition", label: "Open composition", open: () => open(node) }
      : undefined;
  }
  // Workflow references need a library to open from.
  if (!openers.documentReferences) return undefined;
  if (target.missing) {
    return {
      id: "open-workflow",
      label: "Open workflow",
      status: "Missing document",
      reason: `The workflow document “${target.documentId}” is not in the library. Choose another workflow document, or create a nested workflow for this node.`,
    };
  }
  const open = openers.onOpenWorkflowReference;
  if (!open) {
    return {
      id: "open-workflow",
      label: "Open workflow",
      status: "Unavailable",
      reason:
        openers.workflowReferenceUnavailableReason ?? "Workflow references cannot be opened here.",
    };
  }
  return { id: "open-workflow", label: "Open workflow", open: () => open(node) };
}
