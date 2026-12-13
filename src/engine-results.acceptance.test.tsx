import { webcrypto } from "node:crypto";

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import {
  createWorkflowEngine,
  createWorkflowEngineHost,
  type DispatchRequest,
  type DispatchResult,
  type DispatchObserver,
} from "workflow-engine-source";
import { createWorkflowRunner } from "workflow-runner-source";

import {
  WorkflowEditor,
  WorkflowWorkbench,
  createWorkflowEditorEntry,
  createWorkflowEditorLibrary,
  createWorkflowEditorTriggerDeployment,
  createWorkflowEngineHttpResultsHost,
  createWorkflowEngineHttpTriggerHost,
  isWorkflowExecutionArtifact,
  normalizeWorkflowEditorDocument,
  validateWorkflowEditorInputValues,
  type WorkflowEditorLibrary,
  type WorkflowEditorLibraryLoadResult,
  type WorkflowExecutionArtifact,
} from "@moritzbrantner/workflow-editor";
import { compileWorkflowEditorDocument } from "./compiler";

// Real connected acceptance for #102: Editor -> Workflow Engine's connected host (engine #71) ->
// Workflow Runner, all from source checkouts and in-process. The host serves run results and the
// exact retained artifact bytes over HTTP; the editor reads them only through
// createWorkflowEngineHttpResultsHost. Node executors are deterministic test code; dispatch,
// execution order, binary retention, artifact references and provenance are the real packages'.
// Workflow Engine and Workflow Runner are private packages without a git-install build, so this
// test runs only where both sources are present: WORKFLOW_ENGINE_SOURCE / WORKFLOW_RUNNER_SOURCE,
// or the sibling checkouts ../workflow-engine and ../workflow-runner (see vitest.config.ts). CI
// has neither and skips it.
//
// Journey: activate a data pipeline and a media workflow -> webhook deliveries start real runs ->
// inspect named output types and values -> inspect file metadata and provenance -> download the
// exact bytes (size and SHA-256 checked) -> choose the artifact as a typed input profile of a
// compatible workflow in the editor, bind it to a trigger, activate and run -> an incompatible
// workflow refuses it -> with the host gone the editor says so -> design and history unchanged.

const token = "results-acceptance-token";
const ts = (source: string) => ({ kind: "typescript" as const, source });
const png = { mode: "buffered" as const, mediaType: "image/png" };

const salesDataset = normalizeWorkflowEditorDocument({
  typeDeclarations:
    'type SalesRecord = { region: string; amountCents: number; currency: "EUR" | "USD" };',
  nodes: [
    {
      id: "parameters",
      label: "Parameters",
      kind: "control.start",
      x: 0,
      y: 0,
      outputs: [{ id: "exportDate", label: "Export date", type: ts("string") }],
    },
    {
      id: "load",
      label: "Load sales",
      kind: "data.load",
      x: 300,
      y: 0,
      inputs: [{ id: "exportDate", label: "Export date", type: ts("string") }],
      outputs: [
        { id: "records", label: "Records", type: ts("SalesRecord[]") },
        { id: "count", label: "Count", type: ts("number") },
      ],
    },
    {
      id: "results",
      label: "Results",
      kind: "control.end",
      x: 600,
      y: 0,
      inputs: [
        { id: "records", label: "Records", type: ts("SalesRecord[]") },
        { id: "count", label: "Count", type: ts("number") },
      ],
    },
  ],
  edges: [
    edge("parameters", "exportDate", "load", "exportDate"),
    edge("load", "records", "results", "records"),
    edge("load", "count", "results", "count"),
  ],
  triggers: [{ id: "sales-hook", type: "webhook", path: "/hooks/sales", inputProfileId: "daily" }],
}).document;

