import "@moritzbrantner/input-bindings-react/styles.css";

import { useCallback, useEffect, useRef, useState } from "react";

import type { Profile } from "@moritzbrantner/input-bindings";
import { KeybindingEditor } from "@moritzbrantner/input-bindings-react";
import { InputRuntimeController } from "@moritzbrantner/input-bindings-runtime";
import { attachKeyboardRuntime } from "@moritzbrantner/input-bindings-web";
import {
  createSettingsSession,
  type BrowserSettingsSession,
  type SettingValue,
} from "@moritzbrantner/settings-browser";
import { SettingsBooleanField } from "@moritzbrantner/settings-browser/react";

import {
  emptyBindingsProfile,
  loadBindingsProfile,
  localizeWorkbenchSetting,
  readOnlyFrom,
  readOnlySettingId,
  restoreUserSettings,
  saveBindingsProfile,
  SETTINGS_STORAGE_KEY,
  workbenchSettings,
  workbenchSettingsPresentation,
  workbenchShellContext,
  workbenchShellRegistry,
} from "./shell-preferences";

const defaultValues = Object.fromEntries(
  workbenchSettings.map((setting) => [setting.id, setting.default]),
) as Record<string, SettingValue>;

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** One shared settings session for the hosted workbench, persisted in the user scope. */
export function useWorkbenchSharedSettings(onStatus: (message: string) => void) {
  const [session, setSession] = useState<BrowserSettingsSession | null>(null);
  const [values, setValues] = useState<Record<string, SettingValue>>(defaultValues);
  const statusRef = useRef(onStatus);
  statusRef.current = onStatus;

  useEffect(() => {
    let cancelled = false;
    let created: BrowserSettingsSession | null = null;
    void createSettingsSession(workbenchSettings, workbenchSettingsPresentation).then(
      (next) => {
        created = next;
        if (cancelled) {
          next.dispose();
          return;
        }
        const store = storage();
        if (store && restoreUserSettings(next, store).recovered) {
          statusRef.current("Stored preferences could not be restored; using defaults.");
        }
        setSession(next);
        setValues(next.effectiveValues());
      },
      (error: unknown) => statusRef.current(`Preferences unavailable: ${String(error)}`),
    );
    return () => {
      cancelled = true;
      created?.dispose();
    };
  }, []);

  const persist = useCallback((next: BrowserSettingsSession) => {
    setValues(next.effectiveValues());
    try {
      storage()?.setItem(SETTINGS_STORAGE_KEY, next.exportScope("user"));
    } catch {
      statusRef.current("Preference applies to this session but could not be saved.");
    }
  }, []);

  const set = useCallback(
    (id: string, value: SettingValue) => {
      if (!session) return;
      session.set(id, value);
      persist(session);
    },
    [persist, session],
  );

  const resetAll = useCallback(() => {
    if (!session) return;
    session.resetAll();
    persist(session);
  }, [persist, session]);

  return { session, values, readOnly: readOnlyFrom(values), set, resetAll };
}

/**
 * The shared keyboard runtime for shell commands. It is detached while `suspended` (the bindings
 * editor is open and may be recording keys), so recording never triggers a command.
 */
export function useWorkbenchShellBindings({
  suspended,
  handlers,
  onStatus,
}: {
  suspended: boolean;
  handlers: Readonly<Record<string, () => void>>;
  onStatus: (message: string) => void;
}) {
  const [initial] = useState(() => {
    const store = storage();
    return store
      ? loadBindingsProfile(store)
      : { profile: emptyBindingsProfile(), recovered: true };
  });
  const [profile, setProfile] = useState<Profile>(initial.profile);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (initial.recovered) onStatus("Stored shortcuts could not be restored; using defaults.");
  }, [initial, onStatus]);

  useEffect(() => {
    if (suspended) return;
    const runtime = new InputRuntimeController({
      registry: workbenchShellRegistry,
      profile,
      getActiveContexts: () => new Set([workbenchShellContext]),
      onDispatch: (event) => {
        if (event.phase === "press") handlersRef.current[event.action]?.();
      },
    });
    return attachKeyboardRuntime(runtime, {
      mode: "logical",
      ignoreTextEntry: true,
      stopPropagation: true,
    });
  }, [profile, suspended]);

  const changeProfile = useCallback(
    (next: Profile) => {
      setProfile(next);
      try {
        const store = storage();
        if (!store) throw new Error("no storage");
        saveBindingsProfile(store, next);
      } catch {
        onStatus("Shortcuts apply to this session but could not be saved.");
      }
    },
    [onStatus],
  );

  return { profile, changeProfile };
}

