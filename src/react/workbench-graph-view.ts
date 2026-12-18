import { useRef, useState } from "react";
import {
  alignGraphEditorItems,
  getGraphEditorAlignItems,
  getGraphEditorAlignMinimumItems,
  graphEditorAlignModeLabels,
  graphEditorAlignModes,
  type GraphEditorAlignMode,
} from "@moritzbrantner/graph-editor";
import {
  foldGraphEditorSelectionIntoCollapsedGroups,
  getGraphEditorCollapsedGroupIdsForNodes,
  getGraphEditorCollapsedGroupMembership,
  getGraphEditorGroupCollapseTargets,
  setGraphEditorGroupsCollapsed,
  type GraphEditorDocument,
} from "@moritzbrantner/graph-editor/core";
import type {
  GraphCanvasDependencyTrace,
  GraphCanvasSemanticZoomOptions,
  GraphCanvasViewportControl,
  GraphWorkbenchAction,
} from "@moritzbrantner/graph-editor/react";

import {
  followWorkflowEditorAttachmentsToNodes,
  formatWorkflowEditorObjectConstructorExpression,
  type WorkflowEditorDocument,
  type WorkflowEditorPortType,
  type WorkflowEditorSelectionState,
} from "../core";
import {
  getWorkflowEditorNodeBodyHeight,
  getWorkflowEditorNodeWidth,
  type WorkflowEditorNodeLayoutDrafts,
} from "../core-node-layout";
import { toUiWorkflowBuilderNodes } from "./workflow-builder-adapters";
import { workflowEditorMaxZoom, workflowEditorMinZoom } from "./workbench-model";

/**
 * Workflow semantic zoom (graph-editor #160): nodes keep their geometry at every zoom and only
 * change how much they draw.
 *
 * - From `fullZoom` (0.65) a node shows its inline fields and bodies. Workflows are edited inline,
 *   and the reference workflows open at 0.7, so full detail reaches below graph-editor's 0.75
 *   default; with the 0.03 hysteresis, the toolbar's 0.1 steps (0.7, 0.6, 0.5) show one level each.
 * - From `labelsZoom` (0.6, the shared default) a node shows its header and typed ports: labels,
 *   type text and type colours, so connections can still be read and made.
 * - Below it, down to `workflowEditorMinZoom` (0.5), the overview keeps the node label legible and
 *   drops the ports, whose text would be smaller than about 7 screen pixels.
 */
export const workflowEditorSemanticZoom: Readonly<Required<GraphCanvasSemanticZoomOptions>> = {
  enabled: true,
  labelsZoom: 0.6,
  fullZoom: 0.65,
  hysteresis: 0.03,
};

type WorkflowGraphViewDocument = WorkflowEditorDocument<
  Record<string, unknown>,
  Record<string, unknown>
>;

function asGraphDocument<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
) {
  return document as unknown as GraphEditorDocument<TNodeData, TEdgeData, WorkflowEditorPortType>;
}

/** Nodes of selected groups count as the selection's nodes (a click on a member selects its group). */
function getWorkflowEditorSelectionNodeIds(
  document: Pick<WorkflowGraphViewDocument, "groups">,
  selection: WorkflowEditorSelectionState,
) {
  const groupIds = new Set(selection.groupIds ?? []);
  const nodeIds = new Set(selection.nodeIds);
  for (const group of document.groups ?? []) {
    if (groupIds.has(group.id)) group.nodeIds.forEach((nodeId) => nodeIds.add(nodeId));
  }
  return [...nodeIds];
}

/**
 * Collapses (`true`) or expands groups (graph-editor #162). Expanding removes the flag, so a
 * document that was collapsed and expanded again saves as before. Nodes, connections and ports
 * never change, so validation and compilation are the same either way.
 */
export function setWorkflowEditorGroupsCollapsed<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  groupIds: readonly string[],
  collapsed: boolean,
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  return setGraphEditorGroupsCollapsed(
    asGraphDocument(document),
    groupIds,
    collapsed,
  ) as unknown as WorkflowEditorDocument<TNodeData, TEdgeData>;
}

