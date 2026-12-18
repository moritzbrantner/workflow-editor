import type { DragEvent as ReactDragEvent, ReactNode } from "react";
import { Maximize2Icon, Minimize2Icon, PanelLeftIcon, PanelsTopLeftIcon } from "lucide-react";
import {
  Badge,
  Button,
  EditorPane,
  EditorPaneContent,
  EditorPaneHeader,
  cn,
} from "@moritzbrantner/ui";
import { SearchField } from "@moritzbrantner/ui/data";

import type { WorkflowExecutionSnapshot } from "../core-execution";
import type { WorkflowEditorDocument } from "../core-types";
import { DefaultWorkflowInspector } from "./default-workflow-inspector";
import { WorkflowEdgeRunValue } from "./edge-run-value";
import { WorkflowExecutionDetails } from "./execution-details";
import { WorkflowHumanTasksSection, type WorkflowWorkbenchHumanTasks } from "./human-task-panel";
import { WorkflowWorkbenchInvalidPaletteTemplate } from "./invalid-palette-template";
import type {
  WorkflowWorkbenchPaletteCategoryGroup,
  WorkflowWorkbenchPaletteItem,
} from "./palette-model";
import {
  workflowWorkbenchInspectorDefaultSize,
  workflowWorkbenchPaletteDefaultSize,
  type WorkflowWorkbenchOverlayState,
} from "./workbench-overlay-state";
import type { WorkflowWorkbenchController, WorkflowWorkbenchProps } from "./workbench-types";

