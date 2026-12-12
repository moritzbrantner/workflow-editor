import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import {
  WorkflowEditor,
  createWorkflowEditorEntry,
  createWorkflowEditorLibrary,
  createWorkflowEditorTriggerDeployment,
  createWorkflowEngineHttpTriggerHost,
  normalizeWorkflowEditorDocument,
  type WorkflowEditorTriggerStatus,
} from "@moritzbrantner/workflow-editor";
import type { WorkflowWorkbenchTriggerActivation } from "./react";
import { compileWorkflowEditorDocument } from "./compiler";

// The HTTP adapter for Workflow Engine's connected host (#91, engine TECH-003) against a recorded
// fetch. The real host journey is src/engine-host.acceptance.test.tsx (local, needs the engine).

const document = normalizeWorkflowEditorDocument({
  nodes: [
    {
      id: "start",
      label: "Parameters",
      kind: "control.start",
      x: 0,
      y: 0,
      outputs: [{ id: "currency", type: { kind: "string" }, defaultValue: "EUR" }],
    },
  ],
  edges: [],
  triggers: [
    { id: "nightly", type: "cron", cron: "0 2 * * *" },
    { id: "files", type: "event", source: "file", event: "created", filter: "exports/*.csv" },
  ],
}).document;
const deployment = createWorkflowEditorTriggerDeployment(document);
const statuses: WorkflowEditorTriggerStatus[] = [
  { triggerId: "nightly", state: "active", runCount: 0 },
  { triggerId: "files", state: "active", runCount: 0 },
];