const productVariant = normalizeWorkflowEditorDocument({
  nodes: [
    {
      id: "generate",
      label: "Generate variant",
      kind: "media.generate",
      x: 0,
      y: 0,
      outputs: [
        { id: "image", label: "Image", type: ts("Uint8Array"), payload: png },
        { id: "caption", label: "Caption", type: ts("string") },
      ],
    },
    {
      id: "result",
      label: "Result",
      kind: "control.end",
      x: 300,
      y: 0,
      inputs: [
        { id: "variant", label: "Variant", type: ts("Uint8Array"), payload: png },
        { id: "caption", label: "Caption", type: ts("string") },
      ],
    },
  ],
  edges: [
    edge("generate", "image", "result", "variant"),
    edge("generate", "caption", "result", "caption"),
  ],
  triggers: [{ id: "media-hook", type: "webhook", path: "/hooks/media" }],
}).document;

const thumbnail = normalizeWorkflowEditorDocument({
  nodes: [
    {
      id: "inputs",
      label: "Inputs",
      kind: "control.start",
      x: 0,
      y: 0,
      outputs: [
        {
          id: "source",
          label: "Source",
          type: ts("Uint8Array"),
          payload: { mode: "buffered", mediaType: "image/*" },
        },
      ],
    },
    {
      id: "shrink",
      label: "Shrink",
      kind: "media.thumbnail",
      x: 300,
      y: 0,
      inputs: [
        {
          id: "source",
          label: "Source",
          type: ts("Uint8Array"),
          payload: { mode: "buffered", mediaType: "image/*" },
        },
      ],
      outputs: [{ id: "thumbnail", label: "Thumbnail", type: ts("Uint8Array"), payload: png }],
    },
    {
      id: "result",
      label: "Result",
      kind: "control.end",
      x: 600,
      y: 0,
      inputs: [{ id: "thumbnail", label: "Thumbnail", type: ts("Uint8Array"), payload: png }],
    },
  ],
  edges: [
    edge("inputs", "source", "shrink", "source"),
    edge("shrink", "thumbnail", "result", "thumbnail"),
  ],
}).document;

const transcribe = normalizeWorkflowEditorDocument({
  nodes: [
    {
      id: "inputs",
      label: "Inputs",
      kind: "control.start",
      x: 0,
      y: 0,
      outputs: [
        {
          id: "audio",
          label: "Audio",
          type: ts("Uint8Array"),
          payload: { mode: "buffered", mediaType: "audio/*" },
        },
      ],
    },
  ],
  edges: [],
}).document;

function edge(
  sourceNodeId: string,
  sourcePortId: string,
  targetNodeId: string,
  targetPortId: string,
) {
  return {
    id: `${sourceNodeId}:${sourcePortId}->${targetNodeId}:${targetPortId}`,
    sourceNodeId,
    sourcePortId,
    targetNodeId,
    targetPortId,
  };
}

const variantBytes = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
]);
const records = [
  { region: "north", amountCents: 120_00, currency: "EUR" },
  { region: "south", amountCents: 75_50, currency: "EUR" },
];