/** The dockable node palette `WorkflowWorkbench` renders unless the host hides or replaces it. */
export function WorkflowWorkbenchPaletteOverlay<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
>({
  controller,
  panel,
  docked,
  onDockChange,
  startTemplateDrag,
}: {
  controller: WorkflowWorkbenchController<TNodeData, TEdgeData, TTemplateData>;
  panel: WorkflowWorkbenchOverlayState["palette"];
  docked: boolean;
  onDockChange: ((docked: boolean) => void) | undefined;
  startTemplateDrag: (
    event: ReactDragEvent<HTMLElement>,
    template: WorkflowWorkbenchPaletteItem<TTemplateData>,
  ) => void;
}) {
  const {
    actions: { addTemplateNode },
    configuration: { renderNodeTemplate },
    palette,
    readOnly,
  } = controller;

  const renderPaletteTemplate = (template: WorkflowWorkbenchPaletteItem<TTemplateData>) => {
    const entry = palette.registry.getEntry(template);
    return entry && !entry.valid ? (
      <WorkflowWorkbenchInvalidPaletteTemplate key={`invalid-${entry.index}`} entry={entry} />
    ) : (
      <Button
        key={template.id}
        type="button"
        variant="ghost"
        data-slot="workflow-template"
        title={template.description || template.label}
        className="h-auto w-full min-w-0 justify-start overflow-hidden px-2 py-1.5 text-left"
        disabled={readOnly}
        draggable={!readOnly}
        onDragStart={(event) => startTemplateDrag(event, template)}
        onClick={() => addTemplateNode(template)}
      >
        {renderNodeTemplate ? (
          renderNodeTemplate(template)
        ) : (
          <span className="grid min-w-0 gap-0.5">
            <span className="truncate font-medium">{template.label}</span>
            {template.description ? (
              <span
                aria-hidden="true"
                className="truncate text-xs font-normal text-muted-foreground"
              >
                {template.description}
              </span>
            ) : null}
          </span>
        )}
      </Button>
    );
  };

  const renderPaletteCategoryGroup = (
    group: WorkflowWorkbenchPaletteCategoryGroup<TTemplateData>,
    depth = 0,
  ): ReactNode => (
    <section key={group.id} aria-label={group.label} className="grid gap-2">
      <div
        className={cn(
          "flex items-center justify-between gap-3 text-[0.68rem] font-semibold uppercase text-muted-foreground",
          depth > 0 && "pl-1",
        )}
      >
        <span className="min-w-0 truncate">{group.label}</span>
        {group.templates.length > 0 ? (
          <Badge variant="secondary" className="flex-none">
            {group.templates.length}
          </Badge>
        ) : null}
      </div>
      {group.templates.length > 0 ? (
        <div className="grid gap-0.5">{group.templates.map(renderPaletteTemplate)}</div>
      ) : null}
      {group.children.length > 0 ? (
        <div className={cn("grid gap-3", depth > 0 ? "pl-3" : "border-l border-border/60 pl-3")}>
          {group.children.map((child) => renderPaletteCategoryGroup(child, depth + 1))}
        </div>
      ) : null}
    </section>
  );

  const toggleDock = onDockChange ? (
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      aria-label={docked ? "Float node palette" : "Dock node palette"}
      title={docked ? "Float node palette" : "Dock node palette"}
      onClick={() => onDockChange(!docked)}
    >
      {docked ? <PanelsTopLeftIcon aria-hidden="true" /> : <PanelLeftIcon aria-hidden="true" />}
    </Button>
  ) : null;
  const content = (
    <div
      data-slot="workflow-palette-overlay"
      ref={panel.ref}
      className={cn(
        "flex min-h-0 flex-col overflow-hidden text-sm",
        docked
          ? "flex-1 p-3"
          : "absolute z-[20000] max-h-[calc(100%-1.5rem)] max-w-[calc(100%-1.5rem)] rounded-md border border-border/70 bg-card shadow-md",
        !docked && (panel.minimized ? "w-44 p-2" : "w-96 p-3"),
      )}
      style={docked ? undefined : panel.style}
    >
      <div className="flex min-h-0 flex-col gap-3">
        {docked ? null : (
          <div
            data-slot="workflow-palette-header"
            className={cn(
              "flex flex-none touch-none select-none items-center justify-between gap-3 rounded-sm",
              panel.dragging ? "cursor-grabbing" : "cursor-grab",
            )}
            onPointerCancel={panel.completeDrag}
            onPointerDown={panel.startDrag}
            onPointerMove={panel.updateDrag}
            onPointerUp={panel.completeDrag}
          >
            <div className="min-w-0 truncate text-sm font-medium">Node palette</div>
            <div className="flex items-center gap-2">
              {toggleDock}
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={panel.minimized ? "Expand node palette" : "Minimize node palette"}
                aria-pressed={panel.minimized}
                onClick={() => panel.setMinimized(!panel.minimized)}
              >
                {panel.minimized ? (
                  <Maximize2Icon className="size-3.5" aria-hidden="true" />
                ) : (
                  <Minimize2Icon className="size-3.5" aria-hidden="true" />
                )}
              </Button>
            </div>
          </div>
        )}
        {panel.minimized ? null : (
          <>
            <SearchField
              value={palette.searchValue}
              onValueChange={palette.setSearchValue}
              placeholder="Search nodes"
              clearLabel="Clear node search"
              inputProps={{ "aria-label": "Search node palette" }}
            />
            {/* Focusable so keyboard users can scroll the list even when its items are disabled. */}
            <div
              role="region"
              aria-label="Node templates"
              tabIndex={0}
              className="min-h-0 overflow-y-auto pr-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {palette.filteredItems.length > 0 ? (
                <div className="grid gap-3">
                  {palette.groups.map((group) => renderPaletteCategoryGroup(group))}
                </div>
              ) : palette.items.length > 0 ? (
                <div className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                  No matching node templates
                </div>
              ) : (
                <div className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                  No node templates
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
  if (!docked) return content;
  return (
    <EditorPane
      side="start"
      label="Node palette"
      data-workflow-pane="palette"
      size={panel.size}
      onSizeChange={panel.setSize}
      defaultSize={workflowWorkbenchPaletteDefaultSize}
      minSize={224}
      maxSize={440}
      collapsed={panel.minimized}
      onCollapsedChange={panel.setMinimized}
    >
      <EditorPaneHeader title="Nodes" actions={toggleDock} />
      {content}
    </EditorPane>
  );
}

/** Accessible name of the workbench inspector pane, used by its splitter, rail and toggles. */
export const workflowWorkbenchInspectorLabel = "Inspector";

/**
 * The inspector pane `WorkflowWorkbench` renders unless the host hides or replaces it: a docked,
 * resizable and collapsible `EditorPane` that becomes an overlay drawer on narrow containers.
 */
export function WorkflowWorkbenchInspectorPane<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
>({
  controller,
  execution,
  humanTasks,
  id,
  panel,
  renderExecutionDetails,
}: {
  controller: WorkflowWorkbenchController<TNodeData, TEdgeData, TTemplateData>;
  execution: WorkflowExecutionSnapshot | null | undefined;
  humanTasks: WorkflowWorkbenchHumanTasks | undefined;
  id: string;
  panel: WorkflowWorkbenchOverlayState["inspector"];
  renderExecutionDetails: WorkflowWorkbenchProps<
    TNodeData,
    TEdgeData,
    TTemplateData
  >["renderExecutionDetails"];
}) {
  const {
    configuration: { renderInspector, typeDefinitions },
    inspector: { context: inspectorContext },
    selectedNode,
  } = controller;

  return (
    <EditorPane
      id={id}
      side="end"
      label={workflowWorkbenchInspectorLabel}
      data-workflow-pane="inspector"
      size={panel.size}
      defaultSize={workflowWorkbenchInspectorDefaultSize}
      minSize={260}
      maxSize={560}
      onSizeChange={panel.setSize}
      onResizeEnd={panel.commitSize}
      collapsed={panel.collapsed}
      onCollapsedChange={panel.setCollapsed}
      overlayOpen={panel.overlayOpen}
      onOverlayOpenChange={panel.setOverlayOpen}
    >
      <EditorPaneHeader title={workflowWorkbenchInspectorLabel} />
      <EditorPaneContent
        data-slot="workflow-inspector"
        // The inspector's sticky Apply/Reset footer sits flush with the pane's bottom edge.
        className="grid content-start gap-3 overscroll-contain pb-0"
      >
        <WorkflowHumanTasksSection
          humanTasks={humanTasks}
          nodes={controller.document.nodes}
          selectedNode={selectedNode}
          showAll={!inspectorContext.selectedEdge}
          typeDeclarations={controller.document.typeDeclarations}
          typeDefinitions={typeDefinitions}
        />
        {inspectorContext.selectedEdge && !selectedNode ? (
          <WorkflowEdgeRunValue
            execution={execution}
            edge={inspectorContext.selectedEdge}
            document={controller.document as WorkflowEditorDocument<unknown, unknown>}
            typeDefinitions={typeDefinitions}
            {...(inspectorContext.artifactAccess
              ? { artifactAccess: inspectorContext.artifactAccess }
              : {})}
          />
        ) : null}
        {execution && selectedNode ? (
          <WorkflowExecutionDetails
            execution={execution}
            node={selectedNode}
            renderExecutionDetails={renderExecutionDetails}
            document={controller.document as WorkflowEditorDocument<unknown, unknown>}
            typeDefinitions={typeDefinitions}
            {...(inspectorContext.artifactAccess
              ? { artifactAccess: inspectorContext.artifactAccess }
              : {})}
          />
        ) : null}
        {renderInspector ? (
          renderInspector(inspectorContext)
        ) : (
          <DefaultWorkflowInspector context={inspectorContext} />
        )}
      </EditorPaneContent>
    </EditorPane>
  );
}