/** The selection with members of collapsed groups replaced by their group, as GraphCanvas folds it. */
export function foldWorkflowEditorSelectionIntoCollapsedGroups<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  selection: WorkflowEditorSelectionState,
): WorkflowEditorSelectionState {
  return foldGraphEditorSelectionIntoCollapsedGroups(
    selection,
    getGraphEditorCollapsedGroupMembership(asGraphDocument(document)),
  );
}

/**
 * Aligns or distributes the selection (graph-editor #217) on the geometry the canvas draws: the
 * workflow's node widths and body heights, a collapsed group by its card and an expanded group by
 * its frame. Only node positions change; wire ties whose whole bundle moved and attached notes
 * (#306) follow. Returns the same document when nothing would move.
 */
export function alignWorkflowEditorSelection<TNodeData, TEdgeData>(
  document: WorkflowEditorDocument<TNodeData, TEdgeData>,
  mode: GraphEditorAlignMode,
  selection: WorkflowEditorSelectionState,
  drafts: WorkflowEditorNodeLayoutDrafts = {},
): WorkflowEditorDocument<TNodeData, TEdgeData> {
  const nodeById = new Map(document.nodes.map((node) => [node.id, node] as const));
  const uiNodes = toUiWorkflowBuilderNodes(document.nodes, document.edges);
  const { document: aligned, changedNodeIds } = alignGraphEditorItems(
    { nodes: uiNodes, edges: [], groups: document.groups ?? [] },
    mode,
    {
      nodeIds: selection.nodeIds,
      groupIds: selection.groupIds ?? [],
      layoutOptions: {
        showPortColumnHeaders: false,
        nodeBodyHeight: (node) => getWorkflowEditorNodeBodyHeight(node, drafts),
        nodeWidth: (node) => {
          const workflowNode = node.id ? nodeById.get(node.id) : undefined;
          return getWorkflowEditorNodeWidth(
            node as unknown as Parameters<typeof getWorkflowEditorNodeWidth>[0],
            {
              ...drafts,
              objectConstructorExpression: () =>
                workflowNode
                  ? formatWorkflowEditorObjectConstructorExpression(workflowNode)
                  : undefined,
            },
          );
        },
      },
    },
  );
  if (changedNodeIds.length === 0) {
    return document;
  }
  const positionById = new Map(aligned.nodes.map((node) => [node.id, node] as const));
  return followWorkflowEditorAttachmentsToNodes(document, {
    ...document,
    nodes: document.nodes.map((node) => {
      const position = positionById.get(node.id);
      return position && (position.x !== node.x || position.y !== node.y)
        ? { ...node, x: position.x, y: position.y }
        : node;
    }),
  });
}

/** Whether `mode` has enough items in the selection to change anything (2 to align, 3 to distribute). */
export function canAlignWorkflowEditorSelection<TNodeData, TEdgeData>(
  document: Pick<WorkflowEditorDocument<TNodeData, TEdgeData>, "nodes" | "groups">,
  mode: GraphEditorAlignMode,
  selection: WorkflowEditorSelectionState,
) {
  return (
    getGraphEditorAlignItems(document as Parameters<typeof getGraphEditorAlignItems>[0], {
      nodeIds: selection.nodeIds,
      groupIds: selection.groupIds ?? [],
    }).length >= getGraphEditorAlignMinimumItems(mode)
  );
}

type WorkflowWorkbenchGraphViewRuntime<TNodeData, TEdgeData> = {
  commitDocument: (
    next: (
      latest: WorkflowEditorDocument<TNodeData, TEdgeData>,
    ) => WorkflowEditorDocument<TNodeData, TEdgeData>,
    options?: { selectionAfter?: WorkflowEditorSelectionState | null },
  ) => void;
  emitSelectionState: (
    selection: WorkflowEditorSelectionState,
    selectionDocument?: WorkflowEditorDocument<TNodeData, TEdgeData>,
  ) => void;
  getLatestDocument: () => WorkflowEditorDocument<TNodeData, TEdgeData>;
  latestSelectionRef: { readonly current: WorkflowEditorSelectionState };
};

