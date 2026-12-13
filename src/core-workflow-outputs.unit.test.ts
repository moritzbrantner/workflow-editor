// @vitest-environment node
import { createHash } from "node:crypto";

import { describe, expect, test } from "vitest";

import {
  addWorkflowEditorOutput,
  defaultWorkflowEditorNodeTemplates,
  getWorkflowEditorOutputDeclarations,
  getWorkflowEditorOutputResults,
  isWorkflowExecutionArtifact,
  normalizeWorkflowEditorDocument,
  readWorkflowExecutionArtifact,
  removeWorkflowEditorOutput,
  validateWorkflowEditorInputValues,
  validateWorkflowEditorOutputDraft,
  type WorkflowEditorDocument,
  type WorkflowExecutionArtifact,
} from "@moritzbrantner/workflow-editor";
import { compileWorkflowEditorDocument } from "./compiler";
import {
  dataPipelineDocument,
  mediaPipelineDocument,
} from "../examples/workbench/src/reference-examples";

const ts = (source: string) => ({ kind: "typescript" as const, source });

const results: WorkflowEditorDocument = normalizeWorkflowEditorDocument({
  typeDeclarations: [
    "type Row = { region: string; amountCents: number };",
    'type ImageRef = { kind: "artifact"; artifactId: string; mediaType: `image/${string}` };',
  ].join("\n"),
  nodes: [
    {
      id: "end",
      label: "Results",
      kind: "control.end",
      x: 0,
      y: 0,
      inputs: [
        { id: "rows", label: "Rows", type: ts("Row[]") },
        { id: "note", label: "Note", type: ts("string"), optional: true },
        {
          id: "preview",
          label: "Preview",
          type: ts("ImageRef"),
          payload: { mode: "buffered", mediaType: "image/png" },
        },
        {
          id: "original",
          label: "Original",
          type: ts("Uint8Array"),
          payload: { mode: "buffered", mediaType: "image/*" },
        },
        { id: "audio", label: "Audio", type: ts("Uint8Array") },
        { id: "live", label: "Live", type: ts("string") },
      ],
    },
  ],
  edges: [],
}).document;

const bytes = new TextEncoder().encode("\u0089PNG fixture bytes");
const sha256 = createHash("sha256").update(bytes).digest("hex");
const png: WorkflowExecutionArtifact = {
  kind: "artifact",
  artifactId: "art-1",
  name: "variant.png",
  mediaType: "image/png",
  byteLength: bytes.byteLength,
  sha256,
  provenance: { runId: "run-1", nodeId: "generate", portId: "image", attempt: 1 },
};

