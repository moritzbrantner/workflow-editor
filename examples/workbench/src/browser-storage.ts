import {
  defaultWorkflowEditorBuiltInSettings,
  type WorkflowEditorSettings,
  type WorkflowEditorNodeTemplate,
} from "@moritzbrantner/workflow-editor";

import { type ExampleNodeData } from "./node-templates";

export const storageKey = "moritzbrantner.workflow-editor.examples.v1";
/** Published shared template revisions (#65): this static host's part of the node catalog. */
export const sharedTemplatesStorageKey =
  "moritzbrantner.workflow-editor.examples.shared-templates.v1";

export function loadSharedTemplates(): WorkflowEditorNodeTemplate<ExampleNodeData>[] {
  try {
    const stored = JSON.parse(window.localStorage.getItem(sharedTemplatesStorageKey) ?? "[]");
    return Array.isArray(stored)
      ? stored.filter(
          (template): template is WorkflowEditorNodeTemplate<ExampleNodeData> =>
            typeof template?.id === "string" && typeof template?.shared?.templateId === "string",
        )
      : [];
  } catch {
    return [];
  }
}
export const settingsStorageKey = `${storageKey}.settings.v1`;

export function loadWorkbenchSettings(): WorkflowEditorSettings {
  const defaults: WorkflowEditorSettings = { editor: defaultWorkflowEditorBuiltInSettings };
  try {
    const stored = JSON.parse(window.localStorage.getItem(settingsStorageKey) ?? "null") as {
      editor?: { portTypeColors?: unknown };
    } | null;
    const colors = stored?.editor?.portTypeColors;
    if (!colors || typeof colors !== "object" || Array.isArray(colors)) {
      return defaults;
    }
    const portTypeColors = Object.fromEntries(
      Object.entries(colors).filter(
        ([name, color]) =>
          name.trim() && typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color),
      ),
    ) as Record<string, string>;
    return { editor: { ...defaultWorkflowEditorBuiltInSettings, portTypeColors } };
  } catch {
    return defaults;
  }
}
