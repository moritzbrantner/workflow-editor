import { createGraphEditorNodeSearch } from "@moritzbrantner/graph-editor/core";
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
  changeWorkflowEditorAnnotations,
  createWorkflowEditorAnnotationOperation,
  createWorkflowEditorGroup,
  diffWorkflowEditorDocuments,
  moveWorkflowEditorNode,
  normalizeWorkflowEditorDocument,
  removeWorkflowEditorNode,
  removeWorkflowEditorSelection,
  ungroupWorkflowEditorGroup,
  updateWorkflowEditorNode,
  validateWorkflowEditorDocument,
  type WorkflowEditorAnnotation,
  type WorkflowEditorDocument,
} from "./core";
import { layoutWorkflowEditorDocument } from "./core-layout";
import {
  canUndoWorkflowEditorHistory,
  commitWorkflowEditorHistory,
  createWorkflowEditorHistory,
  undoWorkflowEditorHistory,
} from "./history";
import {
  buildWorkflowEditorDocumentFile,
  createWorkflowEditorEntry,
  createWorkflowEditorLibrary,
  createWorkflowEditorVersion,
  parseWorkflowEditorDocumentFile,
  parseWorkflowEditorLibrary,
  restoreWorkflowEditorVersion,
} from "./persistence";
import { planWorkflowEditorNote } from "./react/workbench-annotations";
import { alignWorkflowEditorSelection } from "./react/workbench-graph-view";
import { getWorkflowEditorRenderedNodeSize } from "./react-snap";

// Canvas notes on a typed Workflow Document (#306): graph-editor presentation metadata that never
// changes a node, a Connection, a typed port, validation or the compiled workflow.

const free: WorkflowEditorAnnotation = {
  id: "note",
  text: "Review the caption language\nbefore the next corpus run.",
  x: 40,
  y: -180,
  width: 240,
  height: 120,
};
const onTranscribe: WorkflowEditorAnnotation = {
  id: "note-2",
  text: "Whisper large, batched",
  x: 600,
  y: 0,
  width: 220,
  height: 120,
  attachedTo: { type: "node", id: "transcribe" },
};

function annotated(document: WorkflowEditorDocument = videoCorpusDocument()) {
  return [free, onTranscribe].reduce(
    (current, annotation) =>
      changeWorkflowEditorAnnotations(current, { type: "create", annotation }),
    document,
  );
}

