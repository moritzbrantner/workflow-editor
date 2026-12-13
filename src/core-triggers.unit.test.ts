import { describe, expect, it } from "vitest";

import {
  createWorkflowEditorTriggerDeployment,
  isWorkflowEditorCronExpression,
  normalizeWorkflowEditorDocument,
  toWorkflowEditorEngineTriggerInputs,
  validateWorkflowEditorTriggers,
  type WorkflowEditorInputProfile,
  type WorkflowEditorTrigger,
} from "./core";
import { buildWorkflowEditorDocumentFile, parseWorkflowEditorDocumentFile } from "./persistence";

const triggers: WorkflowEditorTrigger[] = [
  { id: "manual-1", type: "manual" },
  { id: "nightly", type: "cron", cron: "0 2 * * *" },
  { id: "hook", type: "webhook", path: "/hooks/sales", method: "POST", enabled: false },
];

describe("workflow triggers", () => {
  it("survive normalization and document file round-trips; malformed entries are dropped", () => {
    const document = normalizeWorkflowEditorDocument({
      nodes: [],
      edges: [],
      triggers: [...triggers, { id: "x", type: "carrier-pigeon" } as never],
    }).document;
    expect(document.triggers).toEqual(triggers);
    const reopened = parseWorkflowEditorDocumentFile(
      JSON.stringify(buildWorkflowEditorDocumentFile(document)),
    ).document;
    expect(reopened.triggers).toEqual(triggers);
    expect(normalizeWorkflowEditorDocument({ nodes: [], edges: [] }).document).not.toHaveProperty(
      "triggers",
    );
  });

  it("validates schedules, webhook paths and ids", () => {
    expect(isWorkflowEditorCronExpression("*/15 9-17 * * 1-5")).toBe(true);
    expect(isWorkflowEditorCronExpression("every hour")).toBe(false);
    expect(
      validateWorkflowEditorTriggers([
        { id: "a", type: "cron", cron: "every hour" },
        { id: "a", type: "webhook", path: "hooks", method: "TRACE" },
      ]).map((diagnostic) => [diagnostic.code, diagnostic.path]),
    ).toEqual([
      ["invalid-cron", "triggers[0].cron"],
      ["duplicate-trigger-id", "triggers[1].id"],
      ["invalid-webhook", "triggers[1].path"],
      ["invalid-webhook", "triggers[1].method"],
    ]);
  });

  it("produces engine trigger registrations for a workflow version", () => {
    expect(
      toWorkflowEditorEngineTriggerInputs(triggers, { workflowId: "sales", workflowVersion: 3 }),
    ).toEqual([
      { id: "manual-1", workflowId: "sales", workflowVersion: 3, enabled: true, type: "manual" },
      {
        id: "nightly",
        workflowId: "sales",
        workflowVersion: 3,
        enabled: true,
        type: "cron",
        cron: "0 2 * * *",
      },
      {
        id: "hook",
        workflowId: "sales",
        workflowVersion: 3,
        enabled: false,
        type: "webhook",
        path: "/hooks/sales",
        method: "POST",
      },
    ]);
    expect(() =>
      toWorkflowEditorEngineTriggerInputs([{ id: "bad", type: "cron", cron: "x" }], {
        workflowId: "w",
      }),
    ).toThrow(/cron/u);
    // Workflow Engine registers external events; a host adapter delivers their occurrences.
    expect(
      toWorkflowEditorEngineTriggerInputs(
        [
          {
            id: "files",
            type: "event",
            source: "file",
            event: "created",
            filter: "exports/*.csv",
          },
          { id: "push", type: "event", source: "repository", event: "push", enabled: false },
        ],
        { workflowId: "w" },
      ),
    ).toEqual([
      {
        id: "files",
        workflowId: "w",
        enabled: true,
        type: "event",
        source: "file",
        event: "created",
        filter: "exports/*.csv",
      },
      {
        id: "push",
        workflowId: "w",
        enabled: false,
        type: "event",
        source: "repository",
        event: "push",
      },
    ]);
  });
});

