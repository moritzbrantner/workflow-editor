import {
  createWorkflowEditorNodeTemplateRegistry,
  resolveWorkflowEditorDocumentTypes,
  type WorkflowEditorDocument,
  type WorkflowEditorNodeTemplate,
  type WorkflowEditorNodeTemplateRegistry,
  type WorkflowEditorTypeDefinition,
} from "../core";
import {
  updateWorkflowEditorAppSetting,
  updateWorkflowEditorBuiltInSetting,
  type WorkflowEditorBuiltInSettings,
  type WorkflowEditorSettings,
  type WorkflowEditorSettingsField,
} from "./settings";

export type WorkflowEditorCatalogController<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  _TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
> = {
  settings: WorkflowEditorSettings<TAppSettings>;
  settingsFields: readonly WorkflowEditorSettingsField<TAppSettings>[];
  typeDefinitions: readonly WorkflowEditorTypeDefinition[];
  nodeTemplates: readonly WorkflowEditorNodeTemplate<TTemplateData>[];
  /** Validation and lookups for `nodeTemplates`, shared with the palette. */
  nodeTemplateRegistry: WorkflowEditorNodeTemplateRegistry<TTemplateData>;
  writable: {
    settings: boolean;
    typeDefinitions: boolean;
    nodeTemplates: boolean;
  };
  actions: {
    updateSettings(next: WorkflowEditorSettings<TAppSettings>): void;
    updateBuiltInSetting<K extends keyof WorkflowEditorBuiltInSettings>(
      key: K,
      value: WorkflowEditorBuiltInSettings[K],
    ): void;
    updateAppSetting<K extends keyof TAppSettings & string>(key: K, value: TAppSettings[K]): void;
    createTypeDefinition(): void;
    updateTypeDefinition(name: string, next: WorkflowEditorTypeDefinition): void;
    duplicateTypeDefinition(name: string): void;
    deleteTypeDefinition(name: string): void;
    createNodeTemplate(): void;
    updateNodeTemplate(id: string, next: WorkflowEditorNodeTemplate<TTemplateData>): void;
    duplicateNodeTemplate(id: string): void;
    deleteNodeTemplate(id: string): void;
  };
};

/**
 * Host type definitions feed inferred ports (for example Object Decomposition outputs), so a
 * catalog edit reprojects the active document with the new definitions at this mutation boundary.
 */
export function withWorkflowEditorCatalogReprojection<TNodeData, TEdgeData>(
  onTypeDefinitionsChange:
    | ((definitions: readonly WorkflowEditorTypeDefinition[]) => void)
    | undefined,
  activeDocument: WorkflowEditorDocument<TNodeData, TEdgeData> | undefined,
  updateDocument: (document: WorkflowEditorDocument<TNodeData, TEdgeData>) => void,
) {
  if (!onTypeDefinitionsChange) {
    return undefined;
  }
  return (definitions: readonly WorkflowEditorTypeDefinition[]) => {
    onTypeDefinitionsChange(definitions);
    if (!activeDocument) {
      return;
    }
    let projected: WorkflowEditorDocument<TNodeData, TEdgeData>;
    try {
      projected = resolveWorkflowEditorDocumentTypes(activeDocument, {
        typeDefinitions: definitions,
      });
    } catch {
      // Invalid catalog states surface through validation; keep the document unchanged.
      return;
    }
    if (JSON.stringify(projected) !== JSON.stringify(activeDocument)) {
      updateDocument(projected);
    }
  };
}

export function createWorkflowEditorCatalogController<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
  TAppSettings extends Record<string, unknown>,
