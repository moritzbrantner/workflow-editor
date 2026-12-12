import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import {
  WorkflowWorkbench,
  normalizeWorkflowEditorDocument,
  toWorkflowEditorEngineTriggerInputs,
  type WorkflowEditorDocument,
  type WorkflowEditorEngineTriggerInput,
  type WorkflowEditorInputProfile,
  type WorkflowEditorTriggerBinding,
  type WorkflowEditorTriggerStatus,
} from "@moritzbrantner/workflow-editor";
import type { WorkflowWorkbenchTriggerActivation } from "./react";
import { buildWorkflowEditorDocumentFile, parseWorkflowEditorDocumentFile } from "./persistence";

// Connected trigger journey (#91) against a deterministic, test-only host fixture shaped like
// Workflow Engine's trigger API (registerTrigger / listTriggers / tick / handleWebhook). The
// fixture stands in for a host composition root; the editor itself schedules nothing. Overlapping
// scheduled occurrences are proven by Workflow Engine (engine #20, TECH-002), not here.

function matchesCronField(field: string, value: number) {
  return field.split(",").some((part) => {
    const [range = "*", step] = part.split("/");
    const [low, high] =
      range === "*"
        ? [0, 59]
        : range.includes("-")
          ? range.split("-").map(Number)
          : [Number(range), Number(range)];
    return value >= low! && value <= high! && (value - low!) % Number(step ?? 1) === 0;
  });
}

function matchesCron(cron: string, at: Date) {
  const [minute, hour, day, month, weekday] = cron.trim().split(/\s+/u);
  return (
    matchesCronField(minute!, at.getUTCMinutes()) &&
    matchesCronField(hour!, at.getUTCHours()) &&
    matchesCronField(day!, at.getUTCDate()) &&
    matchesCronField(month!, at.getUTCMonth() + 1) &&
    matchesCronField(weekday!, at.getUTCDay())
  );
}

type FixtureRun = { runId: string; triggerId: string; input: Record<string, unknown> };

function createTriggerHostFixture() {
  let workflowVersion = 0;
  const registrations = new Map<
    string,
    { binding: WorkflowEditorTriggerBinding; engine?: WorkflowEditorEngineTriggerInput }
  >();
  const claims = new Set<string>();
  const runs: FixtureRun[] = [];
  const start = (triggerId: string, input: Record<string, unknown>) => {
    const run = { runId: `run-${runs.length + 1}`, triggerId, input };
    runs.push(run);
    return run;
  };
  const status = (triggerId: string): WorkflowEditorTriggerStatus => {
    const registration = registrations.get(triggerId)!;
    if (!registration.engine) {
      return {
        triggerId,
        state: "unsupported",
        message: `${registration.binding.trigger.type === "event" ? registration.binding.trigger.source : ""} events are not delivered by this host`,
      };
    }
    const own = runs.filter((run) => run.triggerId === triggerId);
    const last = own.at(-1);
    return {
      triggerId,
      state: registration.engine.enabled ? "active" : "inactive",
      runCount: own.length,
      ...(last
        ? {
            lastRunId: last.runId,
            ...(typeof last.input.scheduledAt === "string"
              ? { lastOccurrenceAt: last.input.scheduledAt }
              : {}),
          }
        : {}),
    };
  };
  const host: WorkflowWorkbenchTriggerActivation = {
    label: "Fixture engine",
    activate: vi.fn(({ deployment }) => {
      workflowVersion += 1;
      registrations.clear();
      for (const binding of deployment.triggers) {
        const [engine] =
          binding.trigger.type === "event"
            ? []
            : toWorkflowEditorEngineTriggerInputs([binding.trigger], {
                workflowId: "pipeline",
                workflowVersion,
              });
        registrations.set(binding.trigger.id, { binding, ...(engine ? { engine } : {}) });
      }
    }),
    inspect: () => [...registrations.keys()].map(status),
  };
  return {
    host,
    runs,
    registrations,
    /** One observation of the clock; each (trigger, UTC minute) is claimed at most once. */
    tick(at: Date) {
      const scheduledAt = new Date(at);
      scheduledAt.setUTCSeconds(0, 0);
      for (const { binding, engine } of registrations.values()) {
        if (engine?.type !== "cron" || !engine.enabled || !matchesCron(engine.cron, at)) continue;
        const key = `${engine.id}@${scheduledAt.toISOString()}`;
        if (claims.has(key)) continue;
        claims.add(key);
        start(engine.id, { ...binding.input, scheduledAt: scheduledAt.toISOString() });
      }
    },
    webhook(path: string, method: string, body: Record<string, unknown>) {
      for (const { binding, engine } of registrations.values()) {
        if (
          engine?.type === "webhook" &&
          engine.enabled &&
          engine.path === path &&
          engine.method === method
        ) {
          start(engine.id, { ...binding.input, ...body });
        }
      }
    },
  };
}

const pipeline: WorkflowEditorDocument = normalizeWorkflowEditorDocument({
  nodes: [
    {
      id: "start",
      label: "Parameters",
      kind: "control.start",
      x: 0,
      y: 0,
      outputs: [
        { id: "exportDate", label: "Export date", type: { kind: "string" } },
        { id: "currency", label: "Currency", type: { kind: "string" }, defaultValue: "EUR" },
      ],
    },
  ],
  edges: [],
}).document;
const profiles: WorkflowEditorInputProfile[] = [
  { id: "daily", name: "Daily", values: { exportDate: "2026-12-12" } },
];

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class ResizeObserver {
      disconnect() {}
      observe() {}
      unobserve() {}
    },
  );
});

afterEach(() => {
  cleanup();
});

const first = (elements: HTMLElement[]) => elements[0]!;