const linkClassName = "font-[600] text-[#1d4ed8] underline-offset-2 hover:underline";

export function ShellPreferencesPanel({
  session,
  values,
  onSettingChange,
  onResetSettings,
  profile,
  onProfileChange,
  onClose,
}: {
  session: BrowserSettingsSession | null;
  values: Readonly<Record<string, SettingValue>>;
  onSettingChange: (id: string, value: SettingValue) => void;
  onResetSettings: () => void;
  profile: Profile;
  onProfileChange: (profile: Profile) => void;
  onClose: () => void;
}) {
  const readOnlyDefinition = workbenchSettings.find((setting) => setting.id === readOnlySettingId)!;
  const readOnlyPresentation =
    session?.presentation().find((entry) => entry.id === readOnlySettingId) ??
    workbenchSettingsPresentation[0]!;
  const readOnlyValue = values[readOnlySettingId] ?? readOnlyDefinition.default;

  return (
    <section
      aria-label="Workbench preferences"
      data-workbench-preferences=""
      // Above the mobile workbench sheets and dock (z-index 20060), like a modal sheet.
      className="fixed top-14 right-3 z-[20100] grid max-h-[calc(100dvh-4.5rem)] w-[min(54rem,calc(100vw-1.5rem))] grid-cols-[minmax(0,1fr)] content-start gap-3 overflow-auto rounded-[0.5rem] border border-[#aeb9c6] bg-white p-3 text-[0.82rem] text-[#17202a] shadow-lg"
    >
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-[0.95rem] font-[700]">Preferences</h2>
        <button
          type="button"
          className="cursor-pointer rounded border border-[#aeb9c6] px-2 py-0.5"
          aria-label="Close preferences"
          onClick={onClose}
        >
          Close
        </button>
      </div>
      <section aria-label="Canvas settings" className="grid gap-2">
        {readOnlyValue.type === "bool" ? (
          <SettingsBooleanField
            definition={
              readOnlyDefinition as typeof readOnlyDefinition & { kind: { type: "bool" } }
            }
            presentation={readOnlyPresentation}
            value={readOnlyValue}
            localize={localizeWorkbenchSetting}
            disabled={!session}
            onValueChange={(checked) =>
              onSettingChange(readOnlySettingId, { type: "bool", value: checked })
            }
          />
        ) : null}
        <button
          type="button"
          className="justify-self-start cursor-pointer rounded border border-[#aeb9c6] px-2 py-0.5 disabled:cursor-default disabled:opacity-60"
          disabled={!session}
          onClick={onResetSettings}
        >
          Reset preferences
        </button>
      </section>
      <section
        aria-label="Workbench shortcuts"
        className="grid grid-cols-[minmax(0,1fr)] gap-2 [&_.ib-editor]:overflow-x-auto"
      >
        <h3 className="text-[0.88rem] font-[700]">Workbench shortcuts</h3>
        <p className="text-[#52606d]">
          Shortcuts pause while this panel is open. Canvas gestures and node shortcuts stay with the
          editor.
        </p>
        <KeybindingEditor
          registry={workbenchShellRegistry}
          profile={profile}
          onProfileChange={onProfileChange}
          presentation="list"
        />
      </section>
      <p className="text-[#52606d]">
        Compare the same shared preferences in the{" "}
        <a className={linkClassName} href="https://moritzbrantner.github.io/graph-editor/">
          Graph Editor
        </a>{" "}
        and{" "}
        <a className={linkClassName} href="https://moritzbrantner.github.io/timeline-editor/">
          Timeline Editor
        </a>{" "}
        examples.
      </p>
    </section>
  );
}
