import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { videoCorpusDocument } from "../../examples/workbench/src/reference-examples";
import { compileWorkflowEditorDocument } from "../compiler";
import type { WorkflowEditorDocument } from "../core";
import { useWorkflowWorkbenchController } from "./workbench-controller";

// The headless controller and `WorkflowWorkbench` share one notes path (#306); the canvas
// gestures are covered by the browser acceptance (graph-editor-adoption.e2e.spec.ts).

function useHost(options: { iterationBody?: boolean; readOnly?: boolean } = {}) {
  const [document, setDocument] = useState<WorkflowEditorDocument>(videoCorpusDocument);
  const controller = useWorkflowWorkbenchController({
    document,
    selectedNodeIds: ["transcribe"],
    onDocumentChange: setDocument,
    ...(options.readOnly ? { readOnly: true } : {}),
    ...(options.iterationBody
      ? {
          iterationBody: {
            node: document.nodes[0]!,
            diagnostics: [],
          } as never,
        }
      : {}),
  });
  return { controller, document };
}

describe("workflow workbench notes", () => {
  it("adds a note beside the selected node as one undo step and opens its editor", () => {
    const { result } = renderHook(() => useHost());
    expect(result.current.controller.annotations).toMatchObject({ enabled: true, editable: true });
    expect(result.current.controller.graph.view.annotationsEnabled).toBe(true);
    expect(result.current.controller.graph.commands).toContainEqual(
      expect.objectContaining({ id: "add-note", disabled: false }),
    );

    act(() => result.current.controller.graph.actions.runCommand("add-note"));
    const [note] = result.current.document.annotations ?? [];
    expect(note).toMatchObject({ attachedTo: { type: "node", id: "transcribe" }, text: "" });
    expect(result.current.controller.annotations.editingAnnotationId).toBe(note?.id);
    expect(result.current.controller.graph.view.editingAnnotationId).toBe(note?.id);
    expect(result.current.document.nodes).toEqual(videoCorpusDocument().nodes);
    expect(compileWorkflowEditorDocument(result.current.document)).toEqual(
      compileWorkflowEditorDocument(videoCorpusDocument()),
    );

    act(() =>
      result.current.controller.annotations.changeAnnotations({
        type: "edit",
        annotationId: note!.id,
        text: "Batch by language",
      }),
    );
    expect(result.current.document.annotations?.[0]?.text).toBe("Batch by language");

    act(() => result.current.controller.graph.actions.undo());
    expect(result.current.document.annotations?.[0]?.text).toBe("");
    act(() => result.current.controller.graph.actions.undo());
    expect(result.current.document.annotations).toBeUndefined();
    // The note whose editor was open is gone, so no editor stays open.
    expect(result.current.controller.annotations.editingAnnotationId).toBeNull();
  });

  it("offers no note edits read-only and no notes in iteration body views", () => {
    const readOnly = renderHook(() => useHost({ readOnly: true }));
    expect(readOnly.result.current.controller.annotations).toMatchObject({
      enabled: true,
      editable: false,
    });
    expect(readOnly.result.current.controller.graph.commands).toContainEqual(
      expect.objectContaining({ id: "add-note", disabled: true }),
    );
    act(() => readOnly.result.current.controller.annotations.addNote());
    expect(readOnly.result.current.document.annotations).toBeUndefined();

    const body = renderHook(() => useHost({ iterationBody: true }));
    expect(body.result.current.controller.annotations.enabled).toBe(false);
    expect(body.result.current.controller.graph.view.annotationsEnabled).toBe(false);
    expect(
      body.result.current.controller.graph.commands.some((command) => command.id === "add-note"),
    ).toBe(false);
  });
});
