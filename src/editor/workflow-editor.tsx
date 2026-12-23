import { Button, EditorToolbarButton, WorkbenchToolbar, cn } from "@moritzbrantner/ui";
import { BracesIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { listWorkflowEditorLinkedInstances, type WorkflowEditorNodeTemplate } from "../core";
import { canRedoWorkflowEditorHistory, canUndoWorkflowEditorHistory } from "../history";
import { WorkflowWorkbench } from "../react";
import {
  WorkflowEditorCompactDocumentToolbar,
  WorkflowEditorDefaultDocumentToolbar,
} from "./document-toolbars";
import type { WorkflowEditorProps } from "./editor-types";
import { useWorkflowEditorSession } from "./library-session";
import { NativeWorkflowTypes } from "./native-types";

export function WorkflowEditor<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>(input: WorkflowEditorProps<TNodeData, TEdgeData, TTemplateData, TAppSettings>) {
  const {
    artifactAccess,
    chrome,
    className,
    execution,
    formatExecutionLabel,
    humanTasks,
    inspectorFieldRenderers,
    layout = "default",
    onNodeTemplatesChange,
    onRunWorkflow,
    onTestWorkflow,
    renderChrome,
    renderCompactMenuActions,
    renderExecutionDetails,
    renderToolbarActions,
    triggerActivation,
    typeDefinitions,
  } = input;
  const { controller, navigationKey, updateActiveEntry, workbenchProps } =
    useWorkflowEditorSession(input);
  const {
    activeDocument,
    activeEntry,
    documentPathCrumbs,
    documentPathEntries,
    history,
    library,
    readOnly,
  } = controller;
  const { compactControls, enableNestedWorkflows, showDocumentPath } = controller.settings.editor;
  const [showTypes, setShowTypes] = useState(false);
  // The host learns which library entry it activates, so it can keep a stable workflow id (#91).
  const activeEntryId = activeEntry?.id;
  const boundTriggerActivation = useMemo(() => {
    if (!triggerActivation || !activeEntryId) return triggerActivation;
    const { activate, inspect } = triggerActivation;
    return {
      ...triggerActivation,
      activate: (request: Parameters<typeof activate>[0]) =>
        activate({ ...request, documentId: activeEntryId }),
      ...(inspect
        ? {
            inspect: (request: Parameters<typeof inspect>[0]) =>
              inspect({ ...request, documentId: activeEntryId }),
          }
        : {}),
    };
  }, [triggerActivation, activeEntryId]);
  // A crumb or menu item that opened another level is gone afterwards; keyboard focus continues
  // on the canvas instead of falling back to the page (#257).
  const sectionRef = useRef<HTMLElement | null>(null);
  const previousNavigationKeyRef = useRef(navigationKey);
  useEffect(() => {
    if (previousNavigationKeyRef.current === navigationKey) return;
    previousNavigationKeyRef.current = navigationKey;
    const section = sectionRef.current;
    const active = section?.ownerDocument.activeElement;
    if (section && (!active || active === section.ownerDocument.body)) {
      section
        .querySelector<HTMLElement>("[data-slot='workflow-builder-surface']")
        ?.focus({ preventScroll: true });
    }
  }, [navigationKey]);
  const updatePortTypeColors = (colors: Readonly<Record<string, string>>) => {
    controller.catalog.actions.updateBuiltInSetting("portTypeColors", colors);
  };
  const documentControlsChrome =
    chrome?.documentControls ?? (compactControls ? "compact-menu" : "default");
  const documentPathChrome = chrome?.documentPath ?? "default";

  return (
    <section
      ref={sectionRef}
      className={cn(layout === "unstyled" ? "min-w-0" : "grid gap-3", className)}
      data-testid="workflow-editor"
    >
      {renderChrome?.(controller)}
      {typeof documentControlsChrome === "function" ? (
        documentControlsChrome(controller)
      ) : documentControlsChrome === "hidden" ||
        layout === "unstyled" ? null : documentControlsChrome === "compact-menu" ? (
        <WorkflowEditorCompactDocumentToolbar
          controller={controller}
          renderCompactMenuActions={renderCompactMenuActions}
        />
      ) : (
        <WorkflowEditorDefaultDocumentToolbar controller={controller} />
      )}

      {typeof documentPathChrome === "function" ? (
        documentPathChrome(controller)
      ) : documentPathChrome === "hidden" || layout === "unstyled" ? null : enableNestedWorkflows &&
        showDocumentPath &&
        documentPathChrome === "breadcrumb" ? (
        <WorkbenchToolbar
          className="flex flex-wrap items-center gap-2 border border-border bg-background px-3 py-2"
          aria-label="Workflow path"
        >
          <span className="text-xs text-muted-foreground">Path</span>
          {documentPathEntries.map((item, index) => (
            <Button
              key={`${item.documentId}-${index}`}
              type="button"
              size="sm"
              variant={index === documentPathEntries.length - 1 ? "secondary" : "ghost"}
              disabled={!item.entry || index === documentPathEntries.length - 1}
              onClick={() => controller.actions.selectDocumentPathItem(index)}
            >
              {documentPathCrumbs[index]?.label ??
                item.entry?.name ??
                `Missing: ${item.documentId}`}
            </Button>
          ))}
        </WorkbenchToolbar>
      ) : null}

      <div className="relative grid min-h-0 min-w-0">
        <WorkflowWorkbench
          {...workbenchProps}
          sharedTemplates={
            onNodeTemplatesChange
              ? {
                  // Publishing adds an immutable revision to the host catalog (#65, TECH-001).
                  onPublish: (template) =>
                    onNodeTemplatesChange([
                      ...workbenchProps.nodeTemplates,
                      template as unknown as WorkflowEditorNodeTemplate<TTemplateData>,
                    ]),
                  listInstances: (templateId) =>
                    listWorkflowEditorLinkedInstances(
                      library.documents as unknown as Parameters<
                        typeof listWorkflowEditorLinkedInstances
                      >[0],
                      templateId,
                      workbenchProps.nodeTemplates as unknown as Parameters<
                        typeof listWorkflowEditorLinkedInstances
                      >[2],
                    ),
                }
              : undefined
          }
          chrome={{
            ...(chrome?.workbenchToolbar ? { toolbar: chrome.workbenchToolbar } : {}),
            ...(chrome?.palette ? { palette: chrome.palette } : {}),
            ...(chrome?.inspector ? { inspector: chrome.inspector } : {}),
          }}
          layout={layout}
          execution={execution}
          inspectorFieldRenderers={inspectorFieldRenderers}
          triggerActivation={boundTriggerActivation}
          humanTasks={humanTasks}
          artifactAccess={artifactAccess}
          inputProfiles={
            activeEntry
              ? {
                  profiles: activeEntry.inputProfiles ?? [],
                  onChange: (profiles) =>
                    updateActiveEntry((entry) => ({
                      ...entry,
                      ...(profiles.length
                        ? { inputProfiles: profiles }
                        : { inputProfiles: undefined }),
                    })),
                  ...(onRunWorkflow
                    ? {
                        onRun: (values, profile) =>
                          onRunWorkflow(values, profile, {
                            documentId: activeEntry.id,
                            document: activeEntry.document,
                          }),
                      }
                    : {}),
                  ...(onTestWorkflow
                    ? {
                        onTest: (values, profile, options) =>
                          onTestWorkflow(values, profile, options, {
                            documentId: activeEntry.id,
                            document: activeEntry.document,
                          }),
                      }
                    : {}),
                }
              : undefined
          }
          formatExecutionLabel={formatExecutionLabel}
          renderExecutionDetails={renderExecutionDetails}
          history={{
            canUndo: canUndoWorkflowEditorHistory(history),
            canRedo: canRedoWorkflowEditorHistory(history),
            undo: controller.actions.undo,
            redo: controller.actions.redo,
          }}
          renderToolbarActions={(context) => (
            <>
              <EditorToolbarButton
                label="Types"
                icon={<BracesIcon aria-hidden="true" />}
                showLabel
                variant={showTypes ? "secondary" : "ghost"}
                aria-expanded={showTypes}
                onClick={() => setShowTypes(!showTypes)}
              />
              {renderToolbarActions?.(context)}
            </>
          )}
        />
        {showTypes ? (
          <aside
            aria-label="Workflow types"
            className="absolute bottom-0 right-0 top-10 z-[21000] grid w-80 max-w-full content-start gap-3 overflow-auto rounded-md border border-border bg-card p-3 shadow-md"
          >
            <h2 className="sr-only">Workflow types</h2>
            <Button type="button" size="sm" variant="outline" onClick={() => setShowTypes(false)}>
              Close types
            </Button>
            <NativeWorkflowTypes
              key={`${activeEntry?.id}:${activeDocument.typeDeclarations ?? ""}`}
              document={activeDocument}
              definitions={typeDefinitions ?? []}
              selectedNodeId={controller.selection.nodeIds[0]}
              readOnly={readOnly}
              portTypeColors={controller.settings.editor.portTypeColors}
              onPortTypeColorsChange={
                controller.catalog.writable.settings ? updatePortTypeColors : undefined
              }
              onChange={controller.actions.updateActiveDocument}
            />
          </aside>
        ) : null}
      </div>
    </section>
  );
}

export function WorkflowEditorDefaultLayout({ children }: { children?: ReactNode }) {
  return <section className="grid gap-3">{children}</section>;
}
