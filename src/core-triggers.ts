import type { WorkflowEditorDocument, WorkflowEditorTypeDefinition } from "./core-types";
import {
  resolveWorkflowEditorInputValues,
  validateWorkflowEditorInputValues,
  type WorkflowEditorInputProfile,
} from "./core-workflow-inputs";

/**
 * Workflow triggers (Decision Atlas 5.11, #91). A Workflow Document declares how it may start:
 * manually, on a cron schedule, from a webhook, or from another external event such as a file
 * arrival or a repository event. The editor only authors and validates them; Workflow Engine (or
 * another host) registers, activates and dispatches them. The manual / cron / webhook shapes
 * follow workflow-engine's trigger types.
 *
 * A trigger may name an input profile (Decision Atlas 5.12) of the library entry. The profile's
 * values are resolved when the trigger is deployed, so a later profile edit never changes an
 * already registered trigger or an earlier run's inputs.
 */
type WorkflowEditorTriggerBase = {
  id: string;
  enabled?: boolean;
  /** Input profile whose values the host binds to each run this trigger starts. */
  inputProfileId?: string;
};

export type WorkflowEditorTrigger =
  | (WorkflowEditorTriggerBase & { type: "manual" })
  | (WorkflowEditorTriggerBase & { type: "cron"; cron: string })
  | (WorkflowEditorTriggerBase & { type: "webhook"; path: string; method?: string })
  | (WorkflowEditorTriggerBase & {
      type: "event";
      /** Event source the host delivers, for example `file` or `repository`. */
      source: string;
      /** Event name within the source, for example `created` or `push`. */
      event: string;
      /** Source-specific match, for example a path pattern or a branch ref. */
      filter?: string;
    });

export type WorkflowEditorTriggerType = WorkflowEditorTrigger["type"];

export type WorkflowEditorTriggerDiagnostic = {
  code:
    | "invalid-trigger"
    | "duplicate-trigger-id"
    | "invalid-cron"
    | "invalid-webhook"
    | "invalid-event"
    | "unknown-input-profile"
    | "invalid-trigger-input";
  triggerId?: string;
  message: string;
  path: string;
};

/** What the triggers are checked against: the document's inputs and the entry's profiles. */
export type WorkflowEditorTriggerValidationContext = {
  document?: WorkflowEditorDocument<unknown, unknown>;
  /** The library entry's profiles; without them, profile references are not checked. */
  inputProfiles?: readonly WorkflowEditorInputProfile[];
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
};

/** Engine-shaped trigger registration input (`WorkflowTriggerInput` in workflow-engine). */
export type WorkflowEditorEngineTriggerInput =
  | { id: string; workflowId: string; workflowVersion?: number; enabled: boolean; type: "manual" }
  | {
      id: string;
      workflowId: string;
      workflowVersion?: number;
      enabled: boolean;
      type: "cron";
      cron: string;
    }
  | {
      id: string;
      workflowId: string;
      workflowVersion?: number;
      enabled: boolean;
      type: "webhook";
      path: string;
      method: string;
    }
  | {
      id: string;
      workflowId: string;
      workflowVersion?: number;
      enabled: boolean;
      type: "event";
      source: string;
      event: string;
      /** Glob the engine matches against a delivered event's subject (a path or a ref). */
      filter?: string;
    };

/** One trigger with the input values a host binds to the runs it starts. */
export type WorkflowEditorTriggerBinding = {
  trigger: WorkflowEditorTrigger;
  /** The profile's values with declared defaults filled in, resolved at deployment. */
  input: Record<string, unknown>;
  inputProfile?: { id: string; name: string };
};

/**
 * The host-owned deployment descriptor of a document's triggers. The host registers the compiled
 * workflow, then the triggers; the editor runs no scheduler and listens for no events.
 */
export type WorkflowEditorTriggerDeployment = {
  format: "workflow-editor.trigger-deployment";
  version: 1;
  triggers: WorkflowEditorTriggerBinding[];
};

/** What the editor hands a connected host to register and activate a document's triggers. */
export type WorkflowEditorTriggerActivationRequest = {
  document: WorkflowEditorDocument<unknown, unknown>;
  deployment: WorkflowEditorTriggerDeployment;
  /**
   * Library entry id of the document, when the editor knows it. A host can derive a stable
   * workflow id from it, so activating the same document again registers a new version of it.
   */
  documentId?: string;
};

/** What the editor hands a connected host to inspect a document's registered triggers. */
export type WorkflowEditorTriggerInspectionRequest = {
  document: WorkflowEditorDocument<unknown, unknown>;
  /** Library entry id of the document, when the editor knows it. */
  documentId?: string;
};