function recordingFetch(respond: (url: string, init: RequestInit) => Response) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    return respond(url, init);
  });
  return { fetch, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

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

describe("Workflow Engine HTTP trigger host (#91)", () => {
  test("activates the compiled document with its deployment under the entry's workflow id", async () => {
    const { fetch, calls } = recordingFetch(() =>
      json(200, {
        workflowId: "sales-export",
        workflowVersion: 2,
        workflowDigest: "abc",
        triggers: statuses,
      }),
    );
    const host = createWorkflowEngineHttpTriggerHost({
      baseUrl: "http://127.0.0.1:8790/",
      token: "dev-token",
      fetch,
    });
    expect(host.label).toBe("Workflow Engine");

    await expect(
      host.activate({ document, deployment, documentId: "sales-export" }),
    ).resolves.toEqual(statuses);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("http://127.0.0.1:8790/v1/workflows/sales-export/activation");
    expect(calls[0]?.init.method).toBe("PUT");
    expect(calls[0]?.init.headers).toEqual({
      authorization: "Bearer dev-token",
      "content-type": "application/json",
    });
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      workflow: compileWorkflowEditorDocument(document),
      deployment,
    });

    await host.inspect({ document, documentId: "sales-export" });
    expect(calls[1]?.url).toBe("http://127.0.0.1:8790/v1/workflows/sales-export/triggers");
    expect(calls[1]?.init.method).toBeUndefined();
    expect(calls[1]?.init.headers).toEqual({ authorization: "Bearer dev-token" });
    await expect(host.describe({ document, documentId: "sales-export" })).resolves.toMatchObject({
      workflowVersion: 2,
      workflowDigest: "abc",
    });
  });

  test("derives an engine-safe workflow id or uses the configured one", async () => {
    const { fetch, calls } = recordingFetch(() => json(200, { workflowId: "x", triggers: [] }));
    const derived = createWorkflowEngineHttpTriggerHost({ baseUrl: "http://h", token: "t", fetch });
    await derived.inspect({ document, documentId: "__Sales export/2026" });
    expect(calls.at(-1)?.url).toBe("http://h/v1/workflows/Sales-export-2026/triggers");
    await expect(derived.inspect({ document })).rejects.toThrow(/needs a workflow id/u);

    const fixed = createWorkflowEngineHttpTriggerHost({
      baseUrl: "http://h",
      token: "t",
      workflowId: ({ documentId }) => `team.${documentId}`,
      fetch,
      label: "Team engine",
    });
    await fixed.inspect({ document, documentId: "report" });
    expect(calls.at(-1)?.url).toBe("http://h/v1/workflows/team.report/triggers");
    expect(fixed.label).toBe("Team engine");
    const invalid = createWorkflowEngineHttpTriggerHost({
      baseUrl: "http://h",
      token: "t",
      workflowId: "-bad id",
      fetch,
    });
    await expect(invalid.inspect({ document })).rejects.toThrow(/must start with a letter/u);
    expect(() => createWorkflowEngineHttpTriggerHost({ baseUrl: "http://h", token: "" })).toThrow(
      /bearer token/u,
    );
  });

  test("reports host, token, network and compile failures", async () => {
    const answers = [
      json(400, {
        error: "Compiled workflow is invalid.",
        diagnostics: [{ path: "/order", message: "Order is missing node 'x'." }],
      }),
      json(401, { error: "Missing or invalid bearer token." }),
      new Response("upstream down", { status: 502 }),
      json(200, { unexpected: true }),
    ];
    const { fetch } = recordingFetch(() => answers.shift()!);
    const host = createWorkflowEngineHttpTriggerHost({
      baseUrl: "http://h",
      token: "t",
      workflowId: "w",
      fetch,
    });
    await expect(host.activate({ document, deployment })).rejects.toThrow(
      "Compiled workflow is invalid. /order: Order is missing node 'x'.",
    );
    await expect(host.inspect({ document })).rejects.toThrow("rejected the token");
    await expect(host.inspect({ document })).rejects.toThrow("HTTP 502");
    await expect(host.inspect({ document })).rejects.toThrow("unexpected trigger status");

    const offline = createWorkflowEngineHttpTriggerHost({
      baseUrl: "http://h",
      token: "t",
      workflowId: "w",
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
    });
    await expect(offline.inspect({ document })).rejects.toThrow(
      "The Workflow Engine host at http://h is not reachable: fetch failed",
    );

    const broken = normalizeWorkflowEditorDocument({
      nodes: [{ id: "n", label: "No kind", x: 0, y: 0 }],
      edges: [],
    }).document;
    const compileFetch = vi.fn();
    const compiling = createWorkflowEngineHttpTriggerHost({
      baseUrl: "http://h",
      token: "t",
      workflowId: "w",
      fetch: compileFetch,
    });
    await expect(
      compiling.activate({ document: broken, deployment: { ...deployment, triggers: [] } }),
    ).rejects.toThrow(/does not compile/u);
    expect(compileFetch).not.toHaveBeenCalled();
  });

  test("the editor tells the host which library entry it activates", async () => {
    const activate = vi.fn<WorkflowWorkbenchTriggerActivation["activate"]>(() => statuses);
    const inspect = vi.fn<NonNullable<WorkflowWorkbenchTriggerActivation["inspect"]>>(() => []);
    const saveLibrary = vi.fn(async () => {});
    render(
      <WorkflowEditor
        initialLibrary={createWorkflowEditorLibrary({
          documents: [createWorkflowEditorEntry({ id: "sales-export", name: "Sales", document })],
        })}
        storage={{ loadLibrary: vi.fn(async () => ({ status: "empty" as const })), saveLibrary }}
        triggerActivation={{ activate, inspect }}
      />,
    );
    await waitFor(() => expect(saveLibrary).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Show Inspector" }));
    await waitFor(() => expect(inspect).toHaveBeenCalled());
    expect(inspect.mock.calls.at(-1)?.[0].documentId).toBe("sales-export");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Activate triggers" }));
    });
    expect(activate).toHaveBeenCalledTimes(1);
    expect(activate.mock.calls[0]?.[0]).toMatchObject({ documentId: "sales-export", deployment });
  });
});
