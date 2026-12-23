import { formatEditorShortcutLabel } from "@moenarch/editor-core/hotkeys";
import {
  Badge,
  Button,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  WorkbenchToolbar,
  cn,
} from "@moritzbrantner/ui";
import { ChevronDownIcon, Redo2Icon, Undo2Icon } from "lucide-react";
import type { ReactNode } from "react";
import { canRedoWorkflowEditorHistory, canUndoWorkflowEditorHistory } from "../history";
import { defaultWorkflowWorkbenchHotkeys } from "../react";
import {
  WorkflowEditorBundleTransferButtons,
  WorkflowEditorBundleTransferStatus,
} from "./bundle-transfer";
import {
  WorkflowEditorDocumentProblems,
  WorkflowEditorImportErrorAlert,
  WorkflowEditorImportJsonButton,
  WorkflowEditorStorageRecoveryAlert,
  formatSaveState,
} from "./chrome";
import { WorkflowEditorDocumentTabs } from "./document-tabs";
import type { WorkflowEditorController } from "./editor-types";
import {
  WorkflowEditorCompareVersionsButton,
  WorkflowEditorVersionComparison,
} from "./version-compare";

// The two document toolbars `WorkflowEditor` renders itself. Hosts compose their own from the
// exported pieces in `chrome.tsx`.

function DocumentAlerts<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
  TAppSettings extends Record<string, unknown>,
>({
  controller,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
}) {
  return (
    <>
      <WorkflowEditorImportErrorAlert controller={controller} />
      <WorkflowEditorBundleTransferStatus controller={controller} />
      <WorkflowEditorVersionComparison controller={controller} />
      <WorkflowEditorStorageRecoveryAlert controller={controller} />
      <WorkflowEditorDocumentProblems controller={controller} />
    </>
  );
}

export function WorkflowEditorCompactDocumentToolbar<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
  TAppSettings extends Record<string, unknown>,