/** A host's view of one registered trigger, shown in the Triggers panel. */
export type WorkflowEditorTriggerStatus = {
  triggerId: string;
  /** `unsupported`: the host cannot register this trigger type or event source. */
  state: "active" | "inactive" | "unsupported" | "failed";
  message?: string;
  /** Last occurrence the host dispatched, as an ISO timestamp. */
  lastOccurrenceAt?: string;
  lastRunId?: string;
  /** Runs this trigger has started. */
  runCount?: number;
};

const webhookMethods = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const cronField = /^(\*|\d+(-\d+)?)(\/\d+)?(,(\*|\d+(-\d+)?)(\/\d+)?)*$/u;
const eventName = /^[A-Za-z][A-Za-z0-9._:-]*$/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether `value` is a five-field cron expression (minute hour day month weekday). */
export function isWorkflowEditorCronExpression(value: string) {
  const fields = value.trim().split(/\s+/u);
  return fields.length === 5 && fields.every((field) => cronField.test(field));
}

/** Keeps structurally valid triggers (unknown types and malformed entries are dropped). */
export function normalizeWorkflowEditorTriggers(
  value: unknown,
): WorkflowEditorTrigger[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const triggers = value.flatMap((trigger): WorkflowEditorTrigger[] => {
    if (!isRecord(trigger) || typeof trigger.id !== "string" || !trigger.id) return [];
    const base = {
      id: trigger.id,
      ...(typeof trigger.enabled === "boolean" ? { enabled: trigger.enabled } : {}),
      ...(typeof trigger.inputProfileId === "string" && trigger.inputProfileId
        ? { inputProfileId: trigger.inputProfileId }
        : {}),
    };
    switch (trigger.type) {
      case "manual":
        return [{ type: "manual", ...base }];
      case "cron":
        return typeof trigger.cron === "string"
          ? [{ type: "cron", ...base, cron: trigger.cron }]
          : [];
      case "webhook":
        return typeof trigger.path === "string"
          ? [
              {
                type: "webhook",
                ...base,
                path: trigger.path,
                ...(typeof trigger.method === "string" ? { method: trigger.method } : {}),
              },
            ]
          : [];
      case "event":
        return typeof trigger.source === "string" && typeof trigger.event === "string"
          ? [
              {
                type: "event",
                ...base,
                source: trigger.source,
                event: trigger.event,
                ...(typeof trigger.filter === "string" && trigger.filter
                  ? { filter: trigger.filter }
                  : {}),
              },
            ]
          : [];
      default:
        return [];
    }
  });
  return triggers;
}

function validateTriggerInput(
  trigger: WorkflowEditorTrigger,
  path: string,
  context: WorkflowEditorTriggerValidationContext,
): WorkflowEditorTriggerDiagnostic[] {
  const profile = trigger.inputProfileId
    ? context.inputProfiles?.find((candidate) => candidate.id === trigger.inputProfileId)
    : undefined;
  if (trigger.inputProfileId && context.inputProfiles && !profile) {
    return [
      {
        code: "unknown-input-profile",
        triggerId: trigger.id,
        message: `Input profile "${trigger.inputProfileId}" is not saved with this workflow.`,
        path: `${path}.inputProfileId`,
      },
    ];
  }
  // Without the entry's profiles a referenced profile cannot be checked.
  if (!context.document || (trigger.inputProfileId && !profile)) return [];
  return (
    validateWorkflowEditorInputValues(
      context.document,
      profile?.values ?? {},
      context.typeDefinitions ? { typeDefinitions: context.typeDefinitions } : {},
    )
      // Manual runs ask for missing values and events carry their own data; only a schedule has
      // nobody to supply a required input.
      .filter((diagnostic) => diagnostic.code !== "missing-input" || trigger.type === "cron")
      .map((diagnostic) => ({
        code: "invalid-trigger-input" as const,
        triggerId: trigger.id,
        message:
          diagnostic.code === "missing-input"
            ? `${diagnostic.message} A schedule has no caller to supply it; choose an input profile that sets it.`
            : diagnostic.message,
        path: `${path}.inputProfileId`,
      }))
  );
}

