import {
  getGraphCanvasSurfaceGesturesFromBindings,
  resolveGraphCanvasSurfaceDragAction,
  resolveGraphCanvasWheelAction,
  type GraphCanvasModifierState,
} from "@moritzbrantner/graph-editor/react";
import type { Binding } from "@moritzbrantner/input-bindings";
import { describe, expect, test } from "vitest";

import {
  resolveWorkflowEditorCanvasSurfaceGestures,
  workflowEditorCanvasSurfaceGestures,
} from "./canvas-surface-gestures";

const modifierStates: GraphCanvasModifierState[] = Array.from({ length: 16 }, (_, bits) => ({
  ctrl: Boolean(bits & 1),
  shift: Boolean(bits & 2),
  alt: Boolean(bits & 4),
  meta: Boolean(bits & 8),
}));
const everything = { pan: true, marquee: true, zoom: true, wireTie: true };
const label = (state: GraphCanvasModifierState) =>
  Object.entries(state)
    .filter(([, held]) => held)
    .map(([key]) => key)
    .join("+") || "plain";

describe("workflow canvas surface gestures (#254)", () => {
  // The removed workbench wheel handler: Ctrl zooms, otherwise Shift pans y and anything else x.
  test.each(modifierStates.map((state) => [label(state), state] as const))(
    "%s wheel keeps the workflow default",
    (_, state) => {
      const previous = state.ctrl ? "zoom" : state.shift ? "pan-y" : "pan-x";
      expect(
        resolveGraphCanvasWheelAction(workflowEditorCanvasSurfaceGestures, state, everything),
      ).toBe(previous);
    },
  );

  // The removed background-pan handler panned unless Shift, Ctrl or Cmd was held, which left the
  // press to GraphCanvas's marquee; Alt is GraphCanvas's tie stroke where ties are editable.
  test.each(modifierStates.map((state) => [label(state), state] as const))(
    "%s drag keeps the workflow default",
    (_, state) => {
      const marquee = state.shift || state.ctrl || state.meta;
      expect(
        resolveGraphCanvasSurfaceDragAction(workflowEditorCanvasSurfaceGestures, state, {
          ...everything,
          wireTie: false,
        }),
      ).toBe(marquee ? "marquee" : "pan");
      expect(
        resolveGraphCanvasSurfaceDragAction(workflowEditorCanvasSurfaceGestures, state, everything),
      ).toBe(state.alt ? "wire-tie" : marquee ? "marquee" : "pan");
    },
  );

  test("zooms continuously", () => {
    expect(workflowEditorCanvasSurfaceGestures.wheelZoom).toBe("continuous");
    expect(resolveWorkflowEditorCanvasSurfaceGestures(undefined)).toBe(
      workflowEditorCanvasSurfaceGestures,
    );
  });

  test("a host mapping from shared input bindings keeps the defaults it leaves out", () => {
    const bindings: Binding[] = [
      {
        id: "canvas.zoom.alt",
        action: "canvas.zoom",
        sequence: [{ device: "wheel", direction: "up", modifiers: { alt: true } }],
      },
      {
        id: "canvas.pan",
        action: "canvas.pan",
        sequence: [{ device: "wheel", direction: "down" }],
      },
    ];
    const { wheel } = getGraphCanvasSurfaceGesturesFromBindings(bindings, {
      "canvas.zoom": "zoom",
      "canvas.pan": "pan",
    });
    const gestures = resolveWorkflowEditorCanvasSurfaceGestures({ wheel, drag: undefined });
    const alt = { ctrl: false, shift: false, alt: true, meta: false };
    const plain = { ...alt, alt: false };
    const ctrl = { ...plain, ctrl: true };

    expect(resolveGraphCanvasWheelAction(gestures, alt, everything)).toBe("zoom");
    expect(resolveGraphCanvasWheelAction(gestures, plain, everything)).toBe("pan");
    // Exact-modifier bindings: an unbound combination is the browser's.
    expect(resolveGraphCanvasWheelAction(gestures, ctrl, everything)).toBe("none");
    expect(gestures.drag).toBe(workflowEditorCanvasSurfaceGestures.drag);
    expect(gestures.wheelZoom).toBe("continuous");
  });
});
