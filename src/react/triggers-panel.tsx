import { useEffect, useRef, useState } from "react";

import { Button, Input } from "@moritzbrantner/ui";

import {
  createWorkflowEditorTriggerDeployment,
  getWorkflowEditorInputDeclarations,
  validateWorkflowEditorTriggers,
  type WorkflowEditorDocument,
  type WorkflowEditorInputProfile,
  type WorkflowEditorTrigger,
  type WorkflowEditorTriggerActivationRequest,
  type WorkflowEditorTriggerInspectionRequest,
  type WorkflowEditorTriggerStatus,
  type WorkflowEditorTypeDefinition,
} from "../core";

/**
 * Connected host that registers, activates and inspects a document's triggers, for example a
 * Workflow Engine composition root. The editor schedules nothing and receives no events itself.
 */
export type WorkflowWorkbenchTriggerActivation = {
  /** Registers and activates the saved triggers; may return their resulting status. */
  activate: (
    request: WorkflowEditorTriggerActivationRequest,
  ) =>
    | void
    | readonly WorkflowEditorTriggerStatus[]
    | Promise<void | readonly WorkflowEditorTriggerStatus[]>;
  /** Reports what the host has registered for this document. */
  inspect?: (
    request: WorkflowEditorTriggerInspectionRequest,
  ) => readonly WorkflowEditorTriggerStatus[] | Promise<readonly WorkflowEditorTriggerStatus[]>;
  /** Shown next to the activate action, for example the connected engine's name. */
  label?: string;
};

/** Trigger kinds offered in the type menu; events are keyed by their source. */
const kindLabels: Record<string, string> = {
  manual: "Manual",
  cron: "Schedule (cron)",
  webhook: "Webhook",
  "event:file": "File arrival",
  "event:repository": "Repository event",
};

const eventDefaults: Record<string, { event: string; filter: string; filterLabel: string }> = {
  file: { event: "created", filter: "incoming/*", filterLabel: "path pattern" },
  repository: { event: "push", filter: "refs/heads/main", filterLabel: "ref" },
};

const stateLabels: Record<WorkflowEditorTriggerStatus["state"], string> = {
  active: "Active",
  inactive: "Inactive",
  unsupported: "Not supported by the host",
  failed: "Failed",
};

function kindOf(trigger: WorkflowEditorTrigger) {
  return trigger.type === "event" ? `event:${trigger.source}` : trigger.type;
}

function nextTriggerId(triggers: readonly WorkflowEditorTrigger[], prefix: string) {
  let index = 1;
  while (triggers.some((trigger) => trigger.id === `${prefix}-${index}`)) index += 1;
  return `${prefix}-${index}`;
}

function changeKind(trigger: WorkflowEditorTrigger, kind: string): WorkflowEditorTrigger {
  const base = {
    id: trigger.id,
    ...(trigger.enabled === undefined ? {} : { enabled: trigger.enabled }),
    ...(trigger.inputProfileId ? { inputProfileId: trigger.inputProfileId } : {}),
  };
  if (kind === "manual") return { ...base, type: "manual" };
  if (kind === "cron") return { ...base, type: "cron", cron: "0 * * * *" };
  if (kind === "webhook")
    return { ...base, type: "webhook", path: "/hooks/workflow", method: "POST" };
  const source = kind.slice("event:".length);
  const defaults = eventDefaults[source];
  return {
    ...base,
    type: "event",
    source,
    event: defaults?.event ?? "received",
    ...(defaults ? { filter: defaults.filter } : {}),
  };
}