>({
  settings,
  settingsFields,
  typeDefinitions = [],
  nodeTemplates,
  onSettingsChange,
  onTypeDefinitionsChange,
  onNodeTemplatesChange,
}: {
  settings: WorkflowEditorSettings<TAppSettings>;
  settingsFields: readonly WorkflowEditorSettingsField<TAppSettings>[];
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
  nodeTemplates: ReadonlyArray<WorkflowEditorNodeTemplate<TTemplateData>>;
  onSettingsChange?: (settings: WorkflowEditorSettings<TAppSettings>) => void;
  onTypeDefinitionsChange?: (definitions: readonly WorkflowEditorTypeDefinition[]) => void;
  onNodeTemplatesChange?: (
    templates: ReadonlyArray<WorkflowEditorNodeTemplate<TTemplateData>>,
  ) => void;
}): WorkflowEditorCatalogController<TNodeData, TEdgeData, TTemplateData, TAppSettings> {
  const updateSettings = (next: WorkflowEditorSettings<TAppSettings>) => {
    onSettingsChange?.(next);
  };

  return {
    settings,
    settingsFields,
    typeDefinitions,
    nodeTemplates,
    nodeTemplateRegistry: createWorkflowEditorNodeTemplateRegistry(nodeTemplates, {
      typeDefinitions,
    }),
    writable: {
      settings: Boolean(onSettingsChange),
      typeDefinitions: Boolean(onTypeDefinitionsChange),
      nodeTemplates: Boolean(onNodeTemplatesChange),
    },
    actions: {
      updateSettings,
      updateBuiltInSetting: (key, value) => {
        updateSettings(updateWorkflowEditorBuiltInSetting(settings, key, value));
      },
      updateAppSetting: (key, value) => {
        updateSettings(updateWorkflowEditorAppSetting(settings, key, value));
      },
      createTypeDefinition: () => {
        if (!onTypeDefinitionsChange) {
          return;
        }
        const names = new Set(typeDefinitions.map((definition) => definition.name));
        const name = createWorkflowEditorUniqueCatalogId(names, "Type");
        onTypeDefinitionsChange([...typeDefinitions, { name, type: { kind: "object" } }]);
      },
      updateTypeDefinition: (name, next) => {
        if (
          !onTypeDefinitionsChange ||
          !next.name.trim() ||
          typeDefinitions.some(
            (definition) => definition.name !== name && definition.name === next.name,
          )
        ) {
          return;
        }
        onTypeDefinitionsChange(
          typeDefinitions.map((definition) => (definition.name === name ? next : definition)),
        );
      },
      duplicateTypeDefinition: (name) => {
        if (!onTypeDefinitionsChange) {
          return;
        }
        const definition = typeDefinitions.find((candidate) => candidate.name === name);
        if (!definition) {
          return;
        }
        const nextName = createWorkflowEditorUniqueCatalogId(
          new Set(typeDefinitions.map((candidate) => candidate.name)),
          `${definition.name}Copy`,
        );
        onTypeDefinitionsChange([...typeDefinitions, { ...definition, name: nextName }]);
      },
      deleteTypeDefinition: (name) => {
        onTypeDefinitionsChange?.(typeDefinitions.filter((definition) => definition.name !== name));
      },
      createNodeTemplate: () => {
        if (!onNodeTemplatesChange) {
          return;
        }
        const ids = new Set(nodeTemplates.map((template) => template.id));
        const id = createWorkflowEditorUniqueCatalogId(ids, "template");
        onNodeTemplatesChange([...nodeTemplates, { id, label: "New node template" }]);
      },
      updateNodeTemplate: (id, next) => {
        if (
          !onNodeTemplatesChange ||
          // Published shared template revisions are immutable (#65).
          nodeTemplates.some((template) => template.id === id && template.shared) ||
          !next.id.trim() ||
          !next.label.trim() ||
          nodeTemplates.some((template) => template.id !== id && template.id === next.id)
        ) {
          return;
        }
        onNodeTemplatesChange(
          nodeTemplates.map((template) => (template.id === id ? next : template)),
        );
      },
      duplicateNodeTemplate: (id) => {
        if (!onNodeTemplatesChange) {
          return;
        }
        const template = nodeTemplates.find((candidate) => candidate.id === id);
        if (!template) {
          return;
        }
        const nextId = createWorkflowEditorUniqueCatalogId(
          new Set(nodeTemplates.map((candidate) => candidate.id)),
          `${template.id}-copy`,
        );
        onNodeTemplatesChange([
          ...nodeTemplates,
          { ...template, id: nextId, label: `${template.label} Copy` },
        ]);
      },
      deleteNodeTemplate: (id) => {
        onNodeTemplatesChange?.(nodeTemplates.filter((template) => template.id !== id));
      },
    },
  };
}

function createWorkflowEditorUniqueCatalogId(existing: ReadonlySet<string>, base: string) {
  const cleanBase =
    base
      .trim()
      .replace(/\s+/g, "-")
      .replace(/[^a-zA-Z0-9._-]+/g, "") || "item";
  if (!existing.has(cleanBase)) {
    return cleanBase;
  }

  for (let index = 2; index < 10000; index += 1) {
    const candidate = `${cleanBase}-${index}`;
    if (!existing.has(candidate)) {
      return candidate;
    }
  }

  return `${cleanBase}-${Date.now()}`;
}
