import {
  applyGraphEditorOperation,
  createGraphEditorRuntime,
  redoGraphEditorRuntime,
  undoGraphEditorRuntime,
} from "@moritzbrantner/graph-editor/runtime";
import { describe, expect, it } from "vitest";

import {
  videoCorpusDocument,
  videoCorpusExampleId,
} from "../examples/workbench/src/reference-examples";
import { compileWorkflowEditorDocument } from "./compiler";
import {
  assertWorkflowEditorDocument,
  changeWorkflowEditorWireTies,
  connectWorkflowEditorNodes,
  createWorkflowEditorWireTieOperation,
  diffWorkflowEditorDocuments,
  normalizeWorkflowEditorDocument,
  removeWorkflowEditorEdge,
  removeWorkflowEditorNode,
  removeWorkflowEditorSelection,
  validateWorkflowEditorDocument,
  type WorkflowEditorDocument,
} from "./core";
import { layoutWorkflowEditorDocument } from "./core-layout";
import {
  buildWorkflowEditorDocumentFile,
  createWorkflowEditorEntry,
  createWorkflowEditorLibrary,
  parseWorkflowEditorDocumentFile,
  parseWorkflowEditorLibrary,
} from "./persistence";
import { planWorkflowEditorWireTieForEdges } from "./react/workbench-wire-ties";

// Wire ties on a typed Workflow Document (#168): layout metadata from graph-editor that never
// changes an edge, a typed port or the compiled workflow.

const crossing = ["video:audio->transcribe:audio", "captions:captions->extract-metadata:captions"];
const audioEdge = crossing[0]!;

function tied(document: WorkflowEditorDocument = videoCorpusDocument()) {
  return changeWorkflowEditorWireTies(document, {
    type: "create",
    tie: { id: "wire-tie", edgeIds: [...crossing], x: 300, y: 240 },
  });
}

