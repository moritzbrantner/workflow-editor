import {
  portableConfigurationFromProfile,
  profileFromPortableConfiguration,
  resolvePortableConfiguration,
  serializePortableConfiguration,
  type ActionRegistry,
  type Binding,
  type PortableConfigurationV1,
  type Profile,
} from "@moritzbrantner/input-bindings";
import type {
  BrowserSettingsSession,
  PresentationEntry,
  SettingDefinition,
  SettingValue,
} from "@moritzbrantner/settings-browser";

/**
 * Hosted-workbench dogfooding of the shared settings and input-bindings foundations (#191).
 *
 * The workbench shell owns the meaning of these few commands and one preference; the shared
 * packages own how a preference is stored and how a command is assigned to a key. Canvas
 * gestures, node shortcuts, panning, rewiring and selection stay with graph-editor and
 * workflow-editor: every default below is an unmodified function key no editor surface uses,
 * and the runtime only listens on `window`, after editor handlers had their turn.
 */
export const workbenchShellContext = "workflow-shell";

export const workbenchShellActions = {
  compileWorkflow: "workflow.shell.compileWorkflow",
  toggleReadOnly: "workflow.shell.toggleReadOnly",
} as const;

const shortcut = (action: string, key: string): Binding => ({
  id: `${action}.default`,
  action,
  sequence: [{ key: { kind: "logical", value: key } }],
  when: { op: "context", id: workbenchShellContext },
  priority: 0,
});

export const workbenchShellRegistry: ActionRegistry = {
  actions: [
    {
      id: workbenchShellActions.compileWorkflow,
      title: "Compile workflow",
      description: "Compile the open workflow and show its contract; nothing is executed.",
      categoryPath: ["Workflow workbench"],
      repeatPolicy: "never",
      allowedDevices: ["keyboard"],
      defaults: [shortcut(workbenchShellActions.compileWorkflow, "F8")],
    },
    {
      id: workbenchShellActions.toggleReadOnly,
      title: "Toggle read-only canvas",
      description: "Flip the shared read-only preference that locks canvas editing.",
      categoryPath: ["Workflow workbench"],
      repeatPolicy: "never",
      allowedDevices: ["keyboard"],
      defaults: [shortcut(workbenchShellActions.toggleReadOnly, "F9")],
    },
  ],
};

export const readOnlySettingId = "workflow.canvas.readOnly";
/**
 * The Studio theme's light or dark tokens; `system` (the default) follows `prefers-color-scheme`
 * (#250). graph-editor draws nodes, ports and canvas chrome from the same tokens (graph-editor#159).
 */
export const colorSchemeSettingId = "workflow.appearance.colorScheme";
export const colorSchemes = ["system", "light", "dark"] as const;
export type WorkbenchColorScheme = (typeof colorSchemes)[number];

export const workbenchSettings: readonly SettingDefinition[] = [
  {
    id: readOnlySettingId,
    kind: { type: "bool" },
    default: { type: "bool", value: false },
    scope: "user",
    apply_mode: "immediate",
  },
  {
    id: colorSchemeSettingId,
    kind: { type: "choice", options: [...colorSchemes] },
    default: { type: "choice", value: "system" },
    scope: "user",
    apply_mode: "immediate",
  },
];

export const workbenchSettingsPresentation: readonly PresentationEntry[] = [
  {
    id: readOnlySettingId,
    metadata: {
      label_key: "workflow.canvas.readOnly.label",
      description_key: "workflow.canvas.readOnly.description",
      category_key: "workflow.canvas",
      discoverability: "primary",
    },
  },
  {
    id: colorSchemeSettingId,
    metadata: {
      label_key: "workflow.appearance.colorScheme.label",
      description_key: "workflow.appearance.colorScheme.description",
      category_key: "workflow.appearance",
      discoverability: "primary",
    },
  },
];

