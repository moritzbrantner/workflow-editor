import { useRef, type DragEvent as ReactDragEvent, type RefObject } from "react";
import type {
  GraphCanvasEdgeDrop,
  GraphCanvasEdgeDropInput,
  GraphCanvasEdgeDropItem,
} from "@moritzbrantner/graph-editor/react";
import type { WorkflowWorkbenchPaletteItem } from "./palette-model";
import {
  getWorkflowConnectionBridgeDropVerdict,
  getWorkflowEdgeBridgeRequest,
  withWorkflowConnectionBridgeNodePositions,
  type WorkflowConnectionBridgePlacement,
  type WorkflowConnectionBridgeSubject,
  type WorkflowWorkbenchConnectionBridges,
} from "./connection-bridge-model";
import { getWorkflowEditorPointFromClient } from "./workbench-dom";
import type { useWorkflowWorkbenchRuntime } from "./workbench-runtime";
import type { WorkflowConnectionBridgeOfferState } from "./connection-bridge-choices";

const workflowEditorPaletteDragType = "application/x-workflow-editor-node-template";

/** Palette templates dragged onto the canvas, and nodes or templates dropped on a connection. */
export function useWorkflowNodeDrops<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
>({
  addTemplateNode,
  cancelNodeSnap,
  connectionBridges,
  containerRef,
  nodeTemplates,
  offerChoices,
  readOnly,
  runtime: { commitDocument, document, documentContext },
}: {
  addTemplateNode: (
    template: WorkflowWorkbenchPaletteItem<TTemplateData>,
    position: { x: number; y: number },
  ) => void;
  cancelNodeSnap: () => void;
  connectionBridges: WorkflowWorkbenchConnectionBridges;
  containerRef: RefObject<HTMLDivElement | null>;
  nodeTemplates: ReadonlyArray<WorkflowWorkbenchPaletteItem<TTemplateData>>;
  offerChoices: (state: WorkflowConnectionBridgeOfferState) => void;
  readOnly: boolean;
  runtime: ReturnType<typeof useWorkflowWorkbenchRuntime<TNodeData, TEdgeData>>;
}) {
  const draggedTemplateRef = useRef<WorkflowWorkbenchPaletteItem<TTemplateData> | null>(null);

  const startTemplateDrag = (
    event: ReactDragEvent<HTMLElement>,
    template: WorkflowWorkbenchPaletteItem<TTemplateData>,
  ) => {
    if (readOnly) {
      event.preventDefault();
      return;
    }

    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData(workflowEditorPaletteDragType, template.id);
    event.dataTransfer.setData("text/plain", template.label);
    // Browsers expose only the payload type until the drop; an edge-drop preview needs the
    // template while it is dragged (#256).
    draggedTemplateRef.current = template;
    event.currentTarget.addEventListener(
      "dragend",
      () => {
        if (draggedTemplateRef.current === template) {
          draggedTemplateRef.current = null;
        }
      },
      { once: true },
    );
  };

  const templateFromDragEvent = (event: ReactDragEvent<HTMLElement>) => {
    const templateId = event.dataTransfer.getData(workflowEditorPaletteDragType);
    return templateId ? nodeTemplates.find((template) => template.id === templateId) : undefined;
  };

  const handleTemplateDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!readOnly && Array.from(event.dataTransfer.types).includes(workflowEditorPaletteDragType)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    }
  };

  const handleTemplateDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    const template = templateFromDragEvent(event);
    const position = getWorkflowEditorPointFromClient(
      containerRef.current,
      event.clientX,
      event.clientY,
      document.viewport?.zoom ?? 1,
    );

    if (!template || !position) {
      return;
    }

    event.preventDefault();
    addTemplateNode(template, position);
  };

  // Dropping a node or a palette template onto a connection inserts it there (#256). GraphCanvas
  // owns the gesture, hit-testing and preview (graph-editor#200); the workbench only names what is
  // dragged and judges it with the shared bridge model, so the ports offered and the edit committed
  // match the inspector, the node search and the conversion offer.
  const getEdgeDropSubject = (
    item: GraphCanvasEdgeDropItem,
  ): { subject: WorkflowConnectionBridgeSubject; label: string } | null => {
    if (item.type === "node") {
      const node = documentContext.nodeById.get(item.nodeId);
      return node ? { subject: { type: "node", nodeId: node.id }, label: node.label } : null;
    }
    const dataTransfer = item.dataTransfer;
    if (!dataTransfer || !Array.from(dataTransfer.types).includes(workflowEditorPaletteDragType)) {
      return null;
    }
    // The payload is readable at the drop; while dragging, the template remembered at drag start.
    const templateId =
      dataTransfer.getData(workflowEditorPaletteDragType) || draggedTemplateRef.current?.id;
    const template = templateId
      ? nodeTemplates.find((candidate) => candidate.id === templateId)
      : undefined;
    return template
      ? { subject: { type: "template", templateId: template.id }, label: template.label }
      : null;
  };

  const getWorkflowNodeDropOnEdge = (input: GraphCanvasEdgeDropInput) => {
    const edge = documentContext.edgeById.get(input.edge.id);
    const dragged = edge && !readOnly ? getEdgeDropSubject(input.item) : null;
    if (!edge || !dragged) {
      return null;
    }
    return getWorkflowConnectionBridgeDropVerdict(
      connectionBridges.match(getWorkflowEdgeBridgeRequest(edge), dragged.subject),
      dragged.label,
    );
  };

  const insertWorkflowNodeDropOnEdge = (drop: GraphCanvasEdgeDrop) => {
    const edge = documentContext.edgeById.get(drop.edge.id);
    const dragged = edge && !readOnly ? getEdgeDropSubject(drop.item) : null;
    if (!edge || !dragged) {
      return false;
    }
    const request = getWorkflowEdgeBridgeRequest(edge);
    const { choices } = connectionBridges.match(request, dragged.subject);
    // A dragged node keeps where it was released, committed with the split; a template is centred
    // on the drop point.
    const placement: WorkflowConnectionBridgePlacement =
      drop.item.type === "node"
        ? { nodePositions: (drop.nodes ?? []).map(({ id, x, y }) => ({ id, x, y })) }
        : { position: drop.graphPoint };
    const [only, ...others] = choices;
    if (!only) {
      return false;
    }
    if (others.length === 0) {
      if (!connectionBridges.apply(request, only, placement)) {
        return false;
      }
    } else {
      // Several port pairs fit: ask at the drop point instead of guessing. Dismissing keeps an
      // existing node where it was released and adds no template.
      const moved = withWorkflowConnectionBridgeNodePositions(document, placement.nodePositions);
      offerChoices({
        request,
        title: `Insert ${dragged.label}`,
        choicesLabel: "Port pairs that fit this connection",
        message: "Several ports fit this connection. Choose which ones it connects.",
        choices,
        focus: true,
        anchor: drop.clientPoint,
        placement,
        // The drag stays open until then (#300): a choice records the move with the split, and
        // dismissing records the move alone.
        onDismiss: () => commitDocument(moved, { drag: "end" }),
      });
    }
    // The drop is taken: GraphCanvas skips onNodesChangeEnd, so the drag's port snap never
    // connects the node elsewhere.
    cancelNodeSnap();
    draggedTemplateRef.current = null;
    return true;
  };

  return {
    getWorkflowNodeDropOnEdge,
    handleTemplateDragOver,
    handleTemplateDrop,
    insertWorkflowNodeDropOnEdge,
    startTemplateDrag,
  };
}
