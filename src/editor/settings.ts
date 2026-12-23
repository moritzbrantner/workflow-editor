import { defaultWorkflowEditorMaxVersions } from "../persistence";

export type WorkflowEditorBuiltInSettings = {
  compactControls: boolean;
  enableNestedWorkflows: boolean;
  maxNestedWorkflowDepth: number;
  maxVersions: number;
  portTypeColors: Readonly<Record<string, string>>;
  readOnly: boolean;
  showDocumentPath: boolean;
  showDocumentStats: boolean;
  showWorkbenchStats: boolean;
};

export type WorkflowEditorSettings<
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
> = {
  editor: WorkflowEditorBuiltInSettings;
  app?: TAppSettings;
};

export type WorkflowEditorSettingsField<TAppSettings extends Record<string, unknown>> = {
  key: keyof TAppSettings & string;
  label: string;
  description?: string;
  kind: "boolean" | "number" | "string" | "select";
  min?: number;
  max?: number;
  step?: number;
  options?: Array<{ value: string; label: string }>;
};

export const defaultWorkflowEditorBuiltInSettings: WorkflowEditorBuiltInSettings = {
  compactControls: false,
  enableNestedWorkflows: true,
  maxNestedWorkflowDepth: 64,
  maxVersions: defaultWorkflowEditorMaxVersions,
  portTypeColors: {},
  readOnly: false,
  showDocumentPath: true,
  showDocumentStats: true,
  showWorkbenchStats: true,
};

type WorkflowEditorSettingsResolutionProps<
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
> = {
  compactControls?: boolean;
  enableNestedWorkflows?: boolean;
  maxNestedWorkflowDepth?: number;
  maxVersions?: number;
  readOnly?: boolean;
  settings?: Partial<WorkflowEditorSettings<TAppSettings>>;
  showDocumentPath?: boolean;
  showDocumentStats?: boolean;
  showWorkbenchStats?: boolean;
};

export function resolveWorkflowEditorSettings<
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>({
  compactControls,
  enableNestedWorkflows,
  maxNestedWorkflowDepth,
  maxVersions,
  readOnly,
  settings,
  showDocumentPath,
  showDocumentStats,
  showWorkbenchStats,
}: WorkflowEditorSettingsResolutionProps<TAppSettings>): WorkflowEditorSettings<TAppSettings> {
  const editor = {
    ...defaultWorkflowEditorBuiltInSettings,
    ...(settings?.editor ?? {}),
    ...(compactControls !== undefined ? { compactControls } : {}),
    ...(enableNestedWorkflows !== undefined ? { enableNestedWorkflows } : {}),
    ...(maxNestedWorkflowDepth !== undefined ? { maxNestedWorkflowDepth } : {}),
    ...(maxVersions !== undefined ? { maxVersions } : {}),
    ...(readOnly !== undefined ? { readOnly } : {}),
    ...(showDocumentPath !== undefined ? { showDocumentPath } : {}),
    ...(showDocumentStats !== undefined ? { showDocumentStats } : {}),
    ...(showWorkbenchStats !== undefined ? { showWorkbenchStats } : {}),
  };

  return {
    editor,
    ...(settings?.app ? { app: settings.app as TAppSettings } : {}),
  };
}

export function updateWorkflowEditorBuiltInSetting<
  TAppSettings extends Record<string, unknown>,
  K extends keyof WorkflowEditorBuiltInSettings,
>(
  settings: WorkflowEditorSettings<TAppSettings>,
  key: K,
  value: WorkflowEditorBuiltInSettings[K],
): WorkflowEditorSettings<TAppSettings> {
  return { ...settings, editor: { ...settings.editor, [key]: value } };
}

export function updateWorkflowEditorAppSetting<
  TAppSettings extends Record<string, unknown>,
  K extends keyof TAppSettings & string,
>(
  settings: WorkflowEditorSettings<TAppSettings>,
  key: K,
  value: TAppSettings[K],
): WorkflowEditorSettings<TAppSettings> {
  return { ...settings, app: { ...(settings.app ?? ({} as TAppSettings)), [key]: value } };
}
