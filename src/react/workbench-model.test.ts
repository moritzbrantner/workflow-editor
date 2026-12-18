import { describe, expect, it } from "vitest";

import { isWorkflowWorkbenchNodeMove } from "./workbench-model";

const port = (id: string) => ({ id, label: id, type: { kind: "string" } });
const shownNode = () => ({
  id: "tidy",
  x: 60,
  y: 140,
  inputs: [port("text")],
  outputs: [port("text")],
  onToggle: noop,
});
function noop() {}

describe("isWorkflowWorkbenchNodeMove", () => {
  it("is a move when only positions change", () => {
    const shown = [shownNode()];
    expect(isWorkflowWorkbenchNodeMove(shown, [{ ...shown[0]!, x: 90, y: 20 }])).toBe(true);
  });

  // #316: a drag frame built from the render before carries port lists the next render re-derived.
  it("is a move when a frame carries equal port lists from an earlier render", () => {
    const shown = [shownNode()];
    const earlierRender = shownNode();
    expect(isWorkflowWorkbenchNodeMove(shown, [{ ...earlierRender, x: 90, y: 20 }])).toBe(true);
  });

  it("is no move when a node is removed, added or otherwise changed", () => {
    const shown = [shownNode()];
    expect(isWorkflowWorkbenchNodeMove(shown, [])).toBe(false);
    expect(isWorkflowWorkbenchNodeMove(shown, [shown[0]!, { ...shownNode(), id: "other" }])).toBe(
      false,
    );
    expect(isWorkflowWorkbenchNodeMove(shown, [{ ...shown[0]!, minimized: true }])).toBe(false);
    expect(
      isWorkflowWorkbenchNodeMove(shown, [{ ...shown[0]!, outputs: [port("text"), port("more")] }]),
    ).toBe(false);
    expect(
      isWorkflowWorkbenchNodeMove(shown, [
        { ...shown[0]!, inputs: [{ ...port("text"), type: { kind: "number" } }] },
      ]),
    ).toBe(false);
    expect(isWorkflowWorkbenchNodeMove(shown, [{ ...shown[0]!, onToggle: () => {} }])).toBe(false);
  });
});
