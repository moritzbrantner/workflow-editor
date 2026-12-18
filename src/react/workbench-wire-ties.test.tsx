import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { videoCorpusDocument } from "../../examples/workbench/src/reference-examples";
import type { WorkflowEditorDocument } from "../core";
import { useWorkflowWorkbenchController } from "./workbench-controller";

// The headless controller and `WorkflowWorkbench` share one wire-tie path (#168); the canvas
// gestures are covered by the Pages acceptance (wire-ties-pages.e2e.spec.ts).

const crossing = ["video:audio->transcribe:audio", "captions:captions->extract-metadata:captions"];

function useHost(options: { iterationBody?: boolean } = {}) {
  const [document, setDocument] = useState<WorkflowEditorDocument>(videoCorpusDocument);
  const controller = useWorkflowWorkbenchController({
    document,
    selectedEdgeIds: crossing,
    onDocumentChange: setDocument,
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

describe("workflow workbench wire ties", () => {
  it("ties and unties the selected Connections as one document edit each", () => {
    const { result } = renderHook(() => useHost());
    expect(result.current.controller.wireTies).toMatchObject({
      enabled: true,
      canTieSelection: true,
      canUntieSelection: false,
    });
    expect(result.current.controller.graph.commands).toContainEqual(
      expect.objectContaining({ id: "tie-edges", disabled: false }),
    );

    act(() => result.current.controller.graph.actions.runCommand("tie-edges"));
    const [tie] = result.current.document.wireTies ?? [];
    expect([...(tie?.edgeIds ?? [])].sort()).toEqual([...crossing].sort());
    expect(result.current.document.edges).toEqual(videoCorpusDocument().edges);
    expect(result.current.controller.wireTies.canUntieSelection).toBe(true);
    expect(result.current.controller.graph.history.canUndo).toBe(true);

    act(() => result.current.controller.wireTies.untieSelection());
    expect(result.current.document.wireTies).toBeUndefined();

    act(() => result.current.controller.graph.actions.undo());
    expect(result.current.document.wireTies?.[0]?.id).toBe(tie?.id);
  });

  it("switches the tie tool and keeps it off where ties are not offered", () => {
    const { result } = renderHook(() => useHost());
    act(() => result.current.controller.wireTies.setMode(true));
    expect(result.current.controller.wireTies.mode).toBe(true);
    expect(result.current.controller.graph.view.wireTieMode).toBe(true);

    const body = renderHook(() => useHost({ iterationBody: true }));
    expect(body.result.current.controller.wireTies).toMatchObject({
      enabled: false,
      canTieSelection: false,
    });
    expect(
      body.result.current.controller.graph.commands.some((command) => command.id === "tie-edges"),
    ).toBe(false);
  });
});
