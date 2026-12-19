import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { Input } from "@moritzbrantner/ui";
import type {
  GraphCanvasGroup,
  GraphCanvasGroupMenuItem,
  GraphCanvasGroupTitleContext,
} from "@moritzbrantner/graph-editor/react";

import {
  removeWorkflowEditorSelection,
  ungroupWorkflowEditorGroup,
  updateWorkflowEditorGroup,
  type WorkflowEditorDocument,
  type WorkflowEditorSelectionState,
} from "../core";
import { runAfterWorkflowMenuCloses } from "./workbench-dom";

type WorkflowWorkbenchGroupActionsRuntime<TNodeData, TEdgeData> = {
  commitDocument: (
    next: (
      latest: WorkflowEditorDocument<TNodeData, TEdgeData>,
    ) => WorkflowEditorDocument<TNodeData, TEdgeData>,
  ) => void;
  emitSelectionState: (
    selection: WorkflowEditorSelectionState,
    selectionDocument?: WorkflowEditorDocument<TNodeData, TEdgeData>,
  ) => void;
  getLatestDocument: () => WorkflowEditorDocument<TNodeData, TEdgeData>;
};

/**
 * The workflow's group actions through GraphCanvas's group seam (graph-editor #221): Rename,
 * Ungroup and Delete contents in the group menu, which GraphCanvas opens from the frame's or card's
 * "…" trigger, a right-click, a touch long-press and ContextMenu or Shift+F10, and the inline rename
 * field drawn as the group's title. GraphCanvas owns the trigger, the menu, its placement and focus
 * return; each action here is one workflow document step. Adding an action is one more item.
 * Read-only workbenches, and hosts that hide node controls (`enabled: false`), get no actions.
 */
export function useWorkflowWorkbenchGroupActions<TNodeData, TEdgeData>({
  runtime,
  enabled,
  readOnly,
}: {
  runtime: WorkflowWorkbenchGroupActionsRuntime<TNodeData, TEdgeData>;
  enabled: boolean;
  readOnly: boolean;
}) {
  const { commitDocument, emitSelectionState, getLatestDocument } = runtime;
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const editable = enabled && !readOnly;

  const renameGroup = (groupId: string, label: string) => {
    commitDocument((latest) => updateWorkflowEditorGroup(latest, groupId, { label }));
  };

  const ungroupGroup = (groupId: string) => {
    const latest = getLatestDocument();
    const group = latest.groups?.find((candidate) => candidate.id === groupId);
    const next = ungroupWorkflowEditorGroup(latest, groupId);
    commitDocument(() => next);
    emitSelectionState(
      {
        nodeIds: group?.nodeIds ?? [],
        edgeIds: [],
        ...(group?.nodeIds[0] ? { primary: { type: "node" as const, id: group.nodeIds[0] } } : {}),
      },
      next,
    );
  };

  const deleteGroupContents = (groupId: string) => {
    const groupSelection = {
      nodeIds: [],
      edgeIds: [],
      groupIds: [groupId],
      primary: { type: "group" as const, id: groupId },
    };
    emitSelectionState(groupSelection);
    commitDocument((latest) => removeWorkflowEditorSelection(latest, groupSelection));
  };

  const startRename = (groupId: string) => {
    // After the menu has closed and returned focus to its trigger, so the field keeps focus.
    const ownerDocument = typeof document === "undefined" ? null : document;
    if (ownerDocument) {
      runAfterWorkflowMenuCloses(ownerDocument, () => setRenamingGroupId(groupId));
    } else {
      setRenamingGroupId(groupId);
    }
  };

  const getGroupMenuItems = (group: GraphCanvasGroup): GraphCanvasGroupMenuItem[] => [
    { id: "rename", label: "Rename", onSelect: () => startRename(group.id) },
    { id: "ungroup", label: "Ungroup", onSelect: () => ungroupGroup(group.id) },
    {
      id: "delete-contents",
      label: "Delete contents",
      destructive: true,
      onSelect: () => deleteGroupContents(group.id),
    },
  ];

  const renderGroupTitle = ({
    group,
    collapsed,
    readOnly: titleReadOnly,
  }: GraphCanvasGroupTitleContext): ReactNode | undefined =>
    renamingGroupId === group.id && !titleReadOnly ? (
      <WorkflowGroupRenameField
        label={group.label}
        compact={!collapsed}
        onClose={(label) => {
          setRenamingGroupId(null);
          if (label !== null) renameGroup(group.id, label);
        }}
      />
    ) : undefined;

  return {
    editable,
    renamingGroupId: editable ? renamingGroupId : null,
    startRename,
    renameGroup,
    ungroupGroup,
    deleteGroupContents,
    /** `GraphCanvas` props: the group menu and the rename title, only when editable. */
    canvasProps: editable ? { getGroupMenuItems, renderGroupTitle } : {},
  };
}

/** Inline group name: Enter or leaving the field saves, Escape keeps the old name. */
function WorkflowGroupRenameField({
  label,
  compact,
  onClose,
}: {
  label: string;
  /** The expanded frame's title chip; a collapsed card's header has more room. */
  compact: boolean;
  onClose: (label: string | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const closedRef = useRef(false);
  const [draft, setDraft] = useState(label);
  useEffect(() => {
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
      data-slot="workflow-group-rename"
      aria-label={`${label} group name`}
      className={
        compact
          ? "h-5 w-40 bg-background px-1.5 text-xs font-medium"
          : "h-7 w-full bg-background px-2 text-sm font-medium"
      }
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
