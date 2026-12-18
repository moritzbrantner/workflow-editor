import {
  graphCanvasDefaultSurfaceGestures,
  type GraphCanvasSurfaceGestures,
} from "@moritzbrantner/graph-editor/react";

/**
 * The workflow canvas input profile (#254): which physical input on the empty canvas starts which
 * generic gesture. GraphCanvas owns every gesture (pan, zoom, marquee, wire-tie stroke, empty-click
 * clearing, pointer capture and touch); the workbench only chooses the inputs, as plain data.
 *
 * - wheel: Ctrl+wheel zooms continuously around the pointer; otherwise Shift+wheel pans vertically
 *   and any other wheel pans horizontally. Cmd+wheel pans like a plain wheel (graph-editor's
 *   built-in mapping zooms on it), so it has its own rule.
 * - drag: graph-editor's built-in mapping. Alt draws a tie stroke where the canvas edits wire ties,
 *   Shift, Ctrl or Cmd draws a marquee and a plain drag pans.
 *
 * The wheel mapping is an intentional input-profile difference from the Graph Editor workbench.
 * A host with an input profile replaces it through `WorkflowWorkbenchProps.surfaceGestures`, for
 * example derived from `@moritzbrantner/input-bindings` with graph-editor's
 * `getGraphCanvasSurfaceGesturesFromBindings`.
 */
export const workflowEditorCanvasSurfaceGestures: Readonly<Required<GraphCanvasSurfaceGestures>> = {
  wheel: [
    { modifiers: { ctrl: true }, action: "zoom" },
    { modifiers: { shift: true }, action: "pan-y" },
    { modifiers: { meta: true }, action: "pan-x" },
    { action: "pan-x" },
  ],
  drag: graphCanvasDefaultSurfaceGestures.drag,
  wheelZoom: "continuous",
};

/**
 * The surface gestures the workbench passes to GraphCanvas: a host's mapping, with every field it
 * omits taken from `workflowEditorCanvasSurfaceGestures`.
 */
export function resolveWorkflowEditorCanvasSurfaceGestures(
  surfaceGestures: GraphCanvasSurfaceGestures | undefined,
): GraphCanvasSurfaceGestures {
  return surfaceGestures
    ? { ...workflowEditorCanvasSurfaceGestures, ...withoutUndefined(surfaceGestures) }
    : workflowEditorCanvasSurfaceGestures;
}

function withoutUndefined(gestures: GraphCanvasSurfaceGestures): GraphCanvasSurfaceGestures {
  return Object.fromEntries(
    Object.entries(gestures).filter(([, value]) => value !== undefined),
  ) as GraphCanvasSurfaceGestures;
}