describe("connected trigger host (#91)", () => {
  test("author, save and reopen, activate, observe a schedule and inspect it", async () => {
    const fixture = createTriggerHostFixture();
    const onDocumentChange = vi.fn();
    const onRun = vi.fn();
    const props = {
      onDocumentChange,
      triggerActivation: fixture.host,
      inputProfiles: { profiles, onChange: vi.fn(), onRun },
    };
    const { rerender } = render(<WorkflowWorkbench document={pipeline} {...props} />);
    fireEvent.click(first(screen.getAllByRole("button", { name: "Show Inspector" })));

    fireEvent.click(first(screen.getAllByRole("button", { name: "Add trigger" })));
    fireEvent.change(first(screen.getAllByLabelText("Trigger 1 type")), {
      target: { value: "cron" },
    });
    fireEvent.change(first(screen.getAllByLabelText("Trigger 1 schedule")), {
      target: { value: "0 2 * * *" },
    });
    // A schedule has nobody to supply the required export date until a profile is bound.
    expect(screen.getAllByText(/choose an input profile/u).length).toBeGreaterThan(0);
    fireEvent.change(first(screen.getAllByLabelText("Trigger 1 input profile")), {
      target: { value: "daily" },
    });
    fireEvent.click(first(screen.getAllByRole("button", { name: "Add trigger" })));
    fireEvent.change(first(screen.getAllByLabelText("Trigger 2 type")), {
      target: { value: "event:file" },
    });
    expect((first(screen.getAllByLabelText("Trigger 2 filter")) as HTMLInputElement).value).toBe(
      "incoming/*",
    );
    fireEvent.click(first(screen.getAllByRole("button", { name: "Apply triggers" })));
    const authored = onDocumentChange.mock.calls.at(-1)?.[0] as WorkflowEditorDocument;
    expect(authored.triggers).toEqual([
      { id: "manual-1", type: "cron", cron: "0 2 * * *", inputProfileId: "daily" },
      { id: "manual-2", type: "event", source: "file", event: "created", filter: "incoming/*" },
    ]);

    // Save and reopen: the trigger configuration is part of the document file.
    const reopened = parseWorkflowEditorDocumentFile(
      JSON.stringify(buildWorkflowEditorDocumentFile(authored)),
    ).document;
    rerender(<WorkflowWorkbench document={reopened} {...props} />);

    await act(async () => {
      fireEvent.click(first(screen.getAllByRole("button", { name: "Activate triggers" })));
    });
    expect(fixture.host.activate).toHaveBeenCalledTimes(1);
    expect(fixture.registrations.get("manual-1")?.engine).toEqual({
      id: "manual-1",
      workflowId: "pipeline",
      workflowVersion: 1,
      enabled: true,
      type: "cron",
      cron: "0 2 * * *",
    });
    expect(first(screen.getAllByLabelText("Trigger 1 host status")).textContent).toBe(
      "Active · 0 runs",
    );
    expect(first(screen.getAllByLabelText("Trigger 2 host status")).textContent).toMatch(
      /^Not supported by the host · file events/u,
    );

    // Deterministic schedule: 01:59 does not match, 02:00 is claimed once however often observed.
    fixture.tick(new Date("2026-12-13T01:59:00Z"));
    fixture.tick(new Date("2026-12-13T02:00:05Z"));
    fixture.tick(new Date("2026-12-13T02:00:40Z"));
    expect(fixture.runs).toEqual([
      {
        runId: "run-1",
        triggerId: "manual-1",
        input: {
          exportDate: "2026-12-12",
          currency: "EUR",
          scheduledAt: "2026-12-13T02:00:00.000Z",
        },
      },
    ]);
    await act(async () => {
      fireEvent.click(first(screen.getAllByRole("button", { name: "Refresh status" })));
    });
    expect(first(screen.getAllByLabelText("Trigger 1 host status")).textContent).toBe(
      "Active · 1 run · last run-1 at 2026-12-13T02:00:00.000Z",
    );

    // A one-off Run uses the same profiles but never registers or fires triggers.
    fireEvent.click(first(screen.getAllByRole("button", { name: "Run with these inputs" })));
    expect(onRun).toHaveBeenCalledTimes(1);
    expect(fixture.host.activate).toHaveBeenCalledTimes(1);
    expect(fixture.runs).toHaveLength(1);
  });

  test("a disabled webhook stays registered but inactive and dispatches nothing", async () => {
    const fixture = createTriggerHostFixture();
    const document = {
      ...pipeline,
      triggers: [
        { id: "hook", type: "webhook" as const, path: "/hooks/sales", enabled: false },
        { id: "live", type: "webhook" as const, path: "/hooks/live" },
      ],
    };
    render(
      <WorkflowWorkbench
        document={document}
        onDocumentChange={vi.fn()}
        triggerActivation={fixture.host}
        inputProfiles={{ profiles, onChange: vi.fn() }}
      />,
    );
    fireEvent.click(first(screen.getAllByRole("button", { name: "Show Inspector" })));
    await act(async () => {
      fireEvent.click(first(screen.getAllByRole("button", { name: "Activate triggers" })));
    });
    fixture.webhook("/hooks/sales", "POST", { exportDate: "2026-12-01" });
    fixture.webhook("/hooks/live", "POST", { exportDate: "2026-12-02" });
    expect(fixture.runs.map((run) => [run.triggerId, run.input])).toEqual([
      ["live", { currency: "EUR", exportDate: "2026-12-02" }],
    ]);
    await act(async () => {
      fireEvent.click(first(screen.getAllByRole("button", { name: "Refresh status" })));
    });
    expect(first(screen.getAllByLabelText("Trigger 1 host status")).textContent).toBe(
      "Inactive · 0 runs",
    );
  });
});