/**
 * Find, trace, group collapse, align and the canvas's own zoom and Fit view, shared by
 * `WorkflowWorkbench` and `useWorkflowWorkbenchController`. graph-editor's `GraphCanvas` owns the
 * gestures and drawing (group frames and cards, the node finder, the trace bar and semantic zoom);
 * this only keeps the state the controller exposes and turns each change into one workflow
 * document step. Every action starts from the latest document and selection of the event (#302,
 * graph-editor #208), so a collapse, a selection and a viewport change reported together compose.
 */
export function useWorkflowWorkbenchGraphView<TNodeData, TEdgeData>({
  runtime,
  readOnly,
  layoutDrafts,
  fallbackFitView,
  fallbackSetZoom,
}: {
  runtime: WorkflowWorkbenchGraphViewRuntime<TNodeData, TEdgeData>;
  readOnly: boolean;
  /** Unsaved inline edits that change node sizes, so align measures what is drawn. */
  layoutDrafts?: WorkflowEditorNodeLayoutDrafts;
  /** Fit view without a mounted canvas (the headless controller). */
  fallbackFitView: () => void;
  /** Zoom without a mounted canvas. */
  fallbackSetZoom: (zoom: number) => void;
}) {
  const { commitDocument, emitSelectionState, getLatestDocument, latestSelectionRef } = runtime;
  const viewportControlRef = useRef<GraphCanvasViewportControl | null>(null);
  const [nodeFinderOpen, setNodeFinderOpen] = useState(false);
  const [dependencyTrace, setDependencyTrace] = useState<GraphCanvasDependencyTrace | null>(null);
  const latestTraceRef = useRef(dependencyTrace);
  latestTraceRef.current = dependencyTrace;
  const changeDependencyTrace = (trace: GraphCanvasDependencyTrace | null) => {
    latestTraceRef.current = trace;
    setDependencyTrace(trace);
  };

  const setGroupsCollapsed = (groupIds: readonly string[], collapsed: boolean) => {
    if (readOnly || groupIds.length === 0) return;
    const before = getLatestDocument();
    const next = setWorkflowEditorGroupsCollapsed(before, groupIds, collapsed);
    if (next === before) return;
    const selectionAfter = collapsed
      ? foldWorkflowEditorSelectionIntoCollapsedGroups(next, latestSelectionRef.current)
      : latestSelectionRef.current;
    commitDocument((latest) => setWorkflowEditorGroupsCollapsed(latest, groupIds, collapsed), {
      selectionAfter,
    });
  };
  const collapseTargets = (collapsed: boolean) =>
    getGraphEditorGroupCollapseTargets(getLatestDocument(), latestSelectionRef.current, collapsed);
  const collapseSelection = () => setGroupsCollapsed(collapseTargets(true), true);
  const expandSelection = () => setGroupsCollapsed(collapseTargets(false), false);

  const revealNodes = (nodeIds: readonly string[]) => {
    const document = getLatestDocument();
    const known = nodeIds.filter((nodeId) => document.nodes.some((node) => node.id === nodeId));
    if (known.length === 0) return;
    if (!readOnly) {
      setGroupsCollapsed(getGraphEditorCollapsedGroupIdsForNodes(document, known), false);
    }
    emitSelectionState({
      nodeIds: [...known],
      edgeIds: [],
      primary: { type: "node", id: known.at(-1)! },
    });
  };

  const alignSelection = (mode: GraphEditorAlignMode) => {
    if (readOnly) return;
    const before = getLatestDocument();
    const selection = latestSelectionRef.current;
    if (alignWorkflowEditorSelection(before, mode, selection, layoutDrafts) === before) return;
    commitDocument((latest) => alignWorkflowEditorSelection(latest, mode, selection, layoutDrafts));
  };

  const traceSelection = (direction: GraphCanvasDependencyTrace["direction"]) => {
    const nodeIds = getWorkflowEditorSelectionNodeIds(
      getLatestDocument(),
      latestSelectionRef.current,
    );
    if (nodeIds.length === 0) return;
    const current = latestTraceRef.current;
    const same =
      current?.direction === direction &&
      current.nodeIds.length === nodeIds.length &&
      current.nodeIds.every((nodeId) => nodeIds.includes(nodeId));
    changeDependencyTrace(same ? null : { nodeIds, direction });
  };

  const fitView = () => {
    if (viewportControlRef.current) viewportControlRef.current.fitView();
    else fallbackFitView();
  };
  const setZoom = (zoom: number) => {
    if (viewportControlRef.current) viewportControlRef.current.zoomTo(zoom);
    else fallbackSetZoom(zoom);
  };

  const selection = latestSelectionRef.current;
  const document = getLatestDocument();
  const hasSelectedNodes = getWorkflowEditorSelectionNodeIds(document, selection).length > 0;
  const commands: GraphWorkbenchAction[] = [
    { id: "find-node", label: "Find node", run: () => setNodeFinderOpen(true) },
    {
      id: "trace-upstream",
      label: "Trace upstream",
      disabled: !hasSelectedNodes,
      run: () => traceSelection("upstream"),
    },
    {
      id: "trace-downstream",
      label: "Trace downstream",
      disabled: !hasSelectedNodes,
      run: () => traceSelection("downstream"),
    },
    {
      id: "collapse-groups",
      label: "Collapse groups",
      disabled:
        readOnly || getGraphEditorGroupCollapseTargets(document, selection, true).length === 0,
      run: collapseSelection,
    },
    {
      id: "expand-groups",
      label: "Expand groups",
      disabled:
        readOnly || getGraphEditorGroupCollapseTargets(document, selection, false).length === 0,
      run: expandSelection,
    },
    ...graphEditorAlignModes.map((mode) => ({
      id: mode,
      label: graphEditorAlignModeLabels[mode],
      disabled: readOnly || !canAlignWorkflowEditorSelection(document, mode, selection),
      run: () => alignSelection(mode),
    })),
  ];

  /** Runs one of these commands; false when `commandId` is not one of them. */
  const runCommand = (commandId: string) => {
    if (commandId === "fit-view") {
      fitView();
      return true;
    }
    const command = commands.find((candidate) => candidate.id === commandId);
    if (!command) return false;
    if (!command.disabled) void command.run();
    return true;
  };

  return {
    commands,
    runCommand,
    view: {
      minZoom: workflowEditorMinZoom,
      maxZoom: workflowEditorMaxZoom,
      viewportControlRef,
      setZoom,
      nodeFinderOpen,
      setNodeFinderOpen,
      dependencyTrace,
      setDependencyTrace: changeDependencyTrace,
    },
    actions: {
      fitView,
      findNode: () => setNodeFinderOpen(true),
      traceSelection,
      clearDependencyTrace: () => changeDependencyTrace(null),
      collapseSelection,
      expandSelection,
      setGroupsCollapsed,
      revealNodes,
      alignSelection,
    },
    /** `GraphCanvas` props: the canvas draws groups, the finder, traces and detail levels. */
    canvasProps: {
      viewportControlRef,
      minZoom: workflowEditorMinZoom,
      maxZoom: workflowEditorMaxZoom,
      semanticZoom: workflowEditorSemanticZoom,
      nodeFinderOpen,
      onNodeFinderOpenChange: setNodeFinderOpen,
      dependencyTrace,
      onDependencyTraceChange: changeDependencyTrace,
      ...(readOnly
        ? {}
        : {
            onGroupCollapsedChange: (groupId: string, collapsed: boolean) =>
              setGroupsCollapsed([groupId], collapsed),
          }),
    },
  };
}

export type WorkflowWorkbenchGraphView = ReturnType<typeof useWorkflowWorkbenchGraphView>;