describe("typed Workflow Document notes", () => {
  it("keeps nodes, edges and the compiled workflow identical with and without notes", () => {
    const plain = videoCorpusDocument();
    const withNotes = annotated(plain);
    expect(withNotes.annotations).toEqual([free, onTranscribe]);
    expect(withNotes.nodes).toBe(plain.nodes);
    expect(withNotes.edges).toBe(plain.edges);

    const edited = changeWorkflowEditorAnnotations(withNotes, {
      type: "edit",
      annotationId: "note",
      text: "Re-run with captions",
    });
    const compiled = compileWorkflowEditorDocument(plain);
    expect(compileWorkflowEditorDocument(withNotes)).toEqual(compiled);
    expect(compileWorkflowEditorDocument(edited)).toEqual(compiled);
    expect(JSON.stringify(compiled)).not.toContain("caption language");
    expect(JSON.stringify(compiled)).not.toContain("Whisper large");
    expect(validateWorkflowEditorDocument(withNotes)).toEqual(
      validateWorkflowEditorDocument(plain),
    );
  });

  it("lists note edits as presentation, never as semantic changes", () => {
    const plain = videoCorpusDocument();
    const withNotes = annotated(plain);
    const added = diffWorkflowEditorDocuments(plain, withNotes);
    expect(added.entries).toEqual([
      expect.objectContaining({
        entity: "annotation",
        change: "added",
        id: "note",
        label: "Review the caption language",
      }),
      expect.objectContaining({ entity: "annotation", change: "added", id: "note-2" }),
    ]);
    expect(added.summary).toEqual({ added: 0, removed: 0, changed: 0, moved: 0 });
    expect(added.changedNodeIds).toEqual([]);

    const moved = changeWorkflowEditorAnnotations(withNotes, {
      type: "move",
      annotationId: "note",
      x: 80,
      y: -200,
    });
    expect(diffWorkflowEditorDocuments(withNotes, moved).entries).toEqual([
      expect.objectContaining({ entity: "annotation", change: "moved", id: "note" }),
    ]);
    expect(diffWorkflowEditorDocuments(withNotes, moved, { positions: "ignore" }).entries).toEqual(
      [],
    );
    const reworded = changeWorkflowEditorAnnotations(withNotes, {
      type: "edit",
      annotationId: "note",
      text: "Done",
    });
    expect(
      diffWorkflowEditorDocuments(withNotes, reworded, { positions: "ignore" }).entries,
    ).toEqual([expect.objectContaining({ entity: "annotation", change: "changed", id: "note" })]);
  });

  it("survives normalization, export/import, library save/reload and saved versions", () => {
    const document = annotated();
    expect(normalizeWorkflowEditorDocument(document).document.annotations).toEqual(
      document.annotations,
    );

    const file = buildWorkflowEditorDocumentFile(document, { exportedAt: "2026-12-18T00:00:00Z" });
    const imported = parseWorkflowEditorDocumentFile(JSON.stringify(file));
    expect(imported.document.annotations).toEqual(document.annotations);
    expect(imported.document.nodes).toEqual(document.nodes);

    const entry = createWorkflowEditorVersion(
      createWorkflowEditorEntry({ id: videoCorpusExampleId, name: "Corpus", document }),
      { name: "With notes", createdAt: "2026-12-18T00:00:00Z" },
    );
    const library = createWorkflowEditorLibrary({ documents: [entry] });
    const reloaded = parseWorkflowEditorLibrary(JSON.stringify(library));
    expect(reloaded.status).toBe("loaded");
    const reloadedEntry = reloaded.status === "loaded" ? reloaded.library.documents[0] : undefined;
    expect(reloadedEntry?.document.annotations).toEqual(document.annotations);
    expect(reloadedEntry?.versions[0]?.document.annotations).toEqual(document.annotations);

    // A later edit without notes, then restoring the saved version, brings the notes back.
    const cleared = { ...reloadedEntry!, document: videoCorpusDocument() };
    const restored = restoreWorkflowEditorVersion(cleared, reloadedEntry!.versions[0]!.version);
    expect(restored.document.annotations).toEqual(document.annotations);
  });

  it("keeps a note and its text when its node or group goes, without the attachment", () => {
    const document = annotated();
    const { attachedTo: _target, ...detached } = onTranscribe;
    const afterRemove = removeWorkflowEditorNode(document, "transcribe").annotations;
    expect(afterRemove).toEqual([free, detached]);
    expect(afterRemove?.[1]).not.toHaveProperty("attachedTo");
    expect(
      removeWorkflowEditorSelection(document, { nodeIds: ["transcribe"], edgeIds: [] }).annotations,
    ).toEqual([free, detached]);

    const grouped = createWorkflowEditorGroup(document, ["video", "captions"], { id: "inputs" });
    const onGroup = changeWorkflowEditorAnnotations(grouped, {
      type: "attach",
      annotationId: "note",
      target: { type: "group", id: "inputs" },
    });
    expect(onGroup.annotations?.[0]?.attachedTo).toEqual({ type: "group", id: "inputs" });
    expect(ungroupWorkflowEditorGroup(onGroup, "inputs").annotations?.[0]).toEqual(free);
  });

  it("treats stale and malformed notes as warnings that normalization repairs", () => {
    const stale = {
      ...videoCorpusDocument(),
      annotations: [
        { ...free, attachedTo: { type: "node" as const, id: "gone" } },
        { ...onTranscribe, id: "note" },
        { id: "bad", text: 3, x: "left", y: 0, width: 10, height: 10 },
      ],
    } as unknown as WorkflowEditorDocument;
    const diagnostics = validateWorkflowEditorDocument(stale);
    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics.every((diagnostic) => diagnostic.severity === "warning")).toBe(true);
    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual(
      expect.arrayContaining([
        "missing-annotation-target",
        "duplicate-annotation-id",
        "invalid-annotation",
      ]),
    );
    expect(normalizeWorkflowEditorDocument(stale).document.annotations).toEqual([free]);
    expect(compileWorkflowEditorDocument(stale)).toEqual(
      compileWorkflowEditorDocument(videoCorpusDocument()),
    );
  });

  it("lets workflow mutations run on a document whose note names a removed node", () => {
    // graph-editor's strict mutations would reject the missing note target.
    const document = annotated();
    const withoutTranscribe = {
      ...document,
      nodes: document.nodes.filter((node) => node.id !== "transcribe"),
      edges: document.edges.filter(
        (edge) => edge.sourceNodeId !== "transcribe" && edge.targetNodeId !== "transcribe",
      ),
    };
    const renamed = updateWorkflowEditorNode(withoutTranscribe, "video", { label: "Source" });
    expect(renamed.annotations?.[1]).not.toHaveProperty("attachedTo");
    expect(renamed.annotations?.[1]?.text).toBe(onTranscribe.text);
  });

  it("is one undoable, redoable graph.annotation operation per edit", () => {
    let runtime = createGraphEditorRuntime({ initialDocument: videoCorpusDocument() });
    const operation = createWorkflowEditorAnnotationOperation({
      type: "create",
      annotation: free,
    });
    expect(operation.id).toBe("graph.annotation");
    runtime = applyGraphEditorOperation(runtime, operation);
    runtime = applyGraphEditorOperation(
      runtime,
      createWorkflowEditorAnnotationOperation({
        type: "resize",
        annotationId: "note",
        width: 320,
        height: 160,
      }),
    );
    expect(runtime.document.annotations).toEqual([{ ...free, width: 320, height: 160 }]);
    runtime = undoGraphEditorRuntime(runtime);
    expect(runtime.document.annotations).toEqual([free]);
    runtime = undoGraphEditorRuntime(runtime);
    expect(runtime.document.annotations).toBeUndefined();
    runtime = redoGraphEditorRuntime(runtime);
    expect(runtime.document.annotations).toEqual([free]);
    expect(runtime.document.nodes).toEqual(videoCorpusDocument().nodes);
  });

  it("records each note edit as one WorkflowEditor history step; a pan records none", () => {
    let history = createWorkflowEditorHistory(videoCorpusDocument());
    const commit = (document: WorkflowEditorDocument) => {
      history = commitWorkflowEditorHistory(history, document);
    };
    commit(changeWorkflowEditorAnnotations(history.present, { type: "create", annotation: free }));
    commit(
      changeWorkflowEditorAnnotations(history.present, {
        type: "move",
        annotationId: "note",
        x: 120,
        y: -160,
      }),
    );
    // A viewport-only change is view state (#305): no history entry.
    commit({ ...history.present, viewport: { x: 300, y: 200, zoom: 0.8 } });
    expect(history.past).toHaveLength(2);

    history = undoWorkflowEditorHistory(history);
    expect(history.present.annotations).toEqual([free]);
    expect(history.present.viewport).toEqual({ x: 300, y: 200, zoom: 0.8 });
    history = undoWorkflowEditorHistory(history);
    expect(history.present.annotations).toBeUndefined();
    expect(canUndoWorkflowEditorHistory(history)).toBe(false);
  });

  it("moves attached notes with their node on a move, arrange and align; free notes stay", () => {
    const document = annotated();
    const transcribe = document.nodes.find((node) => node.id === "transcribe")!;
    const moved = moveWorkflowEditorNode(document, "transcribe", {
      x: transcribe.x + 40,
      y: transcribe.y + 30,
    });
    expect(moved.annotations).toEqual([free, { ...onTranscribe, x: 640, y: 30 }]);

    const arranged = layoutWorkflowEditorDocument(document).document;
    const arrangedTranscribe = arranged.nodes.find((node) => node.id === "transcribe")!;
    expect(arranged.annotations?.[0]).toEqual(free);
    expect(arranged.annotations?.[1]).toMatchObject({
      x: onTranscribe.x + arrangedTranscribe.x - transcribe.x,
      y: onTranscribe.y + arrangedTranscribe.y - transcribe.y,
    });

    const aligned = alignWorkflowEditorSelection(document, "align-top", {
      nodeIds: ["transcribe", "extract-metadata"],
      edgeIds: [],
    });
    const alignedTranscribe = aligned.nodes.find((node) => node.id === "transcribe")!;
    expect(aligned.annotations?.[1]).toMatchObject({
      x: onTranscribe.x + alignedTranscribe.x - transcribe.x,
      y: onTranscribe.y + alignedTranscribe.y - transcribe.y,
    });
  });

  it("places a command note beside the primary selected node or group, else in view", () => {
    const document = videoCorpusDocument();
    const video = document.nodes.find((node) => node.id === "video")!;
    const beside = planWorkflowEditorNote(document, {
      nodeIds: ["video"],
      edgeIds: [],
      primary: { type: "node", id: "video" },
    });
    expect(beside.attachedTo).toEqual({ type: "node", id: "video" });
    expect(beside.x).toBeGreaterThan(video.x + getWorkflowEditorRenderedNodeSize(video).width);

    const grouped = createWorkflowEditorGroup(document, ["video", "captions"], { id: "inputs" });
    expect(
      planWorkflowEditorNote(grouped, {
        nodeIds: [],
        edgeIds: [],
        groupIds: ["inputs"],
        primary: { type: "group", id: "inputs" },
      }).attachedTo,
    ).toEqual({ type: "group", id: "inputs" });

    const inView = planWorkflowEditorNote(
      document,
      { nodeIds: [], edgeIds: [] },
      { visibleBounds: { x: 1000, y: 1000, width: 600, height: 400 } },
    );
    expect(inView).not.toHaveProperty("attachedTo");
    expect(inView.x + inView.width / 2).toBe(1300);
    expect(inView.y + inView.height / 2).toBe(1200);
  });

  it("finds notes by their text beside nodes, with the result kind", () => {
    const document = annotated();
    const search = createGraphEditorNodeSearch(document.nodes, {
      annotations: document.annotations,
    });
    const [result] = search.search("caption language").results;
    expect(result).toMatchObject({ kind: "annotation", nodeId: "note" });
    expect(search.search("Transcribe").results[0]).toMatchObject({ kind: "node" });
  });
});
