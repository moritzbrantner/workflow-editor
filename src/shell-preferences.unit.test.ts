// Hosted-workbench dogfooding of shared settings and input bindings (#191): the shell's action
// registry and its portable profile persistence. Browser behavior lives in
// src/shell-preferences-pages.e2e.spec.ts.
import {
  compileActionRegistry,
  validateCompiledRegistry,
  type Profile,
} from "@moritzbrantner/input-bindings";
import { describe, expect, it } from "vitest";

import {
  BINDINGS_REGISTRY_VERSION,
  BINDINGS_STORAGE_KEY,
  colorSchemeFrom,
  colorSchemeSettingId,
  emptyBindingsProfile,
  loadBindingsProfile,
  readOnlyFrom,
  readOnlySettingId,
  restoreUserSettings,
  saveBindingsProfile,
  SETTINGS_STORAGE_KEY,
  workbenchSettings,
  workbenchShellActions,
  workbenchShellContext,
  workbenchShellRegistry,
} from "../examples/workbench/src/shell-preferences";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

const remapCompileTo = (key: string): Profile => {
  const binding = workbenchShellRegistry.actions[0]!.defaults![0]!;
  return {
    id: emptyBindingsProfile().id,
    patches: [
      {
        op: "replace",
        bindingId: binding.id,
        binding: { ...binding, sequence: [{ key: { kind: "logical", value: key } }] },
      },
    ],
  };
};

describe("workbench shell bindings", () => {
  it("declares a few conflict-free shell actions on unmodified function keys", () => {
    const report = validateCompiledRegistry(compileActionRegistry(workbenchShellRegistry));
    expect(report.valid).toBe(true);
    expect(report.conflicts).toEqual([]);
    expect(report.effectiveBindings.map((binding) => binding.action)).toEqual([
      workbenchShellActions.compileWorkflow,
      workbenchShellActions.toggleReadOnly,
    ]);
    for (const binding of report.effectiveBindings) {
      // Only the shell context: canvas gestures and node shortcuts are never shell bindings.
      expect(binding.when).toEqual({ op: "context", id: workbenchShellContext });
      expect(binding.sequence).toHaveLength(1);
      const [stroke] = binding.sequence;
      expect(stroke).toMatchObject({
        key: { kind: "logical", value: expect.stringMatching(/^F\d+$/) },
      });
      expect(stroke).not.toHaveProperty("modifiers");
    }
  });

  it("round-trips a remapped shortcut through the portable format with a registry version", () => {
    const storage = memoryStorage();
    const profile = remapCompileTo("F4");
    saveBindingsProfile(storage, profile);

    const stored = JSON.parse(storage.values.get(BINDINGS_STORAGE_KEY)!);
    expect(stored).toMatchObject({
      schemaVersion: 1,
      registryVersion: BINDINGS_REGISTRY_VERSION,
      profileId: profile.id,
    });
    expect(loadBindingsProfile(storage)).toEqual({ profile, recovered: false });
  });

  it("starts from defaults without a stored profile", () => {
    expect(loadBindingsProfile(memoryStorage())).toEqual({
      profile: emptyBindingsProfile(),
      recovered: false,
    });
  });

  it.each([
    ["corrupt JSON", "{not json"],
    ["a non-object", "42"],
    ["a foreign shape", JSON.stringify({ patches: "nope" })],
    [
      "a future registry version",
      JSON.stringify({ schemaVersion: 1, registryVersion: 99, profileId: "x", patches: [] }),
    ],
    [
      "an unknown action",
      JSON.stringify({
        schemaVersion: 1,
        registryVersion: BINDINGS_REGISTRY_VERSION,
        profileId: "x",
        patches: [{ op: "remove", actionId: "workflow.shell.unknown", bindingId: "missing" }],
      }),
    ],
  ])("recovers to defaults from %s", (_label, raw) => {
    expect(loadBindingsProfile(memoryStorage({ [BINDINGS_STORAGE_KEY]: raw }))).toEqual({
      profile: emptyBindingsProfile(),
      recovered: true,
    });
  });

  it("recovers when storage itself is unavailable", () => {
    const throwing = {
      getItem: () => {
        throw new Error("SecurityError");
      },
    };
    expect(loadBindingsProfile(throwing).recovered).toBe(true);
  });
});

describe("workbench shared settings", () => {
  it("owns a user-scoped canvas preference and a Studio color scheme preference", () => {
    expect(workbenchSettings).toEqual([
      {
        id: readOnlySettingId,
        kind: { type: "bool" },
        default: { type: "bool", value: false },
        scope: "user",
        apply_mode: "immediate",
      },
      {
        id: colorSchemeSettingId,
        kind: { type: "choice", options: ["system", "light", "dark"] },
        default: { type: "choice", value: "system" },
        scope: "user",
        apply_mode: "immediate",
      },
    ]);
    expect(readOnlyFrom({})).toBe(false);
    expect(readOnlyFrom({ [readOnlySettingId]: { type: "bool", value: true } })).toBe(true);
    expect(colorSchemeFrom({})).toBe("system");
    expect(colorSchemeFrom({ [colorSchemeSettingId]: { type: "choice", value: "dark" } })).toBe(
      "dark",
    );
    // An unknown stored choice falls back to the default, which follows the system.
    expect(colorSchemeFrom({ [colorSchemeSettingId]: { type: "choice", value: "neon" } })).toBe(
      "system",
    );
  });

  it("imports the stored user scope and reports a rejected snapshot as recovered", () => {
    const imported: string[] = [];
    const session = {
      importScopeReport: (scope: string, snapshot: string) => {
        imported.push(`${scope}:${snapshot}`);
        if (snapshot === "bad") throw new Error("malformed snapshot");
        return {
          scope: "user" as const,
          loaded: [],
          preserved_unknown: [],
          migrations: [],
          diagnostics: [],
        };
      },
    };

    expect(restoreUserSettings(session, memoryStorage())).toEqual({ recovered: false });
    expect(imported).toEqual([]);
    expect(restoreUserSettings(session, memoryStorage({ [SETTINGS_STORAGE_KEY]: "good" }))).toEqual(
      { recovered: false },
    );
    expect(restoreUserSettings(session, memoryStorage({ [SETTINGS_STORAGE_KEY]: "bad" }))).toEqual({
      recovered: true,
    });
    expect(imported).toEqual(["user:good", "user:bad"]);
  });
});