function describeStatus(status: WorkflowEditorTriggerStatus) {
  return [
    stateLabels[status.state],
    status.runCount === undefined
      ? undefined
      : `${status.runCount} run${status.runCount === 1 ? "" : "s"}`,
    status.lastRunId
      ? `last ${status.lastRunId}${status.lastOccurrenceAt ? ` at ${status.lastOccurrenceAt}` : ""}`
      : undefined,
    status.message,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Document-level trigger settings, shown in the inspector when nothing is selected (Decision
 * Atlas 5.23). Edits are one document change; activation and status need a connected host.
 */
export function WorkflowTriggersPanel({
  document,
  typeDefinitions,
  inputProfiles,
  readOnly,
  activation,
  onApply,
}: {
  document: WorkflowEditorDocument<unknown, unknown>;
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
  /** The library entry's profiles; triggers can bind one to the runs they start. */
  inputProfiles?: readonly WorkflowEditorInputProfile[];
  readOnly: boolean;
  activation?: WorkflowWorkbenchTriggerActivation;
  onApply: (triggers: WorkflowEditorTrigger[]) => void;
}) {
  const savedTriggers = document.triggers;
  const [draft, setDraft] = useState<WorkflowEditorTrigger[]>(() => [...(savedTriggers ?? [])]);
  const [status, setStatus] = useState<string | null>(null);
  const [hostStatus, setHostStatus] = useState<readonly WorkflowEditorTriggerStatus[]>([]);
  const mounted = useRef(true);
  const context = {
    document,
    ...(inputProfiles ? { inputProfiles } : {}),
    ...(typeDefinitions ? { typeDefinitions } : {}),
  };
  const diagnostics = validateWorkflowEditorTriggers(draft, context);
  const dirty = JSON.stringify(draft) !== JSON.stringify(savedTriggers ?? []);
  const declaresInputs = getWorkflowEditorInputDeclarations(document).length > 0;
  // Without triggers, activation only registers the compiled version for Run and Test (#107).
  const registersOnly = (savedTriggers ?? []).length === 0;
  const update = (index: number, trigger: WorkflowEditorTrigger) =>
    setDraft((current) => current.map((item, i) => (i === index ? trigger : item)));
  const messageFor = (id: string) =>
    diagnostics
      .filter((diagnostic) => diagnostic.triggerId === id)
      .map((d) => d.message)
      .join(" ");

  const inspect = async () => {
    if (!activation?.inspect) return;
    try {
      const next = await activation.inspect({ document });
      if (mounted.current) setHostStatus(next);
    } catch (error) {
      if (mounted.current) {
        setStatus(
          `Trigger status unavailable: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  };

  useEffect(() => {
    mounted.current = true;
    void inspect();
    return () => {
      mounted.current = false;
    };
    // Inspect once per mount; the panel remounts when the saved triggers change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(activation?.inspect)]);

  const activate = async () => {
    if (!activation) return;
    setStatus("Activating…");
    try {
      const deployment = createWorkflowEditorTriggerDeployment(document, {
        ...(inputProfiles ? { inputProfiles } : {}),
        ...(typeDefinitions ? { typeDefinitions } : {}),
      });
      const result = await activation.activate({ document, deployment });
      if (!mounted.current) return;
      setStatus(
        registersOnly
          ? "Workflow registered; it has no triggers, so nothing starts it on its own."
          : "Triggers activated.",
      );
      if (result) setHostStatus(result);
      else await inspect();
    } catch (error) {
      if (mounted.current) {
        setStatus(`Activation failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  };

  return (
    <section aria-label="Triggers" className="grid gap-3 p-4 text-sm">
      <div>
        <h3 className="text-sm font-semibold">Triggers</h3>
        <p className="text-xs text-muted-foreground">How this workflow may start.</p>
      </div>
      {draft.length === 0 ? (
        <p className="text-xs text-muted-foreground">No triggers yet.</p>
      ) : (
        <ul className="grid gap-2">
          {draft.map((trigger, index) => {
            const label = `Trigger ${index + 1}`;
            const kind = kindOf(trigger);
            const host = hostStatus.find((entry) => entry.triggerId === trigger.id);
            const message = messageFor(trigger.id);
            return (
              <li key={trigger.id} className="grid gap-1.5 rounded-md border p-2">
                <div className="flex items-center gap-2">
                  <select
                    aria-label={`${label} type`}
                    className="h-8 flex-1 rounded-md border border-input bg-background px-2 text-xs"
                    value={kind}
                    disabled={readOnly}
                    onChange={(event) => update(index, changeKind(trigger, event.target.value))}
                  >
                    {Object.entries(kindLabels).map(([value, text]) => (
                      <option key={value} value={value}>
                        {text}
                      </option>
                    ))}
                    {kindLabels[kind] ? null : (
                      <option value={kind}>
                        Event ({trigger.type === "event" ? trigger.source : kind})
                      </option>
                    )}
                  </select>
                  <label className="flex items-center gap-1 text-xs">
                    <input
                      type="checkbox"
                      checked={trigger.enabled ?? true}
                      disabled={readOnly}
                      onChange={(event) =>
                        update(index, { ...trigger, enabled: event.target.checked })
                      }
                    />
                    Enabled
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={readOnly}
                    aria-label={`Remove trigger ${index + 1}`}
                    onClick={() => setDraft((current) => current.filter((_, i) => i !== index))}
                  >
                    ×
                  </Button>
                </div>
                {trigger.type === "cron" ? (
                  <Input
                    aria-label={`${label} schedule`}
                    placeholder="0 * * * *"
                    value={trigger.cron}
                    disabled={readOnly}
                    onChange={(event) =>
                      update(index, { ...trigger, cron: event.currentTarget.value })
                    }
                  />
                ) : null}
                {trigger.type === "webhook" ? (
                  <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-1">
                    <select
                      aria-label={`${label} method`}
                      className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                      value={trigger.method ?? "POST"}
                      disabled={readOnly}
                      onChange={(event) =>
                        update(index, { ...trigger, method: event.target.value })
                      }
                    >
                      {["POST", "GET", "PUT", "PATCH", "DELETE"].map((method) => (
                        <option key={method}>{method}</option>
                      ))}
                    </select>
                    <Input
                      aria-label={`${label} path`}
                      value={trigger.path}
                      disabled={readOnly}
                      onChange={(event) =>
                        update(index, { ...trigger, path: event.currentTarget.value })
                      }
                    />
                  </div>
                ) : null}
                {trigger.type === "event" ? (
                  <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-1">
                    <Input
                      aria-label={`${label} event`}
                      value={trigger.event}
                      disabled={readOnly}
                      onChange={(event) =>
                        update(index, { ...trigger, event: event.currentTarget.value })
                      }
                    />
                    <Input
                      aria-label={`${label} filter`}
                      placeholder={`Optional ${eventDefaults[trigger.source]?.filterLabel ?? "filter"}`}
                      value={trigger.filter ?? ""}
                      disabled={readOnly}
                      onChange={(event) => {
                        const { filter: _filter, ...rest } = trigger;
                        const filter = event.currentTarget.value;
                        update(index, filter ? { ...rest, filter } : rest);
                      }}
                    />
                  </div>
                ) : null}
                {inputProfiles && (declaresInputs || trigger.inputProfileId) ? (
                  <select
                    aria-label={`${label} input profile`}
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                    value={trigger.inputProfileId ?? ""}
                    disabled={readOnly}
                    onChange={(event) => {
                      const { inputProfileId: _profile, ...rest } = trigger;
                      const inputProfileId = event.target.value;
                      update(index, inputProfileId ? { ...rest, inputProfileId } : rest);
                    }}
                  >
                    <option value="">Declared defaults</option>
                    {inputProfiles.map((profile) => (
                      <option key={profile.id} value={profile.id}>
                        Inputs: {profile.name}
                      </option>
                    ))}
                    {trigger.inputProfileId &&
                    !inputProfiles.some((profile) => profile.id === trigger.inputProfileId) ? (
                      <option value={trigger.inputProfileId}>Missing profile</option>
                    ) : null}
                  </select>
                ) : null}
                {message ? (
                  <p role="alert" className="text-xs text-destructive">
                    {message}
                  </p>
                ) : null}
                {host ? (
                  <p
                    className="text-xs text-muted-foreground"
                    data-trigger-state={host.state}
                    aria-label={`${label} host status`}
                  >
                    {describeStatus(host)}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={readOnly}
          onClick={() =>
            setDraft((current) => [
              ...current,
              { id: nextTriggerId(current, "manual"), type: "manual" },
            ])
          }
        >
          Add trigger
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={readOnly || !dirty || diagnostics.length > 0}
          onClick={() => onApply(draft)}
        >
          Apply triggers
        </Button>
      </div>
      <div className="grid gap-1 border-t pt-2 text-xs">
        {activation ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly || dirty || diagnostics.length > 0}
                onClick={() => void activate()}
              >
                {registersOnly ? "Register workflow" : "Activate triggers"}
              </Button>
              {activation.inspect ? (
                <Button type="button" size="sm" variant="ghost" onClick={() => void inspect()}>
                  Refresh status
                </Button>
              ) : null}
              {activation.label ? (
                <span className="text-muted-foreground">{activation.label}</span>
              ) : null}
            </div>
            <p className="text-muted-foreground">
              Run and Test start one run and never activate these triggers.
            </p>
          </>
        ) : (
          <p className="text-muted-foreground">
            Activation unavailable: no workflow host is connected. Triggers are saved with the
            document.
          </p>
        )}
        {status ? <p role="status">{status}</p> : null}
      </div>
    </section>
  );
}
