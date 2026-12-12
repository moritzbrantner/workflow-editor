import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import {
  createWorkflowEngine,
  createWorkflowEngineHost,
  type DispatchRequest,
  type DispatchResult,
} from "workflow-engine-source";

import {
  WorkflowEditor,
  createWorkflowEditorEntry,
  createWorkflowEditorLibrary,
  createWorkflowEngineHttpTriggerHost,
  normalizeWorkflowEditorDocument,
  type WorkflowEditorLibrary,
  type WorkflowEditorLibraryLoadResult,
} from "@moritzbrantner/workflow-editor";
import { compileWorkflowEditorDocument } from "./compiler";

// Real connected acceptance for #91 against Workflow Engine's own connected host (engine #66,
// TECH-003), started in-process from a workflow-engine source checkout. Workflow Engine is a
// private package without a git-install build, so this test runs only where its source is
// present: WORKFLOW_ENGINE_SOURCE, or the sibling checkout ../workflow-engine (see
// vitest.config.ts). CI has no checkout and skips it.
//
// Journey: author triggers in the editor -> save -> reload -> activate through the HTTP adapter
// -> inspect -> the host's schedule ticker dispatches a scheduled minute once with the profile's
// inputs -> a webhook and an event each deliver once -> a disabled trigger never fires ->
// overlapping minutes start distinct runs while the earlier one is still active.

const token = "acceptance-token";

const pipeline = normalizeWorkflowEditorDocument({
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
    {
      id: "export",
      label: "Export sales",
      kind: "custom.export",
      x: 320,
      y: 0,
      inputs: [{ id: "date", label: "Date", type: { kind: "string" } }],
    },
  ],
  edges: [
    {
      id: "start:exportDate->export:date",
      sourceNodeId: "start",
      sourcePortId: "exportDate",
      targetNodeId: "export",
      targetPortId: "date",
    },
  ],
}).document;

/** Runs stay active until the test settles them, so overlapping minutes are observable. */
function deferredDispatcher() {
  const pending = new Map<string, (result: DispatchResult) => void>();
  const requests: DispatchRequest[] = [];
  return {
    requests,
    activeRunIds: () => [...pending.keys()],
    settleAll() {
      for (const [runId, resolve] of pending) resolve({ status: "succeeded", output: runId });
      pending.clear();
    },
    dispatcher: {
      dispatch(request: DispatchRequest) {
        requests.push(structuredClone(request));
        return new Promise<DispatchResult>((resolve) => pending.set(request.runId, resolve));
      },
    },
  };
}

/** Interval timers the test fires by hand after moving the fixed clock. */
function manualTimers() {
  let callback: (() => void) | undefined;
  return {
    timers: {
      setInterval(next: () => void) {
        callback = next;
        return 1;
      },
      clearInterval() {
        callback = undefined;
      },
    },
    fire() {
      callback?.();
    },
  };
}

function memoryStorage(initial?: WorkflowEditorLibrary) {
  let saved = initial;
  return {
    get saved() {
      return saved;
    },
    storage: {
      loadLibrary: async (): Promise<WorkflowEditorLibraryLoadResult> =>
        saved ? { status: "loaded", library: structuredClone(saved) } : { status: "empty" },
      saveLibrary: vi.fn(async (library: WorkflowEditorLibrary) => {
        saved = structuredClone(library);
      }),
    },
  };
}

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

const status = (index: number) => screen.getByLabelText(`Trigger ${index} host status`).textContent;

const engineAvailable = Boolean(createWorkflowEngine && createWorkflowEngineHost);