const settingsMessages: Readonly<Record<string, string>> = {
  "workflow.canvas.readOnly.label": "Read-only canvas",
  "workflow.canvas.readOnly.description":
    "Lock node dragging, wiring and edits. Saved for you on this device.",
  "workflow.canvas": "Canvas",
  "workflow.appearance.colorScheme.label": "Appearance",
  "workflow.appearance.colorScheme.description":
    "Use the light or dark Studio theme, or follow the system. Saved for you on this device.",
  "workflow.appearance": "Appearance",
};

export const localizeWorkbenchSetting = (key: string): string => settingsMessages[key] ?? key;

export const SETTINGS_STORAGE_KEY = "moritzbrantner.workflow-editor.examples.shared-settings.v1";
export const BINDINGS_STORAGE_KEY = "moritzbrantner.workflow-editor.examples.input-bindings.v1";
/** Bump with a migration step whenever a shell action or default binding id changes. */
export const BINDINGS_REGISTRY_VERSION = 1;
const PROFILE_ID = "workflow-workbench-user";

const defaultBindings = workbenchShellRegistry.actions.flatMap((action) => action.defaults ?? []);

export const emptyBindingsProfile = (): Profile => ({ id: PROFILE_ID, patches: [] });

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem">;

function isPortableConfiguration(value: unknown): value is PortableConfigurationV1 {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const candidate = value as Partial<PortableConfigurationV1>;
  return (
    typeof candidate.schemaVersion === "number" &&
    typeof candidate.registryVersion === "number" &&
    typeof candidate.profileId === "string" &&
    Array.isArray(candidate.patches)
  );
}

export type LoadedBindingsProfile = { profile: Profile; recovered: boolean };

/**
 * Restores the user's bindings through the portable format. A missing entry yields defaults; a
 * corrupt, foreign or future-registry entry also yields defaults and reports `recovered` so the
 * shell can say so instead of silently losing a binding or disabling the workbench.
 */
export function loadBindingsProfile(storage: ReadStorage): LoadedBindingsProfile {
  let raw: string | null;
  try {
    raw = storage.getItem(BINDINGS_STORAGE_KEY);
  } catch {
    return { profile: emptyBindingsProfile(), recovered: true };
  }
  if (!raw) return { profile: emptyBindingsProfile(), recovered: false };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isPortableConfiguration(parsed)) {
      const report = resolvePortableConfiguration(parsed, {
        registry: workbenchShellRegistry,
        currentRegistryVersion: BINDINGS_REGISTRY_VERSION,
      });
      if (report.valid && report.configuration) {
        return {
          profile: profileFromPortableConfiguration(report.configuration),
          recovered: false,
        };
      }
    }
  } catch {
    // Fall through: a stored profile must never break the workbench.
  }
  return { profile: emptyBindingsProfile(), recovered: true };
}

export function saveBindingsProfile(storage: WriteStorage, profile: Profile): void {
  const { configuration } = portableConfigurationFromProfile(
    profile,
    defaultBindings,
    BINDINGS_REGISTRY_VERSION,
  );
  storage.setItem(BINDINGS_STORAGE_KEY, serializePortableConfiguration(configuration));
}

type SettingsScopeSession = Pick<BrowserSettingsSession, "importScopeReport">;

/**
 * Imports the persisted user scope. A malformed snapshot is rejected by the session itself
 * (it throws), in which case the shell keeps defaults and reports that it recovered.
 */
export function restoreUserSettings(
  session: SettingsScopeSession,
  storage: ReadStorage,
): { recovered: boolean } {
  try {
    const snapshot = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!snapshot) return { recovered: false };
    const report = session.importScopeReport("user", snapshot);
    return { recovered: report.diagnostics.length > 0 };
  } catch {
    return { recovered: true };
  }
}

export function readOnlyFrom(values: Readonly<Record<string, SettingValue>>): boolean {
  const value = values[readOnlySettingId];
  return value?.type === "bool" && value.value;
}

export function colorSchemeFrom(
  values: Readonly<Record<string, SettingValue>>,
): WorkbenchColorScheme {
  const value = values[colorSchemeSettingId];
  return value?.type === "choice" && (colorSchemes as readonly string[]).includes(value.value)
    ? (value.value as WorkbenchColorScheme)
    : "system";
}
