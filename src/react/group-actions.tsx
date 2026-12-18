import {
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { MoreHorizontalIcon } from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
} from "@moritzbrantner/ui";
import {
  getGraphEditorGroupBounds,
  getGraphEditorGroupCollapseProjection,
  type GraphEditorBounds,
  type GraphEditorDocument,
} from "@moritzbrantner/graph-editor/core";

import type { WorkflowEditorDocument, WorkflowEditorNode } from "../core";
import type { WorkflowEditorNodeLayoutDrafts } from "../core-node-layout";
import { getWorkflowEditorRenderedNodeSize } from "../react-snap";

/**
 * Where each group's frame (or collapsed card) is drawn, from the same projection GraphCanvas
 * draws them with (graph-editor #162): member bounds plus the shared frame padding, and a
 * collapsed group's card at the frame's top-left corner.
 */
export function getWorkflowEditorGroupFrameBounds<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  drafts: WorkflowEditorNodeLayoutDrafts = {},
): Map<string, GraphEditorBounds> {
  // Both projections hand back the document's own nodes.
  const getNodeBounds = (node: { id: string }) => {
    const workflowNode = node as WorkflowEditorNode<unknown>;
    return {
      x: workflowNode.x,
      y: workflowNode.y,
      ...getWorkflowEditorRenderedNodeSize(workflowNode, drafts),
    };
  };
  const graphDocument = document as unknown as GraphEditorDocument<TNodeData, TEdgeData>;
  const bounds = new Map(
    getGraphEditorGroupBounds(graphDocument, getNodeBounds).map(
      (group) => [group.groupId, group.bounds] as const,
    ),
  );
  if ((document.groups ?? []).some((group) => group.minimized === true)) {
    for (const card of getGraphEditorGroupCollapseProjection(graphDocument, { getNodeBounds })
      .groups) {
      bounds.set(card.groupId, card.bounds);
    }
  }
  return bounds;
}

/**
 * Rename and the group menu (Ungroup, Delete contents) for every group, beside the top-right corner
 * of the frame or collapsed card that GraphCanvas draws. GraphCanvas owns the frame, the card,
 * selection, drag, collapse and member hiding; it has no seam for host group actions yet, so only
 * these two controls stay local. They are rendered into GraphCanvas's viewport layer, so they
 * follow pan and zoom, and are scaled back to screen size so they stay usable at every zoom.
 */
export function WorkflowGroupActions<TNodeData, TEdgeData>({
  containerRef,
  document,
  drafts,
  readOnly,
  onRenameGroup,
  onUngroupGroup,
  onDeleteGroup,
}: {
  /** The element that holds the workflow's GraphCanvas. */
  containerRef: RefObject<HTMLElement | null>;
  document: WorkflowEditorDocument<TNodeData, TEdgeData>;
  drafts?: WorkflowEditorNodeLayoutDrafts;
  readOnly: boolean;
  onRenameGroup: (groupId: string, label: string) => void;
  onUngroupGroup: (groupId: string) => void;
  onDeleteGroup: (groupId: string) => void;
}) {
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  useLayoutEffect(() => {
    const next =
      containerRef.current?.querySelector<HTMLElement>("[data-slot='workflow-builder-viewport']") ??
      null;
    if (next !== layer) setLayer(next);
  });
  const groups = document.groups ?? [];
  const bounds = useMemo(
    () => (groups.length > 0 ? getWorkflowEditorGroupFrameBounds(document, drafts) : null),
    [document, drafts, groups.length],
  );

  if (readOnly || !layer || !bounds) {
    return null;
  }

  return createPortal(
    <div
      data-slot="workflow-group-actions-layer"
      className="pointer-events-none absolute inset-0 z-[15]"
    >
      {groups.map((group) => {
        const frame = bounds.get(group.id);
        if (!frame) return null;
        return (
          <div
            key={group.id}
            data-slot="workflow-group-actions"
            data-group-id={group.id}
            className="absolute"
            style={{ left: frame.x + frame.width, top: frame.y }}
          >
            <div
              className="pointer-events-auto absolute right-0 bottom-1 flex origin-bottom-right items-center"
              // Screen size at every zoom (`--graph-canvas-zoom` is set by GraphCanvas).
              style={{ scale: "calc(1 / var(--graph-canvas-zoom, 1))" }}
            >
              {renamingGroupId === group.id ? (
                <WorkflowGroupRenameField
                  label={group.label}
                  onClose={(label) => {
                    setRenamingGroupId(null);
                    if (label !== null) onRenameGroup(group.id, label);
                  }}
                />
              ) : (
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="outline"
                      className="size-6 bg-background shadow-sm"
                      aria-label={`${group.label} group actions`}
                      title={`${group.label} group actions`}
                    >
                      <MoreHorizontalIcon className="size-3.5" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    data-slot="workflow-group-action-menu-content"
                    align="end"
                    sideOffset={4}
                    className="min-w-40"
                    aria-label={`${group.label} group actions`}
                    // Keys stay in the menu: Escape closes it without clearing the selection.
                    onKeyDown={(event) => event.stopPropagation()}
                  >
                    <DropdownMenuItem onSelect={() => setRenamingGroupId(group.id)}>
                      Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onUngroupGroup(group.id)}>
                      Ungroup
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => onDeleteGroup(group.id)}
                    >
                      Delete contents
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
        );
      })}
    </div>,
    layer,
  );
}

/** Inline group name: Enter or leaving the field saves, Escape keeps the old name. */
function WorkflowGroupRenameField({
  label,
  onClose,
}: {
  label: string;
  onClose: (label: string | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const closedRef = useRef(false);
  const [draft, setDraft] = useState(label);
  useEffect(() => {
    // After the menu that opened it has closed and returned focus to its trigger.
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const close = (next: string | null) => {
    if (closedRef.current) return;
    closedRef.current = true;
    const trimmed = next?.trim();
    onClose(trimmed && trimmed !== label ? trimmed : null);
  };
  return (
    <Input
      ref={inputRef}
      aria-label={`${label} group name`}
      className="h-6 w-40 bg-background px-1.5 text-xs font-medium shadow-sm"
      value={draft}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={() => close(draft)}
      onKeyDown={(event: ReactKeyboardEvent<HTMLInputElement>) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          close(draft);
        } else if (event.key === "Escape") {
          event.preventDefault();
          close(null);
        }
      }}
    />
  );
}
