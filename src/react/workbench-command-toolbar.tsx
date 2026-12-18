import type { ReactNode } from "react";
import {
  CableIcon,
  ClipboardPasteIcon,
  CombineIcon,
  CopyIcon,
  CopyPlusIcon,
  ExternalLinkIcon,
  FlaskConicalIcon,
  GitBranchPlusIcon,
  GroupIcon,
  LayoutGridIcon,
  NetworkIcon,
  PlusIcon,
  SplineIcon,
  Trash2Icon,
  Undo2Icon,
  UngroupIcon,
  UnlinkIcon,
} from "lucide-react";
import {
  Badge,
  EditorToolbar,
  EditorToolbarButton,
  EditorToolbarGroup,
  cn,
} from "@moritzbrantner/ui";
import { GraphWorkbenchAlignMenu } from "@moritzbrantner/graph-editor/react";

import { hasWorkflowWorkbenchSelection } from "./workbench-model";
import type { WorkflowWorkbenchController } from "./workbench-types";

/** How the toolbar treats commands that do not fit: wrap onto rows or scroll one row. */
export type WorkflowWorkbenchToolbarOverflow = "wrap" | "scroll";

/** The nested-workflow command the toolbar offers for the selected node, if any. */
export type WorkflowWorkbenchToolbarReferenceCommand = {
  mode: "open" | "create";
  disabled: boolean;
};

/**
 * Workflow command bar on the shared `EditorToolbar`: one Tab stop with arrow-key navigation,
 * labelled command groups and icon commands. The wrapper keeps the `workbench-toolbar` slot that
 * hosts style and query.
 */