const parameters = normalizeWorkflowEditorDocument({
  nodes: [
    {
      id: "start",
      label: "Parameters",
      kind: "control.start",
      x: 0,
      y: 0,
      outputs: [
        { id: "exportDate", type: { kind: "string" } },
        {
          id: "currency",
          type: { kind: "string" },
          defaultValue: "EUR",
        },
      ],
    },
  ],
  edges: [],
}).document;
const profiles: WorkflowEditorInputProfile[] = [
  { id: "daily", name: "Daily", values: { exportDate: "2026-12-12" } },
  { id: "broken", name: "Broken", values: { exportDate: 7 } },
];

describe("external event triggers and input profiles", () => {
  const eventTriggers: WorkflowEditorTrigger[] = [
    {
      id: "files",
      type: "event",
      source: "file",
      event: "created",
      filter: "incoming/*.csv",
      inputProfileId: "daily",
    },
    { id: "repo", type: "event", source: "repository", event: "push" },
  ];

  it("round-trip file arrival and repository events with their profile reference", () => {
    const document = normalizeWorkflowEditorDocument({
      ...parameters,
      triggers: [...eventTriggers, { id: "half", type: "event", source: "file" } as never],
    }).document;
    expect(document.triggers).toEqual(eventTriggers);
    expect(
      parseWorkflowEditorDocumentFile(JSON.stringify(buildWorkflowEditorDocumentFile(document)))
        .document.triggers,
    ).toEqual(eventTriggers);
  });

  it("checks event names, profile references and the inputs a schedule must supply", () => {
    const context = { document: parameters, inputProfiles: profiles };
    expect(
      validateWorkflowEditorTriggers(
        [
          { id: "e", type: "event", source: "1file", event: "new file" },
          { id: "gone", type: "manual", inputProfileId: "deleted" },
          { id: "typed", type: "webhook", path: "/hooks/a", inputProfileId: "broken" },
          { id: "nightly", type: "cron", cron: "0 2 * * *" },
          { id: "daily", type: "cron", cron: "0 2 * * *", inputProfileId: "daily" },
          { id: "hook", type: "webhook", path: "/hooks/b" },
        ],
        context,
      ).map((diagnostic) => [diagnostic.code, diagnostic.path]),
    ).toEqual([
      ["invalid-event", "triggers[0].source"],
      ["invalid-event", "triggers[0].event"],
      ["unknown-input-profile", "triggers[1].inputProfileId"],
      ["invalid-trigger-input", "triggers[2].inputProfileId"],
      ["invalid-trigger-input", "triggers[3].inputProfileId"],
    ]);
    // Without the entry's profiles, references are kept unchecked rather than reported missing.
    expect(
      validateWorkflowEditorTriggers([{ id: "gone", type: "manual", inputProfileId: "deleted" }], {
        document: parameters,
      }),
    ).toEqual([]);
  });

  it("deploys a profile value snapshot that later profile edits cannot change", () => {
    const document = { ...parameters, triggers: eventTriggers };
    const owned = structuredClone(profiles);
    const deployment = createWorkflowEditorTriggerDeployment(document, { inputProfiles: owned });
    expect(deployment).toEqual({
      format: "workflow-editor.trigger-deployment",
      version: 1,
      triggers: [
        {
          trigger: eventTriggers[0],
          input: { exportDate: "2026-12-12", currency: "EUR" },
          inputProfile: { id: "daily", name: "Daily" },
        },
        { trigger: eventTriggers[1], input: { currency: "EUR" } },
      ],
    });
    owned[0]!.values.exportDate = "2027-01-01";
    expect(deployment.triggers[0]?.input.exportDate).toBe("2026-12-12");
    expect(() =>
      createWorkflowEditorTriggerDeployment(
        { ...parameters, triggers: [{ id: "nightly", type: "cron", cron: "0 2 * * *" }] },
        { inputProfiles: profiles },
      ),
    ).toThrow(/choose an input profile/u);
  });
});