export function validateWorkflowEditorTriggers(
  triggers: readonly WorkflowEditorTrigger[] | undefined,
  context: WorkflowEditorTriggerValidationContext = {},
): WorkflowEditorTriggerDiagnostic[] {
  const diagnostics: WorkflowEditorTriggerDiagnostic[] = [];
  const seen = new Set<string>();
  (triggers ?? []).forEach((trigger, index) => {
    const path = `triggers[${index}]`;
    if (seen.has(trigger.id)) {
      diagnostics.push({
        code: "duplicate-trigger-id",
        triggerId: trigger.id,
        message: `Trigger id "${trigger.id}" is used more than once.`,
        path: `${path}.id`,
      });
    }
    seen.add(trigger.id);
    if (trigger.type === "cron" && !isWorkflowEditorCronExpression(trigger.cron)) {
      diagnostics.push({
        code: "invalid-cron",
        triggerId: trigger.id,
        message: `Schedule "${trigger.cron}" is not a five-field cron expression (minute hour day month weekday).`,
        path: `${path}.cron`,
      });
    }
    if (trigger.type === "webhook") {
      if (!/^\/[A-Za-z0-9/_.-]*$/u.test(trigger.path)) {
        diagnostics.push({
          code: "invalid-webhook",
          triggerId: trigger.id,
          message: `Webhook path "${trigger.path}" must start with "/" and use letters, digits, "/", "_", "." or "-".`,
          path: `${path}.path`,
        });
      }
      if (trigger.method !== undefined && !webhookMethods.includes(trigger.method)) {
        diagnostics.push({
          code: "invalid-webhook",
          triggerId: trigger.id,
          message: `Webhook method must be one of ${webhookMethods.join(", ")}.`,
          path: `${path}.method`,
        });
      }
    }
    if (trigger.type === "event") {
      if (!eventName.test(trigger.source)) {
        diagnostics.push({
          code: "invalid-event",
          triggerId: trigger.id,
          message: `Event source "${trigger.source}" must start with a letter and use letters, digits, ".", "_", ":" or "-".`,
          path: `${path}.source`,
        });
      }
      if (!eventName.test(trigger.event)) {
        diagnostics.push({
          code: "invalid-event",
          triggerId: trigger.id,
          message: `Event name "${trigger.event}" must start with a letter and use letters, digits, ".", "_", ":" or "-".`,
          path: `${path}.event`,
        });
      }
    }
    diagnostics.push(...validateTriggerInput(trigger, path, context));
  });
  return diagnostics;
}

function assertValidTriggers(
  triggers: readonly WorkflowEditorTrigger[] | undefined,
  context?: WorkflowEditorTriggerValidationContext,
) {
  const diagnostics = validateWorkflowEditorTriggers(triggers, context);
  if (diagnostics.length > 0) {
    throw new Error(diagnostics.map((diagnostic) => diagnostic.message).join(" "));
  }
}

/**
 * Builds the deployment descriptor for a document's triggers, resolving each trigger's input
 * profile to a value snapshot. Invalid triggers throw instead of deploying a schedule or event
 * binding the user did not intend.
 */
export function createWorkflowEditorTriggerDeployment(
  document: WorkflowEditorDocument<unknown, unknown>,
  options: Omit<WorkflowEditorTriggerValidationContext, "document"> = {},
): WorkflowEditorTriggerDeployment {
  assertValidTriggers(document.triggers, { ...options, document });
  return {
    format: "workflow-editor.trigger-deployment",
    version: 1,
    triggers: (document.triggers ?? []).map((trigger) => {
      const profile = trigger.inputProfileId
        ? options.inputProfiles?.find((candidate) => candidate.id === trigger.inputProfileId)
        : undefined;
      return {
        trigger: structuredClone(trigger),
        input: structuredClone(resolveWorkflowEditorInputValues(document, profile?.values ?? {})),
        ...(profile ? { inputProfile: { id: profile.id, name: profile.name } } : {}),
      };
    }),
  };
}

/**
 * Workflow Engine trigger registrations for a registered workflow version: manual, cron, webhook
 * and external `event` triggers, whose occurrences a host adapter delivers (for example through
 * the connected host's `POST /v1/events`). Invalid triggers throw instead of registering an
 * unintended schedule.
 */
export function toWorkflowEditorEngineTriggerInputs(
  triggers: readonly WorkflowEditorTrigger[] | undefined,
  workflow: { workflowId: string; workflowVersion?: number },
): WorkflowEditorEngineTriggerInput[] {
  assertValidTriggers(triggers);
  const base = (trigger: WorkflowEditorTrigger) => ({
    id: trigger.id,
    workflowId: workflow.workflowId,
    ...(workflow.workflowVersion === undefined
      ? {}
      : { workflowVersion: workflow.workflowVersion }),
    enabled: trigger.enabled ?? true,
  });
  return (triggers ?? []).map((trigger): WorkflowEditorEngineTriggerInput => {
    switch (trigger.type) {
      case "manual":
        return { ...base(trigger), type: "manual" };
      case "cron":
        return { ...base(trigger), type: "cron", cron: trigger.cron.trim() };
      case "webhook":
        return {
          ...base(trigger),
          type: "webhook",
          path: trigger.path,
          method: trigger.method ?? "POST",
        };
      case "event":
        return {
          ...base(trigger),
          type: "event",
          source: trigger.source,
          event: trigger.event,
          ...(trigger.filter ? { filter: trigger.filter } : {}),
        };
    }
  });
}