>({
  controller,
  renderCompactMenuActions,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
  renderCompactMenuActions?: () => ReactNode;
}) {
  const {
    activeEntry,
    documentPath,
    history,
    library,
    nameDraft,
    readOnly,
    saveState,
    selectedVersionId,
  } = controller;

  return (
    <WorkbenchToolbar className="flex flex-wrap items-center justify-between gap-2 border border-border bg-background px-2 py-1">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              data-workflow-document-menu-trigger=""
              className="min-w-0 max-w-full font-semibold"
            >
              <span className="truncate">{activeEntry?.name ?? "Workflow"}</span>
              <ChevronDownIcon aria-hidden="true" className="text-muted-foreground" />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            aria-label="Workflow document menu"
            align="start"
            className="z-[22000] w-80 p-3"
            onCloseAutoFocus={(event) => event.preventDefault()}
          >
            <div className="grid gap-3" onKeyDown={(event) => event.stopPropagation()}>
              <div className="grid gap-1.5">
                <h2 className="text-sm font-semibold">Workflow</h2>
                <select
                  aria-label="Workflow document"
                  className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                  value={activeEntry?.id ?? ""}
                  disabled={library.documents.length === 0}
                  onChange={(event) => controller.actions.openDocument(event.target.value)}
                >
                  {library.documents.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-1.5">
                <Input
                  aria-label="Document name"
                  className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                  value={nameDraft}
                  disabled={readOnly || !activeEntry}
                  onChange={(event) => controller.actions.setNameDraft(event.target.value)}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={readOnly || !activeEntry}
                  onClick={controller.actions.renameDocument}
                >
                  Rename
                </Button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={readOnly}
                  onClick={controller.actions.createDocument}
                >
                  New
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={readOnly || !activeEntry}
                  onClick={controller.actions.duplicateDocument}
                >
                  Duplicate
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={readOnly || !activeEntry || library.documents.length <= 1}
                  onClick={controller.actions.deleteDocument}
                >
                  Delete
                </Button>
              </div>

              <hr className="border-border" />

              <div className="grid gap-1.5">
                <h2 className="text-sm font-semibold">Versions and files</h2>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={readOnly || !activeEntry}
                    onClick={controller.actions.saveVersion}
                  >
                    Save version
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={readOnly || !selectedVersionId}
                    onClick={controller.actions.restoreVersion}
                  >
                    Restore
                  </Button>
                  <WorkflowEditorCompareVersionsButton controller={controller} />
                </div>
                <select
                  aria-label="Saved versions"
                  className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                  value={selectedVersionId}
                  disabled={readOnly || !activeEntry || activeEntry.versions.length === 0}
                  onChange={(event) => controller.actions.setSelectedVersionId(event.target.value)}
                >
                  <option value="">No saved versions</option>
                  {activeEntry?.versions.map((version) => (
                    <option key={version.id} value={version.id}>
                      v{version.version} {version.name}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <WorkflowEditorImportJsonButton controller={controller} />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!activeEntry}
                    onClick={controller.actions.exportDocument}
                  >
                    Export JSON
                  </Button>
                  <WorkflowEditorBundleTransferButtons controller={controller} />
                </div>
              </div>

              {renderCompactMenuActions ? (
                <>
                  <hr className="border-border" />
                  <div className="grid gap-2">{renderCompactMenuActions()}</div>
                </>
              ) : null}

              <hr className="border-border" />

              <div className="grid gap-1.5 text-xs text-muted-foreground">
                <h2 className="text-sm font-semibold text-foreground">Hotkeys</h2>
                <div className="flex justify-between gap-3">
                  <span>Duplicate selection</span>
                  <span>
                    {formatEditorShortcutLabel(defaultWorkflowWorkbenchHotkeys.duplicateNode)}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span>Copy selection</span>
                  <span>
                    {formatEditorShortcutLabel(defaultWorkflowWorkbenchHotkeys.copySelection)}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span>Paste selection</span>
                  <span>
                    {formatEditorShortcutLabel(defaultWorkflowWorkbenchHotkeys.pasteSelection)}
                  </span>
                </div>
              </div>
            </div>
          </PopoverContent>
        </Popover>
        {controller.tabs.length > 1 || documentPath.length > 1 ? (
          <WorkflowEditorDocumentTabs controller={controller} showOpenSelect={false} />
        ) : null}
      </div>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={readOnly || !canUndoWorkflowEditorHistory(history)}
          onClick={controller.actions.undo}
          aria-label="Undo"
        >
          <Undo2Icon aria-hidden="true" />
          <span className="max-sm:sr-only">Undo</span>
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={readOnly || !canRedoWorkflowEditorHistory(history)}
          onClick={controller.actions.redo}
          aria-label="Redo"
        >
          <Redo2Icon aria-hidden="true" />
          <span className="max-sm:sr-only">Redo</span>
        </Button>
        {/* The routine saved state is quiet text; only states that need attention are badges. */}
        {saveState === "saved" || saveState === "loading" ? (
          <span
            data-testid="save-state"
            data-save-state={saveState}
            className="px-1 text-xs text-muted-foreground"
          >
            {formatSaveState(saveState)}
          </span>
        ) : (
          <Badge
            variant={saveState === "error" ? "outline" : "secondary"}
            data-testid="save-state"
            data-save-state={saveState}
            className={cn(saveState === "error" && "border-destructive/60 text-destructive")}
          >
            {formatSaveState(saveState)}
          </Badge>
        )}
      </div>
      <DocumentAlerts controller={controller} />
    </WorkbenchToolbar>
  );
}

export function WorkflowEditorDefaultDocumentToolbar<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
  TAppSettings extends Record<string, unknown>,
>({
  controller,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
}) {
  const {
    activeDocument,
    activeEntry,
    history,
    library,
    nameDraft,
    readOnly,
    saveState,
    selectedVersionId,
    settings: {
      editor: { showDocumentStats },
    },
  } = controller;

  return (
    <>
      <WorkbenchToolbar className="flex flex-wrap items-center justify-between gap-3 border border-border bg-background px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <WorkflowEditorDocumentTabs controller={controller} />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={readOnly}
            onClick={controller.actions.createDocument}
          >
            New
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={readOnly || !activeEntry}
            onClick={controller.actions.duplicateDocument}
          >
            Duplicate document
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={readOnly || !activeEntry || library.documents.length <= 1}
            onClick={controller.actions.deleteDocument}
          >
            Delete document
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={saveState === "error" ? "outline" : "secondary"} data-testid="save-state">
            {formatSaveState(saveState)}
          </Badge>
          {showDocumentStats ? (
            <>
              <Badge variant="outline" data-testid="active-node-count">
                {activeDocument.nodes.length} nodes
              </Badge>
              <Badge variant="outline" data-testid="active-edge-count">
                {activeDocument.edges.length} edges
              </Badge>
            </>
          ) : null}
        </div>
      </WorkbenchToolbar>

      <WorkbenchToolbar className="flex flex-wrap items-center justify-between gap-3 border border-border bg-background px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="Document name"
            className="h-9 min-w-48 rounded-md border border-input bg-background px-2 text-sm"
            value={nameDraft}
            disabled={readOnly || !activeEntry}
            onChange={(event) => controller.actions.setNameDraft(event.target.value)}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={readOnly || !activeEntry}
            onClick={controller.actions.renameDocument}
          >
            Rename
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={readOnly || !canUndoWorkflowEditorHistory(history)}
            onClick={controller.actions.undo}
            aria-label="Undo"
          >
            Undo
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={readOnly || !canRedoWorkflowEditorHistory(history)}
            onClick={controller.actions.redo}
            aria-label="Redo"
          >
            Redo
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={readOnly || !activeEntry}
            onClick={controller.actions.saveVersion}
          >
            Save version
          </Button>
          <select
            aria-label="Saved versions"
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            value={selectedVersionId}
            disabled={readOnly || !activeEntry || activeEntry.versions.length === 0}
            onChange={(event) => controller.actions.setSelectedVersionId(event.target.value)}
          >
            <option value="">No saved versions</option>
            {activeEntry?.versions.map((version) => (
              <option key={version.id} value={version.id}>
                v{version.version} {version.name}
              </option>
            ))}
          </select>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={readOnly || !selectedVersionId}
            onClick={controller.actions.restoreVersion}
          >
            Restore version
          </Button>
          <WorkflowEditorCompareVersionsButton controller={controller} />
          <WorkflowEditorImportJsonButton controller={controller} />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!activeEntry}
            onClick={controller.actions.exportDocument}
          >
            Export JSON
          </Button>
          <WorkflowEditorBundleTransferButtons controller={controller} />
        </div>
        <DocumentAlerts controller={controller} />
      </WorkbenchToolbar>
    </>
  );
}