export function WorkflowWorkbenchCommandToolbar<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
>({
  controller,
  overflow,
  status,
  referenceCommand,
  showRestoreComposition,
  className,
}: {
  controller: WorkflowWorkbenchController<TNodeData, TEdgeData, TTemplateData>;
  overflow: WorkflowWorkbenchToolbarOverflow;
  /** Badges and hints shown before the commands. */
  status?: ReactNode;
  referenceCommand: WorkflowWorkbenchToolbarReferenceCommand | null;
  showRestoreComposition: boolean;
  className?: string;
}) {
  const {
    actions,
    configuration: { renderToolbarActions },
    document,
    inspector: { context: inspectorContext },
    readOnly,
    selectedGroup,
    selection,
    toolbar: { showGraphStats },
  } = controller;
  const hasSelection = hasWorkflowWorkbenchSelection(selection);
  const alignableCount = selection.nodeIds.length + (selection.groupIds?.length ?? 0);
  const hostActions = renderToolbarActions?.(inspectorContext);

  return (
    <div data-slot="workbench-toolbar" className={cn("min-w-0", className)}>
      <EditorToolbar
        aria-label="Workflow commands"
        density="compact"
        overflow={overflow}
        className="rounded-none border-0 border-b bg-card/75 shadow-none"
      >
        {status || showGraphStats ? (
          <div
            data-slot="workbench-toolbar-status"
            className="flex min-w-max items-center gap-1.5 whitespace-nowrap"
          >
            {status}
            {/* A routine count: hosts that turn graph stats off keep the toolbar to commands (#250). */}
            {showGraphStats ? (
              <Badge variant="outline" data-testid="selection-count">
                {selection.nodeIds.length +
                  selection.edgeIds.length +
                  (selection.groupIds?.length ?? 0)}{" "}
                selected
              </Badge>
            ) : null}
          </div>
        ) : null}
        {controller.workflow.openTest ? (
          <EditorToolbarGroup aria-label="Test">
            <EditorToolbarButton
              label="Test"
              icon={<FlaskConicalIcon aria-hidden="true" />}
              showLabel
              onClick={controller.workflow.openTest}
            />
          </EditorToolbarGroup>
        ) : null}
        {actions.openNodeSearch ? (
          <EditorToolbarGroup aria-label="Create">
            <EditorToolbarButton
              label="Add node"
              icon={<PlusIcon aria-hidden="true" />}
              showLabel
              aria-haspopup="dialog"
              disabled={readOnly}
              onClick={actions.openNodeSearch}
            />
          </EditorToolbarGroup>
        ) : null}
        <EditorToolbarGroup aria-label="Clipboard">
          <EditorToolbarButton
            label="Duplicate"
            icon={<CopyPlusIcon aria-hidden="true" />}
            disabled={readOnly || !hasSelection}
            onClick={actions.duplicateSelection}
          />
          <EditorToolbarButton
            label="Copy"
            icon={<CopyIcon aria-hidden="true" />}
            disabled={!hasSelection}
            onClick={actions.copySelection}
          />
          <EditorToolbarButton
            label="Paste"
            icon={<ClipboardPasteIcon aria-hidden="true" />}
            disabled={readOnly}
            onClick={() => void actions.pasteSelection()}
          />
        </EditorToolbarGroup>
        <EditorToolbarGroup aria-label="Layout">
          <EditorToolbarButton
            label="Arrange selection"
            icon={<NetworkIcon aria-hidden="true" />}
            showLabel
            disabled={readOnly || (selection.nodeIds.length === 0 && !selectedGroup)}
            onClick={actions.arrangeSelection}
          />
          <EditorToolbarButton
            label="Arrange all"
            icon={<LayoutGridIcon aria-hidden="true" />}
            showLabel
            disabled={readOnly || document.nodes.length === 0}
            onClick={actions.arrangeAll}
          />
          {/* Align and distribute (graph-editor #217, #222): graph-editor's menu over the
              controller's align commands, contextual while two or more nodes or groups are
              selected; read-only workbenches show none. */}
          {alignableCount >= 2 ? (
            <GraphWorkbenchAlignMenu controller={controller.graph} variant="toolbar" />
          ) : null}
        </EditorToolbarGroup>
        <EditorToolbarGroup aria-label="Structure">
          <EditorToolbarButton
            label="Group"
            icon={<GroupIcon aria-hidden="true" />}
            disabled={readOnly || selection.nodeIds.length < 2}
            onClick={actions.groupSelection}
          />
          <EditorToolbarButton
            label="Ungroup"
            icon={<UngroupIcon aria-hidden="true" />}
            disabled={readOnly || !selectedGroup}
            onClick={actions.ungroupSelection}
          />
          <EditorToolbarButton
            label="Compose"
            icon={<CombineIcon aria-hidden="true" />}
            disabled={readOnly || selection.nodeIds.length === 0}
            onClick={actions.composeSelection}
          />
          {showRestoreComposition ? (
            <EditorToolbarButton
              label="Restore composition"
              icon={<Undo2Icon aria-hidden="true" />}
              showLabel
              disabled={readOnly}
              onClick={() => actions.restoreComposition()}
            />
          ) : null}
          {referenceCommand ? (
            referenceCommand.mode === "open" ? (
              <EditorToolbarButton
                label="Open workflow"
                icon={<ExternalLinkIcon aria-hidden="true" />}
                showLabel
                disabled={referenceCommand.disabled}
                onClick={actions.openSelectedNodeWorkflow}
              />
            ) : (
              <EditorToolbarButton
                label="Create nested workflow"
                icon={<GitBranchPlusIcon aria-hidden="true" />}
                showLabel
                disabled={referenceCommand.disabled}
                onClick={actions.createSelectedNodeWorkflow}
              />
            )
          ) : null}
        </EditorToolbarGroup>
        {controller.wireTies.enabled ? (
          // Wire ties (#168): the tool draws a stroke across Connections on the canvas. Tie and
          // Untie are contextual, shown while selected Connections allow them, so the routine
          // toolbar stays one row. Layout only, never semantics.
          <EditorToolbarGroup aria-label="Wire ties">
            <EditorToolbarButton
              label="Tie tool"
              icon={<SplineIcon aria-hidden="true" />}
              pressed={controller.wireTies.mode}
              disabled={readOnly}
              onClick={() => controller.wireTies.setMode(!controller.wireTies.mode)}
            />
            {controller.wireTies.canTieSelection ? (
              <EditorToolbarButton
                label="Tie connections"
                icon={<CableIcon aria-hidden="true" />}
                onClick={controller.wireTies.tieSelection}
              />
            ) : null}
            {controller.wireTies.canUntieSelection ? (
              <EditorToolbarButton
                label="Untie connections"
                icon={<UnlinkIcon aria-hidden="true" />}
                onClick={controller.wireTies.untieSelection}
              />
            ) : null}
          </EditorToolbarGroup>
        ) : null}
        <EditorToolbarGroup aria-label="Delete">
          <EditorToolbarButton
            label="Delete"
            icon={<Trash2Icon aria-hidden="true" />}
            disabled={readOnly || !hasSelection}
            onClick={actions.deleteSelection}
          />
        </EditorToolbarGroup>
        {hostActions ? (
          <div
            data-slot="workbench-toolbar-host-actions"
            className="flex min-w-max items-center gap-1"
          >
            {hostActions}
          </div>
        ) : null}
      </EditorToolbar>
    </div>
  );
}