async function sha256(bytes: Uint8Array) {
  const digest = await webcrypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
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

/** What a reload would restore of the design: documents and their version history. */
const designOf = (library: WorkflowEditorLibrary | undefined) =>
  library?.documents.map((entry) => ({
    id: entry.id,
    document: entry.document,
    versions: entry.versions,
  }));

let downloads: Blob[] = [];

function blobBytes(blob: Blob) {
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

beforeAll(() => {
  // jsdom has no SubtleCrypto; browsers do, so downloads are checked against the recorded SHA-256.
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal(
    "ResizeObserver",
    class ResizeObserver {
      disconnect() {}
      observe() {}
      unobserve() {}
    },
  );
  URL.createObjectURL = vi.fn((blob: Blob) => {
    downloads.push(blob);
    return `blob:acceptance/${downloads.length}`;
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  downloads = [];
});

const first = (elements: HTMLElement[]) => elements[0]!;
const outputsRegion = () => first(screen.getAllByRole("region", { name: "Outputs" }));
const inputsRegion = () => first(screen.getAllByRole("region", { name: "Inputs" }));
const showInspector = () => {
  const show = screen.queryAllByRole("button", { name: "Show Inspector" });
  if (show.length) fireEvent.click(show[0]!);
};
/** Unmounts one step of the journey and forgets its downloads. */
const reset = () => {
  cleanup();
  downloads = [];
};

const available = Boolean(createWorkflowEngine && createWorkflowEngineHost && createWorkflowRunner);

describe.skipIf(!available)(
  "connected workflow results (#102, real engine host and runner)",
  () => {
    test("inspects typed results, downloads exact bytes and reuses the artifact", async () => {
      let tick = 0;
      const now = () => new Date(Date.UTC(2026, 11, 13, 9, 0, 0, tick++));
      let nextId = 0;
      const executed: Array<{ kind: string; inputs: Record<string, unknown> }> = [];
      const runner = createWorkflowRunner!({
        now,
        executors: {
          "data.load": ({ inputs }) => {
            executed.push({ kind: "data.load", inputs: { ...inputs } });
            return { outputs: { records, count: records.length } };
          },
          "media.generate": ({ inputs }) => {
            executed.push({ kind: "media.generate", inputs: { ...inputs } });
            return { outputs: { image: variantBytes.slice(), caption: "Studio lighting variant" } };
          },
          "media.thumbnail": ({ inputs }) => {
            executed.push({ kind: "media.thumbnail", inputs: { ...inputs } });
            return { outputs: { thumbnail: (inputs.source as Uint8Array).slice(0, 8) } };
          },
        },
      });
      // Host composition root: the engine records artifact references; the dispatcher resolves a
      // reference chosen as a run input to the retained bytes before handing the run to the runner.
      let engine: ReturnType<NonNullable<typeof createWorkflowEngine>> | undefined;
      const dispatcher = {
        async dispatch(
          request: DispatchRequest,
          observer?: DispatchObserver,
        ): Promise<DispatchResult> {
          const input = Object.fromEntries(
            Object.entries(request.input ?? {}).map(([key, value]) => {
              if (!isWorkflowExecutionArtifact(value)) return [key, value];
              const retained = engine!.readArtifact(value.artifactId);
              if (!retained) throw new Error(`Artifact ${value.artifactId} is not retained.`);
              return [key, retained.bytes];
            }),
          );
          const result = await runner.dispatch({
            runId: request.runId,
            workflow: request.workflow,
            input,
            context: request.context,
            onEvent: (event) => observer?.onEvent(event),
          });
          if (
            result.status === "succeeded" ||
            result.status === "failed" ||
            result.status === "cancelled"
          ) {
            return result;
          }
          throw new Error(`Unexpected runner status ${result.status}.`);
        },
      };
      const errors: unknown[] = [];
      engine = createWorkflowEngine!({
        dispatcher,
        now,
        createId: () => `id-${String(++nextId).padStart(3, "0")}`,
      });
      const host = createWorkflowEngineHost!({
        engine,
        token,
        now,
        onError: (error) => errors.push(error),
      });
      const server = await host.listen({ port: 0 });
      let closed = false;
      const httpFetch = vi.fn((input: string, init?: RequestInit) => fetch(input, init));
      const triggers = createWorkflowEngineHttpTriggerHost({
        baseUrl: server.url,
        token,
        label: "Local Workflow Engine",
        compile: (document) => compileWorkflowEditorDocument(document as never),
      });
      const results = createWorkflowEngineHttpResultsHost({
        baseUrl: server.url,
        token,
        fetch: httpFetch,
      });
      const deliver = async (path: string) => {
        const response = await fetch(`${server.url}/v1/webhooks${path}`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: "{}",
        });
        expect(response.status).toBe(202);
        const { runs } = (await response.json()) as { runs: Array<{ runId: string }> };
        expect(runs).toHaveLength(1);
        const runId = runs[0]!.runId;
        await waitFor(async () => expect((await results.results(runId)).state).toBe("succeeded"));
        return runId;
      };

      try {
        // 1. Activate the data pipeline (with its input profile) and the media workflow.
        await triggers.activate({
          document: salesDataset,
          documentId: "sales",
          deployment: createWorkflowEditorTriggerDeployment(salesDataset, {
            inputProfiles: [{ id: "daily", name: "Daily", values: { exportDate: "2026-12-12" } }],
          }),
        });
        await triggers.activate({
          document: productVariant,
          documentId: "media",
          deployment: createWorkflowEditorTriggerDeployment(productVariant),
        });

        // 2. A webhook delivery runs the pipeline through the runner; the editor shows typed values.
        const salesRun = await deliver("/hooks/sales");
        expect(executed).toEqual([{ kind: "data.load", inputs: { exportDate: "2026-12-12" } }]);
        const salesResults = await results.results(salesRun);
        expect(salesResults).toMatchObject({
          workflowId: "sales",
          workflowVersion: 1,
          evidence: "real",
          mode: "historical",
          outputs: { records, count: 2 },
          artifacts: [],
        });
        const onSalesChange = vi.fn();
        render(
          <WorkflowWorkbench
            document={salesDataset}
            execution={await results.snapshot(salesRun)}
            artifactAccess={results.artifactAccess()}
            onDocumentChange={onSalesChange}
          />,
        );
        showInspector();
        const sales = outputsRegion();
        expect(sales.textContent).toContain("Results reported by the connected host.");
        expect(within(sales).getByLabelText("Output Records").textContent).toContain(
          "SalesRecord[]",
        );
        const recordsResult = within(sales).getByLabelText("Result Records");
        expect(recordsResult.dataset.typeCheck).toBe("match");
        expect(recordsResult.textContent).toContain('"region": "north"');
        expect(recordsResult.textContent).toContain('"amountCents": 7550');
        expect(within(sales).getByLabelText("Result Count").textContent).toContain("2");
        expect(onSalesChange).not.toHaveBeenCalled();
        reset();

        // 3. The media run retains the bytes host-side; its results carry a reference only.
        const mediaRun = await deliver("/hooks/media");
        const mediaResults = await results.results(mediaRun);
        const variant = mediaResults.outputs.variant as WorkflowExecutionArtifact;
        expect(mediaResults.artifacts).toEqual([variant]);
        expect(variant).toMatchObject({
          kind: "artifact",
          mediaType: "image/png",
          byteLength: variantBytes.byteLength,
          sha256: await sha256(variantBytes),
          name: "variant.png",
          provenance: {
            runId: mediaRun,
            nodeId: "generate",
            portId: "image",
            attempt: 1,
            workflowId: "media",
            workflowVersion: 1,
          },
        });
        expect(variant.provenance.workflowDigest).toMatch(/\S/u);
        expect(variant.provenance.simulated).toBeUndefined();
        expect(JSON.stringify(mediaResults)).not.toContain('"0":137');

        // 4. In the editor: file metadata and provenance, then a download of the exact bytes.
        const mediaStore = memoryStorage();
        const mediaLibrary = createWorkflowEditorLibrary({
          documents: [
            createWorkflowEditorEntry({ id: "media", name: "Media", document: productVariant }),
          ],
        });
        const mediaEditor = render(
          <WorkflowEditor initialLibrary={mediaLibrary} storage={mediaStore.storage} />,
        );
        await waitFor(() => expect(mediaStore.storage.saveLibrary).toHaveBeenCalled());
        const designBefore = structuredClone(designOf(mediaStore.saved));
        mediaEditor.rerender(
          <WorkflowEditor
            initialLibrary={mediaLibrary}
            storage={mediaStore.storage}
            execution={await results.snapshot(mediaRun)}
            artifactAccess={results.artifactAccess(await results.listArtifacts())}
          />,
        );
        showInspector();
        const file = within(outputsRegion()).getByLabelText("Result Variant");
        expect(file.dataset.outputKind).toBe("artifact");
        expect(file.dataset.typeCheck).toBe("match");
        for (const text of [
          "Uint8Array",
          "variant.png",
          "image/png",
          "20 B",
          variant.sha256!,
          "Generate variant · image · attempt 1",
          mediaRun,
          "media v1",
        ]) {
          expect(file.textContent).toContain(text);
        }
        expect(within(outputsRegion()).getByLabelText("Result Caption").textContent).toContain(
          "Studio lighting variant",
        );
        httpFetch.mockClear();
        await act(async () => {
          fireEvent.click(within(file).getByRole("button", { name: "Download variant.png" }));
        });
        await waitFor(() =>
          expect(within(file).getByRole("status").textContent).toBe("Downloaded variant.png."),
        );
        expect(httpFetch.mock.calls.map(([url]) => url)).toEqual([
          `${server.url}/v1/artifacts/${variant.artifactId}`,
        ]);
        expect(downloads).toHaveLength(1);
        expect(downloads[0]?.type).toBe("image/png");
        expect(await blobBytes(downloads[0]!)).toEqual(variantBytes);
        // Results never become design changes or history.
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(designOf(mediaStore.saved)).toEqual(designBefore);
        expect(mediaStore.saved?.documents[0]?.document).toEqual(productVariant);
        reset();

        // 5. Reuse: choose the retained image as the typed input of a compatible workflow, save it as
        // a profile, bind the profile to a trigger, activate and run it through the host.
        const thumbStore = memoryStorage();
        const thumbLibrary = createWorkflowEditorLibrary({
          documents: [
            createWorkflowEditorEntry({ id: "thumbnail", name: "Thumbnail", document: thumbnail }),
          ],
        });
        const retained = await results.listArtifacts();
        expect(retained).toEqual([variant]);
        const thumbEditor = render(
          <WorkflowEditor
            initialLibrary={thumbLibrary}
            storage={thumbStore.storage}
            triggerActivation={triggers}
            artifactAccess={results.artifactAccess(retained)}
          />,
        );
        await waitFor(() => expect(thumbStore.storage.saveLibrary).toHaveBeenCalled());
        showInspector();
        const choose = within(inputsRegion()).getByLabelText("Use artifact for Source");
        expect(
          within(choose).getByRole("option", { name: /variant\.png · image\/png/u }),
        ).toHaveProperty("disabled", false);
        fireEvent.change(choose, { target: { value: variant.artifactId } });
        fireEvent.change(within(inputsRegion()).getByLabelText("Profile name"), {
          target: { value: "Studio variant" },
        });
        fireEvent.click(within(inputsRegion()).getByRole("button", { name: "Save profile" }));
        await waitFor(() =>
          expect(thumbStore.saved?.documents[0]?.inputProfiles).toEqual([
            expect.objectContaining({ name: "Studio variant", values: { source: variant } }),
          ]),
        );
        const profileId = thumbStore.saved!.documents[0]!.inputProfiles![0]!.id;
        fireEvent.click(screen.getByRole("button", { name: "Add trigger" }));
        fireEvent.change(screen.getByLabelText("Trigger 1 type"), { target: { value: "webhook" } });
        fireEvent.change(screen.getByLabelText("Trigger 1 path"), {
          target: { value: "/hooks/thumbnail" },
        });
        fireEvent.change(screen.getByLabelText("Trigger 1 input profile"), {
          target: { value: profileId },
        });
        fireEvent.click(screen.getByRole("button", { name: "Apply triggers" }));
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: "Activate triggers" }));
        });
        await waitFor(() => expect(screen.getByText("Triggers activated.")).toBeTruthy());

        const thumbRun = await deliver("/hooks/thumbnail");
        // The runner received the original bytes for the reference the editor chose.
        expect(executed.at(-1)).toEqual({
          kind: "media.thumbnail",
          inputs: { source: variantBytes },
        });
        const thumbResults = await results.results(thumbRun);
        const produced = thumbResults.outputs.thumbnail as WorkflowExecutionArtifact;
        expect(produced).toMatchObject({
          mediaType: "image/png",
          byteLength: 8,
          sha256: await sha256(variantBytes.slice(0, 8)),
          provenance: {
            runId: thumbRun,
            nodeId: "shrink",
            portId: "thumbnail",
            workflowId: "thumbnail",
          },
        });
        thumbEditor.rerender(
          <WorkflowEditor
            initialLibrary={thumbLibrary}
            storage={thumbStore.storage}
            triggerActivation={triggers}
            execution={await results.snapshot(thumbRun)}
            artifactAccess={results.artifactAccess(await results.listArtifacts())}
          />,
        );
        const thumb = within(outputsRegion()).getByLabelText("Result Thumbnail");
        expect(thumb.textContent).toContain(thumbRun);
        expect(thumb.textContent).toContain("Shrink · thumbnail · attempt 1");
        await act(async () => {
          fireEvent.click(within(thumb).getByRole("button", { name: `Download ${produced.name}` }));
        });
        await waitFor(() => expect(downloads).toHaveLength(1));
        expect(await blobBytes(downloads[0]!)).toEqual(variantBytes.slice(0, 8));
        expect(thumbStore.saved?.documents[0]?.document.nodes).toEqual(thumbnail.nodes);
        expect(thumbStore.saved?.documents[0]?.document.edges).toEqual(thumbnail.edges);
        reset();

        // 6. An audio workflow cannot take the image: the choice is disabled and validation says why.
        render(
          <WorkflowWorkbench
            document={transcribe}
            artifactAccess={results.artifactAccess(await results.listArtifacts())}
            inputProfiles={{ profiles: [], onChange: vi.fn(), onRun: vi.fn() }}
            onDocumentChange={vi.fn()}
          />,
        );
        showInspector();
        const audioChoice = within(inputsRegion()).getByLabelText("Use artifact for Audio");
        expect(
          within(audioChoice).getByRole("option", { name: /variant\.png.*\(incompatible\)/u }),
        ).toHaveProperty("disabled", true);
        expect(validateWorkflowEditorInputValues(transcribe, { audio: variant })).toEqual([
          expect.objectContaining({
            code: "invalid-input-type",
            message: 'Input "Audio": Artifact media type image/png does not match audio/*.',
          }),
        ]);
        reset();

        // 7. Host gone: the editor says the download failed instead of producing a file.
        const lastSnapshot = await results.snapshot(mediaRun);
        const access = results.artifactAccess(await results.listArtifacts());
        await server.close();
        closed = true;
        render(
          <WorkflowWorkbench
            document={productVariant}
            execution={lastSnapshot}
            artifactAccess={access}
            onDocumentChange={vi.fn()}
          />,
        );
        showInspector();
        const offline = within(outputsRegion()).getByLabelText("Result Variant");
        await act(async () => {
          fireEvent.click(within(offline).getByRole("button", { name: "Download variant.png" }));
        });
        await waitFor(() =>
          expect(within(offline).getByRole("alert").textContent).toContain(
            `The Workflow Engine host at ${server.url} is not reachable`,
          ),
        );
        expect(downloads).toEqual([]);
        await expect(results.snapshot(mediaRun)).rejects.toThrow("is not reachable");
        reset();

        // Without a host the editor claims no run and offers no file.
        render(<WorkflowWorkbench document={productVariant} onDocumentChange={vi.fn()} />);
        showInspector();
        expect(outputsRegion().textContent).toContain("No run results.");
        expect(within(outputsRegion()).queryAllByRole("button", { name: /^Download/u })).toEqual(
          [],
        );

        expect(errors).toEqual([]);
      } finally {
        if (!closed) await server.close();
      }
    });
  },
);