describe.skipIf(!engineAvailable)("connected Workflow Engine host (#91, real host)", () => {
  test("author, save, reload, activate, inspect and dispatch schedules, webhooks and events", async () => {
    let now = new Date("2026-12-13T01:58:30.000Z");
    let nextId = 0;
    const dispatch = deferredDispatcher();
    const clock = manualTimers();
    const errors: unknown[] = [];
    const engine = createWorkflowEngine!({
      dispatcher: dispatch.dispatcher,
      now: () => now,
      createId: () => `id-${String(++nextId).padStart(3, "0")}`,
    });
    const host = createWorkflowEngineHost!({
      engine,
      token,
      now: () => now,
      timers: clock.timers,
      onError: (error) => errors.push(error),
    });
    const server = await host.listen({ port: 0 });
    host.ticker.start();
    const send = (pathname: string, init: RequestInit = {}) =>
      fetch(`${server.url}${pathname}`, {
        ...init,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
      });
    const observeAt = async (at: string) => {
      now = new Date(at);
      clock.fire();
      // Let the engine claim and start the occurrence; its dispatch stays unresolved.
      await new Promise((resolve) => setTimeout(resolve, 20));
    };

    try {
      const adapter = createWorkflowEngineHttpTriggerHost({
        baseUrl: server.url,
        token,
        label: "Local Workflow Engine",
        compile: (document) => compileWorkflowEditorDocument(document as never),
      });
      const activateSpy = vi.spyOn(adapter, "activate");
      const store = memoryStorage();
      const library = createWorkflowEditorLibrary({
        documents: [
          createWorkflowEditorEntry({
            id: "sales-export",
            name: "Sales export",
            document: pipeline,
            inputProfiles: [{ id: "daily", name: "Daily", values: { exportDate: "2026-12-12" } }],
          }),
        ],
      });

      // 1. Author the triggers in the Triggers panel.
      const first = render(
        <WorkflowEditor
          initialLibrary={library}
          storage={store.storage}
          triggerActivation={adapter}
        />,
      );
      await waitFor(() => expect(store.storage.saveLibrary).toHaveBeenCalled());
      fireEvent.click(screen.getByRole("button", { name: "Show Inspector" }));
      const add = () => fireEvent.click(screen.getByRole("button", { name: "Add trigger" }));
      add();
      fireEvent.change(screen.getByLabelText("Trigger 1 type"), { target: { value: "cron" } });
      fireEvent.change(screen.getByLabelText("Trigger 1 schedule"), {
        target: { value: "* * * * *" },
      });
      fireEvent.change(screen.getByLabelText("Trigger 1 input profile"), {
        target: { value: "daily" },
      });
      add();
      fireEvent.change(screen.getByLabelText("Trigger 2 type"), { target: { value: "webhook" } });
      fireEvent.change(screen.getByLabelText("Trigger 2 path"), {
        target: { value: "/hooks/sales" },
      });
      add();
      fireEvent.change(screen.getByLabelText("Trigger 3 type"), {
        target: { value: "event:file" },
      });
      fireEvent.change(screen.getByLabelText("Trigger 3 filter"), {
        target: { value: "exports/*.csv" },
      });
      add();
      fireEvent.change(screen.getByLabelText("Trigger 4 type"), { target: { value: "webhook" } });
      fireEvent.change(screen.getByLabelText("Trigger 4 path"), {
        target: { value: "/hooks/paused" },
      });
      const enabled = screen.getAllByRole("checkbox", { name: "Enabled" });
      fireEvent.click(enabled[3]!);
      fireEvent.click(screen.getByRole("button", { name: "Apply triggers" }));

      // 2. Save: the triggers are stored with the document in the library.
      const authored = [
        { id: "manual-1", type: "cron", cron: "* * * * *", inputProfileId: "daily" },
        { id: "manual-2", type: "webhook", path: "/hooks/sales", method: "POST" },
        {
          id: "manual-3",
          type: "event",
          source: "file",
          event: "created",
          filter: "exports/*.csv",
        },
        { id: "manual-4", type: "webhook", path: "/hooks/paused", method: "POST", enabled: false },
      ];
      await waitFor(() => expect(store.saved?.documents[0]?.document.triggers).toEqual(authored));
      first.unmount();

      // 3. Reload the editor from storage.
      render(
        <WorkflowEditor
          initialLibrary={createWorkflowEditorLibrary()}
          storage={store.storage}
          triggerActivation={adapter}
        />,
      );
      await waitFor(() => expect(screen.queryByLabelText("Trigger 1 schedule")).not.toBeNull());
      if (!screen.queryByRole("button", { name: "Activate triggers" })) {
        fireEvent.click(screen.getByRole("button", { name: "Show Inspector" }));
      }
      expect((screen.getByLabelText("Trigger 1 schedule") as HTMLInputElement).value).toBe(
        "* * * * *",
      );
      expect((screen.getByLabelText("Trigger 3 filter") as HTMLInputElement).value).toBe(
        "exports/*.csv",
      );
      // Nothing is registered before activation.
      await expect(
        adapter.describe({ document: pipeline, documentId: "sales-export" }),
      ).resolves.toEqual({ workflowId: "sales-export", triggers: [] });

      // 4. Activate through the HTTP adapter: compiled workflow + deployment descriptor.
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Activate triggers" }));
      });
      await waitFor(() => expect(screen.getByText("Triggers activated.")).toBeTruthy());
      expect(activateSpy).toHaveBeenCalledTimes(1);
      expect(activateSpy.mock.calls[0]?.[0].documentId).toBe("sales-export");
      expect(activateSpy.mock.calls[0]?.[0].deployment.triggers[0]?.input).toEqual({
        exportDate: "2026-12-12",
        currency: "EUR",
      });
      expect([status(1), status(2), status(3), status(4)]).toEqual([
        "Active · 0 runs",
        "Active · 0 runs",
        "Active · 0 runs",
        "Inactive · 0 runs",
      ]);
      const activation = await adapter.describe({
        document: pipeline,
        documentId: "sales-export",
      });
      expect(activation).toMatchObject({ workflowId: "sales-export", workflowVersion: 1 });
      expect(activation.workflowDigest).toMatch(/\S/u);

      // 5. The host's own ticker first observed 01:58:30, before activation, which started nothing.
      // 02:00 dispatches once with the profile's frozen inputs, however often it is observed.
      expect(dispatch.requests).toEqual([]);
      await observeAt("2026-12-13T02:00:05.000Z");
      await observeAt("2026-12-13T02:00:40.000Z");
      expect(dispatch.requests.map((request) => request.input)).toEqual([
        { exportDate: "2026-12-12", currency: "EUR", scheduledAt: "2026-12-13T02:00:00.000Z" },
      ]);
      const compiled = compileWorkflowEditorDocument(pipeline);
      expect(dispatch.requests[0]?.workflow.order).toEqual(compiled.order);

      // 6. Overlap (TECH-002): the 02:00 run is still active when 02:01 dispatches its own run.
      await observeAt("2026-12-13T02:01:10.000Z");
      expect(dispatch.requests).toHaveLength(2);
      const [minute0, minute1] = dispatch.requests;
      expect(minute1?.input?.scheduledAt).toBe("2026-12-13T02:01:00.000Z");
      expect(minute1?.runId).not.toBe(minute0?.runId);
      expect(dispatch.activeRunIds()).toEqual([minute0?.runId, minute1?.runId]);

      // 7. A webhook delivery starts exactly one run.
      const webhook = await send("/v1/webhooks/hooks/sales", {
        method: "POST",
        body: JSON.stringify({ region: "eu" }),
      });
      expect(webhook.status).toBe(202);
      const webhookRuns = ((await webhook.json()) as { runs: { triggerId: string }[] }).runs;
      expect(webhookRuns).toEqual([expect.objectContaining({ triggerId: "manual-2" })]);

      // 8. An event delivers once per occurrence id; a non-matching subject starts nothing.
      const event = (occurrenceId: string, subject: string) =>
        send("/v1/events", {
          method: "POST",
          body: JSON.stringify({
            source: "file",
            event: "created",
            occurrenceId,
            subject,
            payload: { size: 42 },
          }),
        }).then(async (response) => ({
          status: response.status,
          runs: ((await response.json()) as { runs: { triggerId: string }[] }).runs,
        }));
      expect(await event("exports/2026-12-13.csv@1", "exports/2026-12-13.csv")).toEqual({
        status: 202,
        runs: [expect.objectContaining({ triggerId: "manual-3" })],
      });
      expect(await event("exports/2026-12-13.csv@1", "exports/2026-12-13.csv")).toEqual({
        status: 202,
        runs: [],
      });
      expect(await event("notes/readme.txt@1", "notes/readme.txt")).toEqual({
        status: 202,
        runs: [],
      });

      // 9. The disabled webhook never fires.
      const paused = await send("/v1/webhooks/hooks/paused", { method: "POST", body: "{}" });
      expect(paused.status).toBe(404);
      expect(dispatch.requests).toHaveLength(4);
      // The webhook and event triggers bind no profile: declared defaults plus the delivery.
      expect(dispatch.requests[2]?.input).toMatchObject({
        currency: "EUR",
        body: { region: "eu" },
      });
      expect(dispatch.requests[3]?.input).toMatchObject({
        currency: "EUR",
        payload: { size: 42 },
      });

      // 10. Inspect again from the panel: run counts and last occurrences come from the host.
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Refresh status" }));
      });
      await waitFor(() =>
        expect(status(1)).toBe(
          `Active · 2 runs · last ${minute1?.runId} at 2026-12-13T02:01:00.000Z`,
        ),
      );
      expect(status(2)).toMatch(/^Active · 1 run · last /u);
      expect(status(3)).toMatch(/^Active · 1 run · last /u);
      expect(status(4)).toBe("Inactive · 0 runs");

      // Every run completes through the dispatcher and is readable from the host.
      dispatch.settleAll();
      await waitFor(async () => {
        const run = (await (await send(`/v1/runs/${minute0?.runId}`)).json()) as {
          status: string;
        };
        expect(run.status).toBe("succeeded");
      });
      expect(new Set(dispatch.requests.map((request) => request.runId)).size).toBe(4);
      expect(errors).toEqual([]);
    } finally {
      host.ticker.stop();
      dispatch.settleAll();
      await server.close();
    }
  });
});