describe("typed workflow outputs (#102)", () => {
  test("declares outputs as End node input ports, as the example documents do", () => {
    expect(
      getWorkflowEditorOutputDeclarations(dataPipelineDocument()).map((output) => [
        output.id,
        output.type,
      ]),
    ).toEqual([
      ["records", ts("SalesRecord[]")],
      ["valid", { kind: "boolean" }],
    ]);
    const [variant] = getWorkflowEditorOutputDeclarations(mediaPipelineDocument());
    expect(variant).toMatchObject({
      id: "variant",
      nodeId: "result",
      payload: { mode: "buffered", mediaType: "image/webp" },
    });
    // Output identity, type and media metadata survive compilation on the End node's ports.
    const compiled = compileWorkflowEditorDocument(mediaPipelineDocument());
    expect(compiled.nodes.find((node) => node.id === "result")?.inputs).toEqual([
      {
        id: "variant",
        type: ts("PublishedImage"),
        payload: { mode: "buffered", mediaType: "image/webp" },
      },
    ]);
  });

  test("classifies values, artifacts, bytes and streams and checks them with the type checker", () => {
    const outputs = {
      rows: [{ region: "north", amountCents: 1200 }],
      preview: png,
      original: { ...png, artifactId: "art-2" },
      audio: { ...png, artifactId: "art-3", mediaType: "audio/wav" },
      live: { payload: "stream" },
      extra: 1,
    };
    const byId = Object.fromEntries(
      getWorkflowEditorOutputResults(results, outputs).map((result) => [result.id, result]),
    );
    expect(byId.rows).toMatchObject({ kind: "value", typeCheck: "match" });
    expect(byId.rows?.diagnostic).toBeUndefined();
    expect(byId.note).toMatchObject({ kind: "missing", typeCheck: "unchecked" });
    expect(byId.note?.diagnostic).toBeUndefined();
    // A reference-typed output accepts the reference; a bytes-typed one accepts the bytes it names.
    expect(byId.preview).toMatchObject({ kind: "artifact", typeCheck: "match" });
    expect(byId.original).toMatchObject({ kind: "artifact", typeCheck: "match" });
    expect(byId.audio).toMatchObject({ kind: "artifact", typeCheck: "match" });
    expect(byId.live).toMatchObject({ kind: "stream" });
    expect(byId.extra).toMatchObject({
      kind: "value",
      diagnostic: "Not a declared output of this workflow.",
    });

    const wrong = Object.fromEntries(
      getWorkflowEditorOutputResults(results, {
        rows: [{ region: "north", amountCents: "12" }],
        preview: { ...png, mediaType: "image/jpeg" },
        original: { ...png, mediaType: "audio/wav" },
        audio: new Uint8Array(4),
        live: { payload: "binary", byteLength: 9 },
      }).map((result) => [result.id, result]),
    );
    expect(wrong.rows).toMatchObject({
      typeCheck: "mismatch",
      diagnostic: "Value does not match type Row[].",
    });
    expect(wrong.preview).toMatchObject({
      typeCheck: "mismatch",
      diagnostic: "Artifact media type image/jpeg does not match image/png.",
    });
    expect(wrong.original?.diagnostic).toBe(
      "Artifact media type audio/wav does not match image/*.",
    );
    // Raw bytes and runner binary summaries are never shown or offered for download.
    expect(wrong.audio).toMatchObject({ kind: "bytes", byteLength: 4 });
    expect(wrong.audio).not.toHaveProperty("value");
    expect(wrong.live).toMatchObject({ kind: "bytes", byteLength: 9 });
    expect(wrong.note?.diagnostic).toBeUndefined();
    expect(getWorkflowEditorOutputResults(results, {}).find((r) => r.id === "rows")).toMatchObject({
      kind: "missing",
      diagnostic: "The run returned no value for this output.",
    });
  });

  test("reads the End node's entry of a run output keyed by terminal node (#107)", () => {
    // The data pipeline ends in an End node and a warehouse sink: Workflow Runner keys the output
    // of its several terminal nodes by node id.
    const pipeline = dataPipelineDocument() as WorkflowEditorDocument;
    const records = [{ region: "north", amountCents: 12050, currency: "EUR" }];
    const shown = getWorkflowEditorOutputResults(pipeline, {
      results: { records, valid: true },
      warehouse: {},
    });
    expect(shown.map((result) => [result.id, result.kind, result.typeCheck])).toEqual([
      ["records", "value", "match"],
      ["valid", "value", "match"],
    ]);
    expect(shown[0]).toMatchObject({ value: records });
    // An output keyed by output id is read as is, even when an id happens to be a node id.
    expect(
      getWorkflowEditorOutputResults(pipeline, { records, valid: false }).map((r) => r.id),
    ).toEqual(["records", "valid"]);
  });

  test("recognizes only well-formed artifact references", () => {
    expect(isWorkflowExecutionArtifact(png)).toBe(true);
    expect(isWorkflowExecutionArtifact({ ...png, byteLength: -1 })).toBe(false);
    expect(isWorkflowExecutionArtifact({ ...png, artifactId: "" })).toBe(false);
    expect(isWorkflowExecutionArtifact({ ...png, provenance: undefined })).toBe(false);
    expect(isWorkflowExecutionArtifact({ payload: "binary", byteLength: 3 })).toBe(false);
  });

  test("an artifact is a typed input only where the input contract accepts it", () => {
    const consumer = normalizeWorkflowEditorDocument({
      nodes: [
        {
          id: "start",
          label: "Inputs",
          kind: "control.start",
          x: 0,
          y: 0,
          outputs: [
            {
              id: "image",
              label: "Image",
              type: ts("Uint8Array"),
              payload: { mode: "buffered", mediaType: "image/*" },
            },
            {
              id: "audio",
              label: "Audio",
              type: ts("Uint8Array"),
              optional: true,
              payload: { mode: "buffered", mediaType: "audio/*" },
            },
            { id: "count", label: "Count", type: ts("number"), optional: true },
          ],
        },
      ],
      edges: [],
    }).document;
    expect(validateWorkflowEditorInputValues(consumer, { image: png })).toEqual([]);
    expect(
      validateWorkflowEditorInputValues(consumer, { image: png, audio: png, count: png }),
    ).toEqual([
      {
        code: "invalid-input-type",
        inputId: "audio",
        message: 'Input "Audio": Artifact media type image/png does not match audio/*.',
        path: "values.audio",
      },
      {
        code: "invalid-input-type",
        inputId: "count",
        message: 'Input "Count": Artifact variant.png does not match type number.',
        path: "values.count",
      },
    ]);
  });

  test("authors and removes named outputs on the End node", () => {
    const end = defaultWorkflowEditorNodeTemplates.find((item) => item.kind === "control.end")!;
    const blank = normalizeWorkflowEditorDocument({ nodes: [], edges: [] }).document;
    expect(validateWorkflowEditorOutputDraft(blank, { id: "total", type: ts("number") })).toBe(
      "Add an End node to declare workflow outputs.",
    );
    const document = normalizeWorkflowEditorDocument({
      typeDeclarations: "type Total = { cents: number };",
      nodes: [{ ...end, id: "end", label: "End", x: 0, y: 0 }],
      edges: [],
    }).document;
    expect(validateWorkflowEditorOutputDraft(document, { id: "1st", type: ts("number") })).toMatch(
      /letters, digits/u,
    );
    expect(
      validateWorkflowEditorOutputDraft(document, { id: "total", type: ts("Missing") }),
    ).toMatch(/Missing/u);
    expect(
      validateWorkflowEditorOutputDraft(document, { id: "total", type: ts("Total") }),
    ).toBeUndefined();
    const added = addWorkflowEditorOutput(document, { id: "total", type: ts("Total") });
    // The unconnected placeholder `in` port gives way to the named output.
    expect(getWorkflowEditorOutputDeclarations(added).map((output) => output.id)).toEqual([
      "total",
    ]);
    expect(validateWorkflowEditorOutputDraft(added, { id: "total", type: ts("number") })).toBe(
      '"total" is already an output.',
    );
    expect(
      getWorkflowEditorOutputDeclarations(
        removeWorkflowEditorOutput(added, { id: "total", nodeId: "end" }),
      ),
    ).toEqual([]);
    expect(compileWorkflowEditorDocument(added).nodes[0]?.inputs).toEqual([
      { id: "total", type: ts("Total") },
    ]);
  });

  test("reads artifact bytes through the host and rejects bytes that do not match the record", async () => {
    const blob = await readWorkflowExecutionArtifact(() => bytes, png);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
    expect(blob.type).toBe("image/png");
    await expect(readWorkflowExecutionArtifact(() => bytes.slice(1), png)).rejects.toThrow(
      /returned 18 bytes/u,
    );
    const tampered = bytes.slice();
    tampered[0] = 0;
    await expect(readWorkflowExecutionArtifact(async () => tampered, png)).rejects.toThrow(
      /SHA-256 does not match/u,
    );
  });
});