describe("typed Workflow Document wire ties", () => {
  it("keeps edges, ports and the compiled workflow identical with and without ties", () => {
    const plain = videoCorpusDocument();
    const withTie = tied(plain);
    expect(withTie.wireTies).toEqual([{ id: "wire-tie", edgeIds: crossing, x: 300, y: 240 }]);
    expect(withTie.edges).toBe(plain.edges);
    expect(withTie.nodes).toBe(plain.nodes);

    const moved = changeWorkflowEditorWireTies(withTie, {
      type: "move",
      tieId: "wire-tie",
      x: 410,
      y: 200,
    });
    const compiled = compileWorkflowEditorDocument(plain);
    expect(compileWorkflowEditorDocument(withTie)).toEqual(compiled);
    expect(compileWorkflowEditorDocument(moved)).toEqual(compiled);
    expect(JSON.stringify(compiled)).not.toContain("wire-tie");
  });

  it("reports layout-only tie edits as no semantic change", () => {
    const plain = videoCorpusDocument();
    const withTie = tied(plain);
    const ignored = diffWorkflowEditorDocuments(plain, withTie, { positions: "ignore" });
    expect(ignored.entries).toEqual([]);
    const included = diffWorkflowEditorDocuments(plain, withTie);
    expect(included.entries).toEqual([
      expect.objectContaining({ entity: "wire-tie", change: "added", id: "wire-tie" }),
    ]);
    expect(included.summary).toMatchObject({ added: 0, removed: 0, changed: 0 });
    expect(included.changedEdgeIds).toEqual([]);
  });

  it("survives normalization, document file export/import and library save/reload", () => {
    const document = tied();
    expect(normalizeWorkflowEditorDocument(document).document.wireTies).toEqual(document.wireTies);

    const file = buildWorkflowEditorDocumentFile(document, { exportedAt: "2026-12-18T00:00:00Z" });
    const imported = parseWorkflowEditorDocumentFile(JSON.stringify(file));
    expect(imported.document.wireTies).toEqual(document.wireTies);
    expect(imported.document.edges).toEqual(document.edges);

    const library = createWorkflowEditorLibrary({
      documents: [
        createWorkflowEditorEntry({ id: videoCorpusExampleId, name: "Corpus", document }),
      ],
    });
    const reloaded = parseWorkflowEditorLibrary(JSON.stringify(library));
    expect(reloaded.status).toBe("loaded");
    expect(
      reloaded.status === "loaded" ? reloaded.library.documents[0]?.document.wireTies : null,
    ).toEqual(document.wireTies);
  });

  it("drops stale members when a Connection or node goes, and the tie once empty", () => {
    const document = tied();
    expect(removeWorkflowEditorEdge(document, audioEdge).wireTies).toEqual([
      { id: "wire-tie", edgeIds: [crossing[1]], x: 300, y: 240 },
    ]);
    expect(
      removeWorkflowEditorSelection(document, { nodeIds: [], edgeIds: crossing }).wireTies,
    ).toBeUndefined();
    expect(removeWorkflowEditorNode(document, "captions").wireTies).toEqual([
      { id: "wire-tie", edgeIds: [audioEdge], x: 300, y: 240 },
    ]);
  });

  it("treats a stale member as a warning that normalization repairs, malformed ties as errors", () => {
    const stale = {
      ...videoCorpusDocument(),
      wireTies: [{ id: "t", edgeIds: ["gone"], x: 0, y: 0 }],
    };
    expect(validateWorkflowEditorDocument(stale)).toEqual([
      expect.objectContaining({ code: "missing-wire-tie-edge", severity: "warning" }),
    ]);
    expect(normalizeWorkflowEditorDocument(stale).document.wireTies).toBeUndefined();

    const duplicate = {
      ...videoCorpusDocument(),
      wireTies: [
        { id: "a", edgeIds: [audioEdge], x: 0, y: 0 },
        { id: "b", edgeIds: [audioEdge], x: 0, y: 0 },
      ],
    };
    expect(() => assertWorkflowEditorDocument(duplicate)).toThrow();
  });

  it("lets workflow mutations run on a document whose tie still names a removed Connection", () => {
    // Splitting a tied Connection (#256) probes the document without that edge; graph-editor's
    // strict mutations would reject the stale member.
    const document = tied();
    const withoutAudio = { ...document, edges: document.edges.filter((e) => e.id !== audioEdge) };
    const reconnected = connectWorkflowEditorNodes(withoutAudio, {
      sourceNodeId: "video",
      sourcePortId: "audio",
      targetNodeId: "transcribe",
      targetPortId: "audio",
    });
    expect(reconnected.edges).toHaveLength(document.edges.length);
    expect(reconnected.wireTies).toEqual([
      { id: "wire-tie", edgeIds: [crossing[1]], x: 300, y: 240 },
    ]);
  });

  it("is one undoable, redoable graph.wire-tie operation per edit", () => {
    let runtime = createGraphEditorRuntime({ initialDocument: videoCorpusDocument() });
    const operation = createWorkflowEditorWireTieOperation({
      type: "create",
      tie: { id: "wire-tie", edgeIds: [...crossing], x: 300, y: 240 },
    });
    expect(operation.id).toBe("graph.wire-tie");
    runtime = applyGraphEditorOperation(runtime, operation);
    runtime = applyGraphEditorOperation(
      runtime,
      createWorkflowEditorWireTieOperation({ type: "move", tieId: "wire-tie", x: 320, y: 260 }),
    );
    expect(runtime.document.wireTies).toEqual([
      { id: "wire-tie", edgeIds: crossing, x: 320, y: 260 },
    ]);
    runtime = undoGraphEditorRuntime(runtime);
    expect(runtime.document.wireTies?.[0]).toMatchObject({ x: 300, y: 240 });
    runtime = undoGraphEditorRuntime(runtime);
    expect(runtime.document.wireTies).toBeUndefined();
    runtime = redoGraphEditorRuntime(runtime);
    expect(runtime.document.wireTies?.[0]).toMatchObject({ x: 300, y: 240 });
    expect(runtime.document.edges).toEqual(videoCorpusDocument().edges);
  });

  it("plans a command tie between the members' ports and extends an existing tie", () => {
    const plain = videoCorpusDocument();
    const create = planWorkflowEditorWireTieForEdges(plain, crossing);
    expect(create).toMatchObject({ type: "create", tie: { edgeIds: expect.any(Array) } });
    expect(create?.type === "create" ? [...create.tie.edgeIds].sort() : []).toEqual(
      [...crossing].sort(),
    );
    const extend = planWorkflowEditorWireTieForEdges(tied(plain), [
      ...crossing,
      "video:frames->similarity:frames",
    ]);
    expect(extend).toEqual({
      type: "extend",
      tieId: "wire-tie",
      edgeIds: ["video:frames->similarity:frames"],
    });
  });

  it("moves ties with arranged nodes", () => {
    const document = tied();
    const arranged = layoutWorkflowEditorDocument(document).document;
    expect(arranged.wireTies?.[0]?.edgeIds).toEqual(crossing);
    expect(arranged.edges).toEqual(document.edges);
  });
});
