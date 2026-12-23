import { Badge, Input } from "@moritzbrantner/ui";
import { ExactNumberInput } from "../react/exact-number-input";
import type { WorkflowEditorController } from "./editor-types";

export function WorkflowEditorSettingsPanel<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>({
  controller,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
}) {
  return (
    <section className="grid gap-4 rounded-md border border-border bg-card p-3 text-sm">
      <WorkflowEditorBuiltInSettingsPanel controller={controller} />
      <WorkflowEditorAppSettingsPanel controller={controller} />
    </section>
  );
}

export function WorkflowEditorBuiltInSettingsPanel<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>({
  controller,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
}) {
  const disabled = !controller.catalog.writable.settings;
  const editor = controller.catalog.settings.editor;

  return (
    <section className="grid gap-3" aria-label="Editor settings">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">Editor settings</h2>
        {!controller.catalog.writable.settings ? <Badge variant="outline">Read only</Badge> : null}
      </div>
      <WorkflowEditorBooleanSetting
        label="Compact controls"
        checked={editor.compactControls}
        disabled={disabled}
        onChange={(value) =>
          controller.catalog.actions.updateBuiltInSetting("compactControls", value)
        }
      />
      <WorkflowEditorBooleanSetting
        label="Enable nested workflows"
        checked={editor.enableNestedWorkflows}
        disabled={disabled}
        onChange={(value) =>
          controller.catalog.actions.updateBuiltInSetting("enableNestedWorkflows", value)
        }
      />
      <WorkflowEditorNumberSetting
        label="Max nested workflow depth"
        value={editor.maxNestedWorkflowDepth}
        min={1}
        step={1}
        disabled={disabled}
        onChange={(value) =>
          controller.catalog.actions.updateBuiltInSetting("maxNestedWorkflowDepth", value)
        }
      />
      <WorkflowEditorNumberSetting
        label="Max versions"
        value={editor.maxVersions}
        min={1}
        step={1}
        disabled={disabled}
        onChange={(value) => controller.catalog.actions.updateBuiltInSetting("maxVersions", value)}
      />
      <WorkflowEditorBooleanSetting
        label="Read only"
        checked={editor.readOnly}
        disabled={disabled}
        onChange={(value) => controller.catalog.actions.updateBuiltInSetting("readOnly", value)}
      />
      <WorkflowEditorBooleanSetting
        label="Show document path"
        checked={editor.showDocumentPath}
        disabled={disabled}
        onChange={(value) =>
          controller.catalog.actions.updateBuiltInSetting("showDocumentPath", value)
        }
      />
      <WorkflowEditorBooleanSetting
        label="Show document stats"
        checked={editor.showDocumentStats}
        disabled={disabled}
        onChange={(value) =>
          controller.catalog.actions.updateBuiltInSetting("showDocumentStats", value)
        }
      />
      <WorkflowEditorBooleanSetting
        label="Show workbench stats"
        checked={editor.showWorkbenchStats}
        disabled={disabled}
        onChange={(value) =>
          controller.catalog.actions.updateBuiltInSetting("showWorkbenchStats", value)
        }
      />
    </section>
  );
}

export function WorkflowEditorAppSettingsPanel<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>({
  controller,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
}) {
  if (controller.catalog.settingsFields.length === 0) {
    return null;
  }

  const disabled = !controller.catalog.writable.settings;
  const appSettings = controller.catalog.settings.app ?? ({} as TAppSettings);

  return (
    <section className="grid gap-3" aria-label="App settings">
      <h2 className="text-sm font-semibold">App settings</h2>
      {controller.catalog.settingsFields.map((field) => {
        const value = appSettings[field.key];
        return (
          <label key={field.key} className="grid gap-1.5">
            <span className="text-xs font-medium">{field.label}</span>
            {field.description ? (
              <span className="text-xs text-muted-foreground">{field.description}</span>
            ) : null}
            {field.kind === "boolean" ? (
              <input
                type="checkbox"
                className="size-4"
                checked={value === true}
                disabled={disabled}
                onChange={(event) =>
                  controller.catalog.actions.updateAppSetting(
                    field.key,
                    event.target.checked as TAppSettings[typeof field.key],
                  )
                }
              />
            ) : field.kind === "number" ? (
              <ExactNumberInput
                aria-label={field.label}
                value={typeof value === "number" ? value : null}
                min={field.min}
                max={field.max}
                step={field.step}
                disabled={disabled}
                onValueChange={(nextValue) => {
                  if (nextValue === null) return;
                  controller.catalog.actions.updateAppSetting(
                    field.key,
                    nextValue as TAppSettings[typeof field.key],
                  );
                }}
              />
            ) : field.kind === "select" ? (
              <select
                aria-label={field.label}
                className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                value={typeof value === "string" ? value : ""}
                disabled={disabled}
                onChange={(event) =>
                  controller.catalog.actions.updateAppSetting(
                    field.key,
                    event.target.value as TAppSettings[typeof field.key],
                  )
                }
              >
                {(field.options ?? []).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                aria-label={field.label}
                value={typeof value === "string" ? value : ""}
                disabled={disabled}
                onChange={(event) =>
                  controller.catalog.actions.updateAppSetting(
                    field.key,
                    event.target.value as TAppSettings[typeof field.key],
                  )
                }
              />
            )}
          </label>
        );
      })}
    </section>
  );
}

export function WorkflowEditorBooleanSetting({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3">
      <span>{label}</span>
      <input
        aria-label={label}
        type="checkbox"
        className="size-4"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

function WorkflowEditorNumberSetting({
  disabled,
  label,
  max,
  min,
  onChange,
  step,
  value,
}: {
  disabled?: boolean;
  label: string;
  max?: number;
  min?: number;
  onChange: (value: number) => void;
  step?: number;
  value: number;
}) {
  return (
    <label className="grid gap-1.5">
      <span className="text-xs font-medium">{label}</span>
      {/* Built-in numeric settings are whole-number counts. */}
      <ExactNumberInput
        aria-label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        integer
        disabled={disabled}
        onValueChange={(nextValue) => {
          if (nextValue !== null) onChange(nextValue);
        }}
      />
    </label>
  );
}
