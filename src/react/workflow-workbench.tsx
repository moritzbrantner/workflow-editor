"use client";

import {
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  EditorPaneLayout,
  EditorPaneMain,
  cn,
  type EditorPanePresentation,
} from "@moritzbrantner/ui";
import {
  isGraphCanvasWireTieKeyboardEvent,
  isGraphWorkbenchEditableTarget,
  type GraphCanvasConnection,
  type GraphCanvasConnectionDrop,
  type GraphCanvasConnectionRejection,
  type GraphCanvasEdgeDrop,
  type GraphCanvasEdgeDropInput,
  type GraphCanvasEdgeDropItem,
  type GraphCanvasEdgeMenuContext,
  type GraphWorkbenchAction,
  type GraphWorkbenchController,
} from "@moritzbrantner/graph-editor/react";

import {
  createWorkflowEditorGraphIndex,
  createWorkflowEditorNodeTemplateRegistry,
  followWorkflowEditorWireTiesToNodes,
  defaultWorkflowEditorNodeTemplates,
  formatWorkflowEditorObjectConstructorExpression,
  getWorkflowEditorNodeGroupId,
  isWorkflowEditorIterationNode,
  isWorkflowEditorObjectConstructorNode,
  moveWorkflowEditorGroup,
  normalizeWorkflowEditorDocument,
  normalizeWorkflowEditorSelection,
  removeWorkflowEditorEdge,
  removeWorkflowEditorSelection,
  ungroupWorkflowEditorGroup,
  updateWorkflowEditorGroup,
  updateWorkflowEditorNode,
  validateWorkflowEditorConnection,
  type WorkflowEditorDocument,
  type WorkflowEditorEdge,
  type WorkflowEditorNode,
  type WorkflowEditorNodeTemplate,
  type WorkflowEditorPortType,
} from "../core";
import {
  getWorkflowExecutionEdgeStatus,
  getWorkflowExecutionNodePresentation,
} from "../core-execution";
import { getWorkflowEditorNodeBodyHeight, getWorkflowEditorNodeWidth } from "../core-node-layout";
import {
  snapWorkflowEditorNodePositionToCompatiblePort,
  snapWorkflowEditorNodeToCompatiblePort,
} from "../react-snap";
import {
  isWorkflowEditorDynamicPortNode,
  WorkflowDynamicPortAddAction,
  renderWorkflowDynamicPortControl,
} from "./dynamic-port-controls";
import { InlinePortField, inlinePortField } from "./inline-port-field";
import { WorkflowGroupOverlays } from "./group-overlays";
import {
  isWorkflowEditorJsonPrimitiveNode,
  WorkflowJsonPrimitiveNodeValueControl,
  WorkflowNodeRenameControl,
  WorkflowObjectConstructorExpressionControl,
} from "./node-inline-controls";
import {
  createWorkflowWorkbenchPaletteCategoryGroups,
  filterWorkflowWorkbenchPaletteTemplates,
  type WorkflowWorkbenchPaletteCategoryGroup,
  type WorkflowWorkbenchPaletteItem,
} from "./palette-model";
import {
  useWorkflowConnectionConversionOffer,
  WorkflowConnectionConversionOffer,
} from "./connection-bridge-choices";
import {
  getWorkflowConnectionBridgeDropVerdict,
  getWorkflowEdgeBridgeRequest,
  withWorkflowConnectionBridgeNodePositions,
  type WorkflowConnectionBridgePlacement,
  type WorkflowConnectionBridgeSubject,
} from "./connection-bridge-model";
import { useWorkflowPortConnectionMenu, WorkflowPortConnectionMenu } from "./port-connection-menu";
import { WorkflowSelectionOverlay } from "./selection-overlay";
import {
  describeWorkflowWorkbenchConnectionRejection,
  describeWorkflowWorkbenchDocumentChange,
} from "./workbench-announcements";
import { resolveWorkflowEditorCanvasSurfaceGestures } from "./canvas-surface-gestures";
import {
  WorkflowWorkbenchInspectorPane,
  WorkflowWorkbenchPaletteOverlay,
} from "./workbench-default-overlays";
import { WorkflowWorkbenchDefaultToolbar } from "./workbench-default-toolbar";
import {
  getWorkflowEditorPointFromClient,
  getWorkflowWorkbenchKeyboardCommand,
  isEditableEventTarget,
  isWorkflowWorkbenchEmptyCanvasTarget,
  runAfterWorkflowMenuCloses,
} from "./workbench-dom";
import { useWorkflowNodeSearch, WorkflowNodeSearchMenu } from "./node-search-menu";
import type { WorkflowNodeSearchOrigin } from "./node-search-model";
import { createWorkflowWorkbenchDocumentActions } from "./workbench-document-actions";
import {
  clampWorkflowEditorZoom,
  emptyWorkflowEditorSelection,
  hasWorkflowWorkbenchSelection,
  inspectorFieldsForNode,
  isWorkflowEditorComposedNode,
  keepDesignPresentation,
  normalizeWorkflowEditorViewport,
  toUiConnectionInvalidReason,
  toWorkflowWorkbenchConnectionInput,
  workflowEditorMaxZoom,
  workflowEditorMinZoom,
} from "./workbench-model";
import {
  getWorkflowWorkbenchNestedAction,
  isWorkflowWorkbenchNavigationTarget,
  isWorkflowWorkbenchOpenTarget,
} from "./nested-navigation";
import { useWorkflowWorkbenchOverlayState } from "./workbench-overlay-state";
import { useWorkflowWorkbenchRuntime } from "./workbench-runtime";
import { useWorkflowWorkbenchWireTies } from "./workbench-wire-ties";
import type {
  WorkflowWorkbenchController,
  WorkflowWorkbenchInspectorContext,
  WorkflowWorkbenchProps,
} from "./workbench-types";
import { WorkflowBuilder } from "./workflow-builder";
import {
  fromUiWorkflowBuilderEdges,
  fromUiWorkflowBuilderNodes,
  toUiWorkflowBuilderEdges,
  toUiWorkflowBuilderNodes,
} from "./workflow-builder-adapters";

const workflowEditorPaletteDragType = "application/x-workflow-editor-node-template";

export function WorkflowWorkbench<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
>({
  document: sourceDocument,
  selectedNodeId,
  selectedEdgeId,
  selectedNodeIds,
  selectedEdgeIds,
  selectedGroupIds,
  readOnly = false,
  nodeTemplates = defaultWorkflowEditorNodeTemplates as ReadonlyArray<
    WorkflowWorkbenchPaletteItem<TTemplateData>
  >,
  inspectorFieldRenderers,
  triggerActivation,
  inputProfiles,
  artifactAccess,
  humanTasks,
  sharedTemplates,
  typeDefinitions,
  documentReferences,
  portTypeColors,
  className,
  layout = "default",
  chrome,
  overlayBehavior,
  showGraphStats = true,
  showShortcutHint = true,
  onDocumentChange,
  onSelectionChange,
  onSelectionStateChange,
  onViewportChange,
  onOpenWorkflowReference,
  onCreateWorkflowReference,
  onOpenIterationBody,
  onOpenComposition,
  onOpenParent,
  workflowReferenceUnavailableReason,
  iterationBody,
  execution,
  formatExecutionLabel,
  renderExecutionDetails,
  history: hostHistory,
  renderNodeTemplate,
  renderInspector,
  renderToolbarActions,
  surfaceGestures,
}: WorkflowWorkbenchProps<TNodeData, TEdgeData, TTemplateData>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const draggedTemplateRef = useRef<WorkflowWorkbenchPaletteItem<TTemplateData> | null>(null);
  const connectionInProgressRef = useRef(false);
  const uiCreatedConnectionCommitKeyRef = useRef<string | null>(null);
  const pendingNodeSnapRef = useRef<{
    document: WorkflowEditorDocument<TNodeData, TEdgeData>;
    nodeIds: Set<string>;
  } | null>(null);
  const runtime = useWorkflowWorkbenchRuntime({
    sourceDocument,
    linkedTemplates: nodeTemplates as unknown as readonly WorkflowEditorNodeTemplate<TNodeData>[],
    selectedNodeId,
    selectedEdgeId,
    selectedNodeIds,
    selectedEdgeIds,
    selectedGroupIds,
    onDocumentChange,
    onSelectionChange,
    onSelectionStateChange,
  });
  const {
    commitDocument,
    dispatchGraphOperation,
    document,
    documentContext,
    emitSelectionState,
    externalSelectionProvided,
    getLatestDocument,
    graphRuntime,
    selection,
    setInternalSelection,
  } = runtime;
  const wireTies = useWorkflowWorkbenchWireTies({
    document,
    dispatchGraphOperation,
    enabled: !iterationBody,
    readOnly,
    selection,
  });
  const [paletteSearchValue, setPaletteSearchValue] = useState("");
  const [renamingNodeId, setRenamingNodeId] = useState<string | null>(null);
  const [objectConstructorExpressionDrafts, setObjectConstructorExpressionDrafts] = useState<
    Record<string, string>
  >({});
  const [announcement, setAnnouncement] = useState("");
  const announcedDocumentRef = useRef(document);
  const focusWithinWorkbenchRef = useRef(false);

  useEffect(() => {
    const previous = announcedDocumentRef.current;
    announcedDocumentRef.current = document;
    const message = describeWorkflowWorkbenchDocumentChange(previous, document);
    if (message) {
      setAnnouncement(message);
    }

    // Keep keyboard users on the canvas when the focused element was removed by an edit
    // (deletion, undo, redo, composition) instead of dropping focus to the page body.
    const ownerDocument = containerRef.current?.ownerDocument;
    if (!ownerDocument || !focusWithinWorkbenchRef.current) {
      return;
    }
    const frame = ownerDocument.defaultView?.requestAnimationFrame(() => {
      const active = ownerDocument.activeElement;
      if (active && active !== ownerDocument.body && active.isConnected) {
        return;
      }
      containerRef.current
        ?.querySelector<HTMLElement>("[data-slot='workflow-builder-surface']")
        ?.focus({ preventScroll: true });
    });
    return () => {
      if (frame !== undefined) {
        ownerDocument.defaultView?.cancelAnimationFrame(frame);
      }
    };
  }, [document]);

  const primarySelectedNodeId =
    selection.primary?.type === "node" ? selection.primary.id : selection.nodeIds[0];
  const primarySelectedEdgeId =
    selection.primary?.type === "edge" ? selection.primary.id : selection.edgeIds[0];
  const selectedNode = primarySelectedNodeId
    ? documentContext.nodeById.get(primarySelectedNodeId)
    : undefined;
  const selectedEdge = primarySelectedEdgeId
    ? documentContext.edgeById.get(primarySelectedEdgeId)
    : undefined;
  const primarySelectedGroupId =
    selection.primary?.type === "group" ? selection.primary.id : selection.groupIds?.[0];
  const selectedGroup = primarySelectedGroupId
    ? document.groups?.find((group) => group.id === primarySelectedGroupId)
    : undefined;
  const selectedGroups = (selection.groupIds ?? []).flatMap((id) => {
    const group = document.groups?.find((candidate) => candidate.id === id);
    return group ? [group] : [];
  });
  const nothingSelected = !selectedNode && !selectedEdge;
  const selectedNodes = selection.nodeIds.flatMap((id) => {
    const node = documentContext.nodeById.get(id);
    return node ? [node] : [];
  });
  const selectedEdges = selection.edgeIds.flatMap((id) => {
    const edge = documentContext.edgeById.get(id);
    return edge ? [edge] : [];
  });
  const graphIndex = useMemo(() => createWorkflowEditorGraphIndex(document), [document]);
  const designUiNodes = useMemo(
    () => toUiWorkflowBuilderNodes(document.nodes, document.edges, { portTypeColors }),
    [document.edges, document.nodes, portTypeColors],
  );
  const designUiEdges = useMemo(
    () => toUiWorkflowBuilderEdges(document.edges, document.nodes, { portTypeColors }),
    [document.edges, document.nodes, portTypeColors],
  );
  // Runtime state is layered over the derived UI nodes only, so an update never re-normalizes the
  // document and never reaches document history or serialization.
  const uiNodes = useMemo(
    () =>
      execution
        ? designUiNodes.map((uiNode) => {
            const snapshot = execution.nodes[uiNode.id];
            if (!snapshot) {
              return uiNode;
            }
            const presentation = getWorkflowExecutionNodePresentation(snapshot);
            const node = documentContext.nodeById.get(uiNode.id);
            return {
              ...uiNode,
              status: presentation.status,
              tone: presentation.tone,
              eyebrow:
                formatExecutionLabel && node
                  ? formatExecutionLabel(snapshot, node)
                  : presentation.label,
            };
          })
        : designUiNodes,
    [designUiNodes, documentContext, execution, formatExecutionLabel],
  );
  const uiEdges = useMemo(
    () =>
      execution?.edges
        ? designUiEdges.map((uiEdge) => {
            const snapshot = execution.edges?.[uiEdge.id];
            return snapshot
              ? { ...uiEdge, status: getWorkflowExecutionEdgeStatus(snapshot) }
              : uiEdge;
          })
        : designUiEdges,
    [designUiEdges, execution],
  );
  const minimizedGroups = useMemo(
    () => (document.groups ?? []).filter((group) => group.minimized === true),
    [document.groups],
  );
  const hiddenNodeIds = useMemo(
    () => minimizedGroups.flatMap((group) => group.nodeIds),
    [minimizedGroups],
  );
  const hiddenEdgeIds = useMemo(() => {
    const minimizedGroupByNodeId = new Map<string, string>();
    for (const group of minimizedGroups) {
      for (const nodeId of group.nodeIds) {
        minimizedGroupByNodeId.set(nodeId, group.id);
      }
    }

    return document.edges.flatMap((edge) => {
      const sourceGroupId = minimizedGroupByNodeId.get(edge.sourceNodeId);
      const targetGroupId = minimizedGroupByNodeId.get(edge.targetNodeId);
      return sourceGroupId && sourceGroupId === targetGroupId ? [edge.id] : [];
    });
  }, [document.edges, minimizedGroups]);
  const templateRegistry = useMemo(
    () => createWorkflowEditorNodeTemplateRegistry(nodeTemplates, { typeDefinitions }),
    [nodeTemplates, typeDefinitions],
  );
  const filteredNodeTemplates = useMemo(
    () => filterWorkflowWorkbenchPaletteTemplates(nodeTemplates, paletteSearchValue),
    [nodeTemplates, paletteSearchValue],
  );
  const paletteGroups = useMemo(
    () => createWorkflowWorkbenchPaletteCategoryGroups(filteredNodeTemplates),
    [filteredNodeTemplates],
  );

  useEffect(() => {
    if (!externalSelectionProvided) {
      setInternalSelection((current) => normalizeWorkflowEditorSelection(document, current));
    }
  }, [document, externalSelectionProvided]);

  const {
    addConnectedTemplateNode,
    addTemplateNode,
    arrangeAll,
    arrangeSelection,
    commitViewportChange,
    commitWorkflowEditorConnection,
    composeSelection,
    connectionBridges,
    copySelection,
    createSelectedNodeWorkflow,
    deleteNode,
    deleteSelection,
    duplicateSelection,
    fitWorkflowWorkbenchView,
    groupSelection,
    openSelectedNodeWorkflow,
    pasteSelection,
    redoWorkbench,
    renameSelectedGroup,
    restoreComposition,
    runGraphCommand,
    selectAll,
    selectedNodeHasWorkflowReference,
    selectedNodeWorkflowReferenceValid,
    toggleSelectedGroupMinimized,
    undoWorkbench,
    ungroupSelection,
    updateDocument,
    updateSelectedEdge,
    updateSelectedGroup,
    updateSelectedNode,
    updateSelectedNodeWorkflowReference,
    updateWorkflowJsonPrimitiveNodeValue,
    updateWorkflowNodeLabel,
    updateWorkflowObjectConstructorExpressionValue,
  } = createWorkflowWorkbenchDocumentActions({
    documentReferences,
    hostHistory,
    onCreateWorkflowReference,
    onOpenWorkflowReference,
    onViewportChange,
    readOnly,
    runtime,
    selectedEdge,
    selectedGroup,
    selectedNode,
    setAnnouncement,
    templateRegistry,
    typeDefinitions,
    uiCreatedConnectionCommitKeyRef,
    wireTies,
  });
  const overlays = useWorkflowWorkbenchOverlayState({
    containerRef,
    nothingSelected,
    overlayBehavior,
  });
  const layoutRef = useRef<HTMLDivElement | null>(null);
  // The Test command (#107): clear the selection so document settings show, open them and move
  // focus to the Test section's mode choice, where the user picks isolated or real before launch.
  const openTest =
    inputProfiles && !iterationBody
      ? () => {
          emitSelectionState(emptyWorkflowEditorSelection);
          overlays.inspector.openDocumentSettings();
          const view = layoutRef.current?.ownerDocument.defaultView;
          let frames = 0;
          const focusTest = () => {
            const section = layoutRef.current?.querySelector<HTMLElement>(
              "[data-slot='workflow-test-run']",
            );
            if (section) {
              section.scrollIntoView?.({ block: "nearest" });
              // Without a connected runner the section only explains that; it takes focus itself.
              (
                section.querySelector<HTMLElement>("input[type='radio']:checked") ?? section
              ).focus();
            } else if ((frames += 1) < 10) {
              view?.requestAnimationFrame(focusTest);
            }
          };
          view?.requestAnimationFrame(focusTest);
        }
      : undefined;
  // Opening the inspector under the pointer can steal a port context menu or the
  // first move of a node drag. Preserve the pane geometry until that press ends.
  const [holdInspector, setHoldInspector] = useState(false);
  useEffect(() => {
    if (!holdInspector) return;
    const view = containerRef.current?.ownerDocument.defaultView;
    const release = () => setHoldInspector(false);
    view?.addEventListener("pointerup", release, true);
    view?.addEventListener("pointercancel", release, true);
    view?.addEventListener("blur", release);
    return () => {
      view?.removeEventListener("pointerup", release, true);
      view?.removeEventListener("pointercancel", release, true);
      view?.removeEventListener("blur", release);
    };
  }, [holdInspector]);
  const inspectorPaneId = `workflow-inspector-${useId().replaceAll(":", "")}`;
  const [panePresentation, setPanePresentation] = useState<EditorPanePresentation>("docked");
  const { openPortConnectionMenu, portConnectionMenu, setPortConnectionMenu } =
    useWorkflowPortConnectionMenu({
      connectionInProgressRef,
      containerRef,
      documentContext,
      readOnly,
    });
  const nodeSearch = useWorkflowNodeSearch({
    containerRef,
    readOnly,
    zoom: document.viewport?.zoom ?? 1,
  });
  const findPortElement = ({ direction, nodeId, portId }: WorkflowNodeSearchOrigin) =>
    [
      ...(containerRef.current?.querySelectorAll<HTMLElement>(
        `[data-slot='workflow-node-port'][data-port-direction='${direction}'][data-port-id]`,
      ) ?? []),
    ].find(
      (element) =>
        element.dataset.portId === portId &&
        element.closest<HTMLElement>("[data-slot='workflow-builder-node']")?.dataset.nodeId ===
          nodeId,
    );
  // The port's connector edge, vertically centred: a node created from it sits beside the port.
  const openConnectedNodeSearch = (menu: NonNullable<typeof portConnectionMenu>) => {
    const portElement = findPortElement(menu);
    const rect = portElement?.getBoundingClientRect();
    setPortConnectionMenu(null);
    nodeSearch.openAt(
      rect ? (menu.direction === "output" ? rect.right : rect.left) : menu.x,
      rect ? rect.top + rect.height / 2 : menu.y,
      {
        origin: { direction: menu.direction, nodeId: menu.nodeId, portId: menu.portId },
        returnFocus: portElement,
      },
    );
  };
  // A new wire released over the empty canvas opens the same search at the release point, filtered
  // to the dragged port (#255). Rewires and releases on a node body keep GraphCanvas's handling.
  const openNodeSearchFromConnectionDrop = (drop: GraphCanvasConnectionDrop) => {
    if (drop.operation !== "create" || drop.target !== "canvas") {
      return false;
    }
    const origin: WorkflowNodeSearchOrigin = {
      direction: drop.endpoint.direction,
      nodeId: drop.endpoint.nodeId,
      portId: drop.endpoint.portId,
    };
    const opened = nodeSearch.openAt(drop.clientPoint.x, drop.clientPoint.y, {
      origin: { ...origin, gap: 0 },
      returnFocus: findPortElement(origin),
    });
    if (opened) {
      // Taking the drop skips onConnectionCancel, so end the connection here.
      connectionInProgressRef.current = false;
      setPortConnectionMenu(null);
    }
    return opened;
  };
  // GraphCanvas owns pan, zoom, marquee, empty-click clearing and capture (#254); the workbench
  // only picks the inputs.
  const canvasSurfaceGestures = useMemo(
    () => resolveWorkflowEditorCanvasSurfaceGestures(surfaceGestures),
    [surfaceGestures],
  );
  // GraphCanvas evaluates this once per candidate port during a drag, keyboard connection or
  // rewire, and again when the hovered node changes; keep its identity tied to the inputs.
  const isWorkflowConnectionValid = useCallback(
    (connection: GraphCanvasConnection) => {
      const validity = validateWorkflowEditorConnection(
        document,
        toWorkflowWorkbenchConnectionInput(connection),
        { typeDefinitions },
      );

      return {
        valid: validity.valid,
        reason: toUiConnectionInvalidReason(validity.reason),
      };
    },
    [document, typeDefinitions],
  );
  const { conversionOffer, offerChoices, offerConversion, chooseConversion, dismissConversion } =
    useWorkflowConnectionConversionOffer({
      connectionBridges,
      document,
      setAnnouncement,
      typeDefinitions,
    });
  const offerConversionRef = useRef(offerConversion);
  offerConversionRef.current = offerConversion;
  // The workbench announcer is the one live region for refused connections, with the workflow's
  // own reason (the canvas only knows its closed set of generic reasons). A type refusal that a
  // registered template can convert also opens an explicit conversion offer (#256).
  const announceWorkflowConnectionRejection = useCallback(
    (rejection: GraphCanvasConnectionRejection) => {
      const connection = toWorkflowWorkbenchConnectionInput(rejection.connection);
      const validity = validateWorkflowEditorConnection(document, connection, { typeDefinitions });
      offerConversionRef.current({
        connection,
        input: rejection.input,
        message: describeWorkflowWorkbenchConnectionRejection(
          validity.valid ? { valid: false, message: rejection.message } : validity,
        ),
        reason: validity.valid ? undefined : validity.reason,
        ...(rejection.operation === "rewire" && rejection.edgeId
          ? { replacingEdgeId: rejection.edgeId }
          : {}),
      });
    },
    [document, typeDefinitions],
  );

  const updateWorkflowObjectConstructorExpressionDraft = (nodeId: string, expression: string) => {
    setObjectConstructorExpressionDrafts((current) =>
      current[nodeId] === expression ? current : { ...current, [nodeId]: expression },
    );
  };

  // One "open" action per node for the menu, the inspector, Enter and double-click (#257).
  const nestedOpeners = {
    ...(documentReferences ? { documentReferences } : {}),
    ...(onOpenWorkflowReference ? { onOpenWorkflowReference } : {}),
    ...(onOpenIterationBody ? { onOpenIterationBody } : {}),
    ...(onOpenComposition ? { onOpenComposition } : {}),
    ...(workflowReferenceUnavailableReason ? { workflowReferenceUnavailableReason } : {}),
  };
  const selectedNestedAction = selectedNode
    ? getWorkflowWorkbenchNestedAction(selectedNode, nestedOpeners)
    : undefined;
  /** Opens the nested level of the single selected node; `false` when there is none to open. */
  const openSelectedNestedLevel = () => {
    if (!selectedNestedAction || selection.nodeIds.length !== 1) return false;
    if (selectedNestedAction.open) {
      selectedNestedAction.open();
    } else if (selectedNestedAction.reason) {
      setAnnouncement(selectedNestedAction.reason);
    }
    return true;
  };

  const inspectorContext = {
    document,
    ...(execution ? { execution } : {}),
    documentReferences,
    readOnly,
    selection,
    selectedEdges,
    selectedNodes,
    createSelectedNodeWorkflow:
      documentReferences && onCreateWorkflowReference ? createSelectedNodeWorkflow : undefined,
    openSelectedNodeWorkflow:
      documentReferences && onOpenWorkflowReference ? openSelectedNodeWorkflow : undefined,
    ...(selectedNode && onOpenIterationBody && isWorkflowEditorIterationNode(selectedNode)
      ? { openSelectedIterationBody: () => onOpenIterationBody(selectedNode) }
      : {}),
    ...(selectedNestedAction?.id === "open-composition" && selectedNestedAction.open
      ? { openSelectedComposition: selectedNestedAction.open }
      : {}),
    ...(selectedNestedAction?.id === "open-workflow" && selectedNestedAction.reason
      ? { workflowReferenceUnavailableReason: selectedNestedAction.reason }
      : {}),
    ...(iterationBody ? { iterationBody } : {}),
    selectedEdge,
    selectedNode,
    updateDocument,
    updateSelectedEdge,
    updateSelectedNode,
    updateSelectedNodeWorkflowReference,
    ...(readOnly ? {} : { connectionBridges }),
    inspectorFields: (node: WorkflowEditorNode<TNodeData>) =>
      inspectorFieldsForNode(nodeTemplates, node, (portId) =>
        Boolean(documentContext.getIncomingEdgeToPort(node.id, portId)),
      ),
    ...(inspectorFieldRenderers ? { inspectorFieldRenderers } : {}),
    ...(triggerActivation ? { triggerActivation } : {}),
    ...(inputProfiles ? { inputProfiles } : {}),
    ...(artifactAccess ? { artifactAccess } : {}),
    ...(sharedTemplates
      ? {
          sharedTemplates: {
            ...sharedTemplates,
            templates: nodeTemplates as unknown as readonly WorkflowEditorNodeTemplate<TNodeData>[],
          },
        }
      : {}),
    ...(typeDefinitions ? { typeDefinitions } : {}),
  } satisfies WorkflowWorkbenchInspectorContext<TNodeData, TEdgeData>;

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
        ...(moved !== document ? { onDismiss: () => commitDocument(moved) } : {}),
      });
    }
    // The drop is taken: GraphCanvas skips onNodesChangeEnd, and the pointer-up snap would replay
    // the pre-drop document over the split.
    pendingNodeSnapRef.current = null;
    draggedTemplateRef.current = null;
    return true;
  };

  // The connection's context menu (right-click, touch long-press, ContextMenu or Shift+F10).
  const openConnectionNodeSearch = (
    edge: WorkflowEditorEdge<TEdgeData>,
    clientPoint: { x: number; y: number },
  ) => {
    const edgeElement = [
      ...(containerRef.current?.querySelectorAll<HTMLElement>(
        "[data-slot='workflow-builder-edge-hit']",
      ) ?? []),
    ].find((element) => element.dataset.edgeId === edge.id);
    setPortConnectionMenu(null);
    // The edge menu traps focus until it has closed and then returns it to the edge; open the
    // search after that, so its field keeps focus.
    runAfterWorkflowMenuCloses(containerRef.current?.ownerDocument ?? window.document, () =>
      nodeSearch.openAt(clientPoint.x, clientPoint.y, {
        connection: getWorkflowEdgeBridgeRequest(edge),
        returnFocus: edgeElement ?? null,
      }),
    );
  };
  const getWorkflowEdgeMenuItems = (uiEdge: { id: string }) => {
    const edge = documentContext.edgeById.get(uiEdge.id);
    if (readOnly || !edge) {
      return [];
    }
    return [
      {
        id: "insert-node",
        label: "Insert node…",
        onSelect: (_edge: unknown, context: GraphCanvasEdgeMenuContext) =>
          openConnectionNodeSearch(edge, context.clientPoint),
      },
      {
        id: "delete-connection",
        label: "Delete connection",
        destructive: true,
        onSelect: () => {
          const nextDocument = removeWorkflowEditorEdge(document, edge.id);
          commitDocument(nextDocument);
          emitSelectionState(emptyWorkflowEditorSelection, nextDocument);
        },
      },
    ];
  };

  const completePendingNodeSnap = () => {
    const pendingSnap = pendingNodeSnapRef.current;

    if (!pendingSnap) {
      return;
    }

    pendingNodeSnapRef.current = null;
    let nextDocument = pendingSnap.document;
    let changed = false;

    for (const nodeId of pendingSnap.nodeIds) {
      const snappedDocument = snapWorkflowEditorNodeToCompatiblePort(nextDocument, nodeId, {
        typeDefinitions,
      });

      if (snappedDocument !== nextDocument) {
        changed = true;
      }

      nextDocument = snappedDocument;
    }

    if (changed) {
      commitDocument(nextDocument);
    }
  };

  useEffect(() => {
    const completeSnap = () => completePendingNodeSnap();

    window.addEventListener("pointerup", completeSnap);
    window.addEventListener("mouseup", completeSnap);
    return () => {
      window.removeEventListener("pointerup", completeSnap);
      window.removeEventListener("mouseup", completeSnap);
    };
  });

  useEffect(() => {
    if (!renamingNodeId) {
      return;
    }

    if (readOnly || !documentContext.nodeById.has(renamingNodeId)) {
      setRenamingNodeId(null);
    }
  }, [documentContext, readOnly, renamingNodeId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        isGraphWorkbenchEditableTarget(event.target) ||
        isEditableEventTarget(event.target) ||
        // A focused wire tie owns its arrows and Delete (#168): the selection is not deleted.
        isGraphCanvasWireTieKeyboardEvent(event)
      ) {
        return;
      }

      // Hierarchy navigation (#257): Alt+ArrowUp returns to the parent level, Enter on the canvas
      // or a selected node's title opens the level that node leads to.
      const plain = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
      if (
        event.key === "ArrowUp" &&
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        onOpenParent &&
        isWorkflowWorkbenchNavigationTarget(event.target, layoutRef.current)
      ) {
        event.preventDefault();
        event.stopPropagation();
        onOpenParent();
        return;
      }
      if (
        event.key === "Enter" &&
        plain &&
        isWorkflowWorkbenchOpenTarget(event.target, layoutRef.current, selectedNode?.id) &&
        openSelectedNestedLevel()
      ) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      const commandId = getWorkflowWorkbenchKeyboardCommand(event);
      if (!commandId) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      if (commandId === "clear-selection") {
        emitSelectionState(emptyWorkflowEditorSelection);
        return;
      }

      runGraphCommand(commandId);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const clearPendingConnectionAfterTargetClick = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target;
    if (
      !connectionInProgressRef.current ||
      !(target instanceof Element) ||
      target.closest("[data-port-direction='output']")
    ) {
      return;
    }

    window.setTimeout(() => {
      connectionInProgressRef.current = false;
    }, 0);
  };

  // The node menu returns focus to its trigger once it has closed (after its exit animation); a
  // rename field focused before that would lose focus and commit at once. Start once focus is back
  // on the trigger, or once no menu remains open, or after a last-resort timeout.
  const startNodeRenameAfterMenuFocusReturn = (nodeId: string) => {
    const ownerDocument = containerRef.current?.ownerDocument ?? window.document;
    const view = ownerDocument.defaultView ?? window;
    let started = false;
    let frame = 0;
    const deadline = view.setTimeout(() => start(), 1000);
    const start = () => {
      if (started) {
        return;
      }
      started = true;
      ownerDocument.removeEventListener("focusin", handleFocusIn, true);
      view.cancelAnimationFrame(frame);
      view.clearTimeout(deadline);
      view.setTimeout(() => setRenamingNodeId(nodeId), 0);
    };
    const handleFocusIn = (event: FocusEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest("[data-slot='workflow-node-menu-trigger']")
      ) {
        start();
      }
    };
    const waitForMenuToClose = () => {
      if (!ownerDocument.querySelector("[role='menu']")) {
        start();
        return;
      }
      frame = view.requestAnimationFrame(waitForMenuToClose);
    };
    ownerDocument.addEventListener("focusin", handleFocusIn, true);
    frame = view.requestAnimationFrame(waitForMenuToClose);
  };

  const startNodeRenameFromDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (readOnly) {
      return;
    }

    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    const selectElement = target.closest("[data-slot='workflow-node-select']");
    if (!selectElement) {
      return;
    }

    if (
      target.closest(
        "[data-slot='workflow-node-port'], [data-slot='workflow-builder-edge'], [data-slot='workflow-builder-edge-hit'], [data-slot='workflow-builder-edge-handle'], input, textarea, select, [contenteditable='true'], [role='textbox'], [data-slot='dropdown-menu-content']",
      )
    ) {
      return;
    }

    const interactiveElement = target.closest("button");
    if (interactiveElement && interactiveElement !== selectElement) {
      return;
    }

    const nodeElement = target.closest<HTMLElement>(
      "[data-slot='workflow-builder-node'][data-node-id]",
    );
    const nodeId = nodeElement?.dataset.nodeId;

    if (!nodeId || !documentContext.nodeById.has(nodeId)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    emitSelectionState({
      nodeIds: [nodeId],
      edgeIds: [],
      primary: { type: "node", id: nodeId },
    });
    setRenamingNodeId(nodeId);
  };

  const graphCommands = [
    {
      id: "undo",
      label: "Undo",
      disabled: readOnly || !(hostHistory?.canUndo ?? graphRuntime.canUndo),
      run: undoWorkbench,
    },
    {
      id: "redo",
      label: "Redo",
      disabled: readOnly || !(hostHistory?.canRedo ?? graphRuntime.canRedo),
      run: redoWorkbench,
    },
    {
      id: "copy",
      label: "Copy",
      disabled: !hasWorkflowWorkbenchSelection(selection),
      run: copySelection,
    },
    {
      id: "paste",
      label: "Paste",
      disabled: readOnly,
      run: pasteSelection,
    },
    {
      id: "duplicate",
      label: "Duplicate",
      disabled: readOnly || !hasWorkflowWorkbenchSelection(selection),
      run: duplicateSelection,
    },
    {
      id: "delete",
      label: "Delete",
      destructive: true,
      disabled: readOnly || !hasWorkflowWorkbenchSelection(selection),
      run: deleteSelection,
    },
    { id: "select-all", label: "Select all", run: selectAll },
    { id: "fit-view", label: "Fit view", run: fitWorkflowWorkbenchView },
    {
      id: "auto-layout",
      label: "Arrange all",
      disabled: readOnly || document.nodes.length === 0,
      run: arrangeAll,
    },
    {
      id: "group-selection",
      label: "Group",
      disabled: readOnly || selection.nodeIds.length < 2,
      run: groupSelection,
    },
    {
      id: "ungroup-selection",
      label: "Ungroup",
      disabled: readOnly || !selectedGroup,
      run: ungroupSelection,
    },
    { id: "export-json", label: "Export JSON", run: () => {} },
    { id: "import-json", label: "Import JSON", disabled: readOnly, run: () => {} },
    ...wireTies.commands,
  ] satisfies GraphWorkbenchAction[];

  const graphController = {
    runtime: graphRuntime,
    dispatch: dispatchGraphOperation,
    document: graphRuntime.document,
    readOnly,
    selection,
    selectedNode,
    selectedEdge,
    selectedGroup,
    diagnostics: graphRuntime.diagnostics,
    selectedDiagnostics: graphRuntime.selectedDiagnostics,
    history: {
      ...graphRuntime.operationHistory,
      canUndo: hostHistory?.canUndo ?? graphRuntime.canUndo,
      canRedo: hostHistory?.canRedo ?? graphRuntime.canRedo,
    },
    palette: {
      groups: paletteGroups as unknown as Array<WorkflowWorkbenchPaletteCategoryGroup<TNodeData>>,
      items: nodeTemplates as unknown as ReadonlyArray<WorkflowWorkbenchPaletteItem<TNodeData>>,
      filteredItems: filteredNodeTemplates as unknown as ReadonlyArray<
        WorkflowWorkbenchPaletteItem<TNodeData>
      >,
      searchValue: paletteSearchValue,
      setSearchValue: setPaletteSearchValue,
    },
    view: {
      showPalette: chrome?.palette !== "hidden",
      showInspector: chrome?.inspector !== "hidden",
      showMiniMap: true,
      setShowPalette: () => {},
      setShowInspector: () => {},
      setShowMiniMap: () => {},
      wireTieMode: wireTies.wireTieMode,
      setWireTieMode: wireTies.setWireTieMode,
      setZoom: (zoom: number) => {
        commitViewportChange({
          ...normalizeWorkflowEditorViewport(document.viewport),
          zoom: clampWorkflowEditorZoom(zoom),
        });
      },
    },
    actions: {
      addTemplateNode: (template, position) =>
        addTemplateNode(
          template as unknown as WorkflowWorkbenchPaletteItem<TTemplateData>,
          position,
        ),
      appendTemplateNode: (template) => {
        if (template) {
          addTemplateNode(template as unknown as WorkflowWorkbenchPaletteItem<TTemplateData>);
        }
      },
      deleteSelection,
      setSelection: emitSelectionState,
      updateDocument: (nextDocument, options) =>
        commitDocument(nextDocument as WorkflowEditorDocument<TNodeData, TEdgeData>, {
          history: options?.history,
          selectionAfter: options?.selectionAfter,
        }),
      undo: undoWorkbench,
      redo: redoWorkbench,
      copySelection: async () => copySelection(),
      pasteSelection,
      duplicateSelection,
      selectAll,
      fitView: fitWorkflowWorkbenchView,
      autoLayout: arrangeAll,
      groupSelection,
      ungroupSelection,
      tieSelection: wireTies.tieSelection,
      untieSelection: wireTies.untieSelection,
      importJson: async (file?: File) => {
        if (readOnly || !file) {
          return;
        }

        const text = await file.text();
        commitDocument(JSON.parse(text) as WorkflowEditorDocument<TNodeData, TEdgeData>);
      },
      exportJson: () => {},
      runCommand: runGraphCommand,
    },
    commands: graphCommands,
    // Workflow actions report their own errors; the generic graph action error slot stays empty.
    status: { actionError: null, clearActionError: () => {} },
  } satisfies GraphWorkbenchController<TNodeData, TEdgeData, WorkflowEditorPortType>;

  const workbenchController = {
    graph: graphController,
    document,
    readOnly,
    selection,
    selectedEdge,
    selectedEdges,
    selectedGroup,
    selectedGroups,
    selectedNode,
    selectedNodes,
    workflow: {
      typeDefinitions,
      documentReferences,
      openSelectedNodeWorkflow:
        documentReferences && onOpenWorkflowReference ? openSelectedNodeWorkflow : undefined,
      createSelectedNodeWorkflow:
        documentReferences && onCreateWorkflowReference ? createSelectedNodeWorkflow : undefined,
      ...(openTest ? { openTest } : {}),
    },
    wireTies: wireTies.controller,
    palette: {
      groups: paletteGroups,
      items: nodeTemplates,
      registry: templateRegistry,
      filteredItems: filteredNodeTemplates,
      minimized: overlays.palette.minimized,
      placement: overlays.palette.placement,
      position: overlays.palette.position,
      searchValue: paletteSearchValue,
      setMinimized: overlays.palette.setMinimized,
      setPlacement: overlays.palette.setPlacement,
      setPosition: overlays.palette.setPosition,
      setSearchValue: setPaletteSearchValue,
    },
    inspector: {
      context: inspectorContext,
      collapsed: overlays.inspector.collapsed,
      minimized: overlays.inspector.minimized,
      position: overlays.inspector.position,
      setMinimized: overlays.inspector.setMinimized,
      setPosition: overlays.inspector.setPosition,
    },
    toolbar: {
      showGraphStats,
      showShortcutHint,
    },
    canvas: {
      containerRef,
    },
    overlays: {
      palette: {
        size: overlays.palette.size,
        minimized: overlays.palette.minimized,
        placement: overlays.palette.placement,
        position: overlays.palette.position,
      },
      inspector: {
        minimized: overlays.inspector.minimized,
        position: overlays.inspector.position,
      },
    },
    configuration: {
      documentReferences,
      nodeTemplates,
      onCreateWorkflowReference,
      onOpenWorkflowReference,
      onSelectionChange,
      onSelectionStateChange,
      onViewportChange,
      renderInspector,
      renderNodeTemplate,
      renderToolbarActions,
      typeDefinitions,
      portTypeColors,
    },
    actions: {
      addTemplateNode,
      arrangeAll,
      arrangeSelection,
      copySelection,
      createSelectedNodeWorkflow,
      deleteSelection,
      duplicateSelection,
      groupSelection,
      composeSelection,
      restoreComposition,
      openNodeSearch: () => {
        nodeSearch.openOnCanvas({ preferPointer: false });
      },
      openSelectedNodeWorkflow,
      pasteSelection,
      renameSelectedGroup,
      setSelection: emitSelectionState,
      toggleSelectedGroupMinimized,
      ungroupSelection,
      updateDocument,
      updateSelectedGroup,
      updateSelectedEdge,
      updateSelectedNode,
      updateSelectedNodeWorkflowReference,
    },
  } satisfies WorkflowWorkbenchController<TNodeData, TEdgeData, TTemplateData>;

  // Keep the host's mobile sheet and custom palettes independent of desktop docking.
  const [floating, setFloating] = useState(
    () =>
      chrome?.palette === "overlay" ||
      overlayBehavior?.palette?.mode === "overlay" ||
      Boolean(
        overlayBehavior?.palette?.defaultPlacement ||
        overlayBehavior?.palette?.controlledState?.position,
      ),
  );
  const docked = panePresentation === "docked" && !floating;
  const defaultPalette =
    chrome?.palette === undefined || chrome.palette === "overlay" ? (
      <WorkflowWorkbenchPaletteOverlay
        controller={workbenchController}
        panel={overlays.palette}
        startTemplateDrag={startTemplateDrag}
        docked={docked}
        onDockChange={
          panePresentation === "docked"
            ? (next) => {
                setFloating(!next);
                if (next) overlays.palette.setPosition(null);
              }
            : undefined
        }
      />
    ) : null;

  return (
    <div
      ref={layoutRef}
      data-slot="workbench-layout"
      onFocusCapture={() => {
        focusWithinWorkbenchRef.current = true;
      }}
      onBlurCapture={(event) => {
        const nextFocus = event.relatedTarget;
        if (nextFocus instanceof Node) {
          if (!event.currentTarget.contains(nextFocus)) {
            focusWithinWorkbenchRef.current = false;
          }
          return;
        }
        // Focus left to nowhere: either the user clicked away (target stays connected) or an
        // edit removed the focused element, in which case focus is restored to the canvas.
        const blurred = event.target;
        const ownerDocument = event.currentTarget.ownerDocument;
        queueMicrotask(() => {
          // A blurred element that is still rendered and enabled means the user moved focus away; a
          // removed, hidden or disabled one (for example "Create nested workflow" once it opens the
          // nested workflow) does not.
          if (
            blurred.isConnected &&
            blurred.getClientRects().length > 0 &&
            !blurred.matches(":disabled")
          ) {
            focusWithinWorkbenchRef.current = false;
            return;
          }
          ownerDocument.defaultView?.requestAnimationFrame(() => {
            const active = ownerDocument.activeElement;
            if (focusWithinWorkbenchRef.current && (!active || active === ownerDocument.body)) {
              containerRef.current
                ?.querySelector<HTMLElement>("[data-slot='workflow-builder-surface']")
                ?.focus({ preventScroll: true });
            }
          });
        });
      }}
      className={cn(
        layout === "unstyled"
          ? "min-h-0 min-w-0 text-foreground"
          : "grid min-h-[38rem] min-w-0 grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-md border border-border bg-background text-foreground",
        className,
      )}
    >
      {typeof chrome?.toolbar === "function" ? (
        chrome.toolbar(workbenchController)
      ) : chrome?.toolbar === "hidden" || layout === "unstyled" ? null : (
        <WorkflowWorkbenchDefaultToolbar
          controller={workbenchController}
          graphIndex={graphIndex}
          overflow={panePresentation === "overlay" ? "scroll" : "wrap"}
          selectedNodeHasWorkflowReference={selectedNodeHasWorkflowReference}
          selectedNodeWorkflowReferenceValid={selectedNodeWorkflowReferenceValid}
        />
      )}
      <EditorPaneLayout
        onPresentationChange={(presentation) => {
          setPanePresentation(presentation);
          // As the pane's own drawer state did: a drawer does not stay open across docking.
          if (presentation !== "overlay") overlays.inspector.setOverlayOpen(false);
        }}
      >
        {docked ? defaultPalette : null}
        {/* `isolate` keeps canvas overlays below the inspector drawer on narrow workbenches. */}
        <EditorPaneMain className="isolate grid overflow-hidden">
          <main
            data-slot="workbench-canvas"
            className="relative grid min-h-0 overflow-hidden bg-background"
          >
            <div className="grid min-h-0 min-w-0 p-2">
              <div
                ref={containerRef}
                className="relative min-h-0 min-w-0"
                onPointerDownCapture={(event) => {
                  if (
                    overlays.inspector.collapsed &&
                    event.target instanceof Element &&
                    event.target.closest("[data-slot='workflow-builder-node']")
                  )
                    setHoldInspector(true);
                }}
                onPointerMoveCapture={(event) => {
                  nodeSearch.trackPointer(event);
                }}
                onPointerUpCapture={clearPendingConnectionAfterTargetClick}
                onPointerUp={() => {
                  completePendingNodeSnap();
                }}
                onPointerCancel={() => {
                  pendingNodeSnapRef.current = null;
                }}
                onContextMenuCapture={(event) => {
                  // The empty canvas offers the node search at the cursor; ports keep their menu.
                  if (!readOnly && isWorkflowWorkbenchEmptyCanvasTarget(event.target)) {
                    event.preventDefault();
                    event.stopPropagation();
                    setPortConnectionMenu(null);
                    nodeSearch.openAt(event.clientX, event.clientY);
                    return;
                  }
                  openPortConnectionMenu(event);
                }}
                onKeyDownCapture={(event) => {
                  // The workflow delete command owns Delete and Backspace on the canvas (#302), as
                  // graph-editor's GraphWorkbench owns them over its GraphCanvas: GraphCanvas's own
                  // delete never runs beside it, so the selection is removed once, as one step.
                  if (
                    event.target instanceof Element &&
                    event.currentTarget.contains(event.target) &&
                    event.target.closest("[data-slot='workflow-builder']") &&
                    getWorkflowWorkbenchKeyboardCommand(event.nativeEvent) === "delete"
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    runGraphCommand("delete");
                    return;
                  }
                  const onSurface =
                    event.target instanceof Element &&
                    event.target.matches("[data-slot='workflow-builder-surface']");
                  const contextKey =
                    event.key === "ContextMenu" || (event.shiftKey && event.key === "F10");
                  // Tab on the focused canvas itself opens the node search (#255); Shift+Tab, Tab
                  // from nodes, ports or fields and Tab inside the search keep ordinary traversal.
                  const tabKey =
                    event.key === "Tab" &&
                    !event.shiftKey &&
                    !event.altKey &&
                    !event.ctrlKey &&
                    !event.metaKey;
                  if (onSurface && !readOnly && (contextKey || tabKey)) {
                    event.preventDefault();
                    event.stopPropagation();
                    nodeSearch.openOnCanvas({ preferPointer: tabKey });
                    return;
                  }
                  if (contextKey) {
                    openPortConnectionMenu(event);
                  }
                }}
                onDoubleClickCapture={(event) => {
                  if (!readOnly && isWorkflowWorkbenchEmptyCanvasTarget(event.target)) {
                    event.preventDefault();
                    event.stopPropagation();
                    nodeSearch.openAt(event.clientX, event.clientY);
                    return;
                  }
                  startNodeRenameFromDoubleClick(event);
                }}
                onDragOver={handleTemplateDragOver}
                onDrop={handleTemplateDrop}
              >
                <WorkflowBuilder
                  className={cn(
                    "flex h-full min-h-0 min-w-0 flex-col [&>[data-slot='workflow-builder-surface']]:flex-1 [&>[data-slot='workflow-builder-surface']]:basis-0",
                    // Keep parameter names readable before abbreviating secondary type text.
                    "[&_[data-slot='workflow-node-port']]:max-w-[80%] [&_[data-slot='workflow-node-port']]:shrink-0 [&_[data-slot='workflow-node-port-meta']]:shrink",
                  )}
                  nodes={uiNodes}
                  edges={uiEdges}
                  groups={document.groups}
                  // Wire ties (#168): graph-editor owns the tie gestures, routing and reveal.
                  {...wireTies.canvasProps}
                  selectedNodeId={primarySelectedNodeId}
                  selectedEdgeId={primarySelectedEdgeId}
                  selectedGroupId={primarySelectedGroupId}
                  selectedNodeIds={selection.nodeIds}
                  selectedEdgeIds={selection.edgeIds}
                  selectedGroupIds={selection.groupIds}
                  hiddenNodeIds={hiddenNodeIds}
                  hiddenEdgeIds={hiddenEdgeIds}
                  readOnly={readOnly}
                  showMiniMap
                  showPortColumnHeaders={false}
                  showNodeCategory={false}
                  surfaceGestures={canvasSurfaceGestures}
                  measurePorts="dom"
                  surfaceHeight="auto"
                  // JSON value editors render natively inside the node (graph-editor composition seams).
                  renderMinimizedNodeContent={({ node }) => {
                    const workflowNode = documentContext.nodeById.get(node.id);
                    return workflowNode && isWorkflowEditorJsonPrimitiveNode(workflowNode) ? (
                      <WorkflowJsonPrimitiveNodeValueControl
                        node={workflowNode}
                        readOnly={readOnly}
                        onValueChange={updateWorkflowJsonPrimitiveNodeValue}
                      />
                    ) : null;
                  }}
                  // One geometry model (#48): graph-editor sizes nodes from these options.
                  getNodeBodyHeight={(node) =>
                    getWorkflowEditorNodeBodyHeight(node, {
                      objectConstructorExpressions: objectConstructorExpressionDrafts,
                    })
                  }
                  getNodeWidth={(node) =>
                    getWorkflowEditorNodeWidth(node, {
                      objectConstructorExpressions: objectConstructorExpressionDrafts,
                      objectConstructorExpression: () => {
                        const workflowNode = documentContext.nodeById.get(node.id);
                        return workflowNode
                          ? formatWorkflowEditorObjectConstructorExpression(workflowNode)
                          : undefined;
                      },
                    })
                  }
                  renderNodeBody={({ node }) => {
                    const workflowNode = documentContext.nodeById.get(node.id);
                    if (!workflowNode) return null;
                    if (isWorkflowEditorJsonPrimitiveNode(workflowNode)) {
                      return (
                        <WorkflowJsonPrimitiveNodeValueControl
                          node={workflowNode}
                          readOnly={readOnly}
                          onValueChange={updateWorkflowJsonPrimitiveNodeValue}
                        />
                      );
                    }
                    if (!isWorkflowEditorDynamicPortNode(workflowNode)) return null;
                    const addAction = (
                      <WorkflowDynamicPortAddAction
                        document={document}
                        node={workflowNode}
                        readOnly={readOnly}
                        commit={(nextDocument) => commitDocument(nextDocument)}
                      />
                    );
                    return isWorkflowEditorObjectConstructorNode(workflowNode) ? (
                      <div className="grid gap-1">
                        <WorkflowObjectConstructorExpressionControl
                          node={workflowNode}
                          readOnly={readOnly}
                          onDraftChange={updateWorkflowObjectConstructorExpressionDraft}
                          onValueChange={updateWorkflowObjectConstructorExpressionValue}
                        />
                        {addAction}
                      </div>
                    ) : (
                      addAction
                    );
                  }}
                  // One action surface per node: graph-editor's built-in node menu (#46).
                  {...(chrome?.nodeControls === "hidden"
                    ? {}
                    : {
                        getNodeMenuItems: (node: { id: string }) => [
                          // Nested levels open from the node menu (#47, #94, #257): a workflow
                          // reference, an iteration body or a composition. A level that cannot
                          // open stays listed, disabled, with its state.
                          ...(() => {
                            const workflowNode = documentContext.nodeById.get(node.id);
                            const action = workflowNode
                              ? getWorkflowWorkbenchNestedAction(workflowNode, nestedOpeners)
                              : undefined;
                            if (!action) return [];
                            const open = action.open;
                            return [
                              {
                                id: action.id,
                                label: action.status ? (
                                  <span className="grid" title={action.reason}>
                                    <span>{action.label}</span>
                                    <span className="text-xs text-muted-foreground">
                                      {action.status}
                                    </span>
                                  </span>
                                ) : (
                                  action.label
                                ),
                                ...(open ? { onSelect: () => open() } : { disabled: true }),
                              },
                            ];
                          })(),
                          ...(readOnly
                            ? []
                            : [
                                {
                                  id: "rename",
                                  label: "Rename",
                                  onSelect: () => {
                                    emitSelectionState({
                                      nodeIds: [node.id],
                                      edgeIds: [],
                                      primary: { type: "node", id: node.id },
                                    });
                                    // Start after the menu closes and returns focus to its trigger,
                                    // so the field keeps focus instead of committing on blur.
                                    startNodeRenameAfterMenuFocusReturn(node.id);
                                  },
                                },
                                ...(documentContext.nodeById.get(node.id) &&
                                isWorkflowEditorComposedNode(documentContext.nodeById.get(node.id)!)
                                  ? [
                                      {
                                        id: "restore-composition",
                                        label: "Restore composition",
                                        onSelect: () => restoreComposition(node.id),
                                      },
                                    ]
                                  : []),
                                {
                                  id: "delete",
                                  label: "Delete",
                                  destructive: true,
                                  onSelect: () => deleteNode(node.id),
                                },
                              ]),
                        ],
                      })}
                  // Inline rename replaces the header title in place (no portal, #46).
                  renderNodeTitle={({ node }) => {
                    const workflowNode =
                      node.id === renamingNodeId && !readOnly
                        ? documentContext.nodeById.get(node.id)
                        : undefined;
                    return workflowNode ? (
                      <WorkflowNodeRenameControl
                        node={workflowNode}
                        onCancel={() => setRenamingNodeId(null)}
                        onCommit={(nodeId, label) => {
                          setRenamingNodeId(null);
                          updateWorkflowNodeLabel(nodeId, label);
                        }}
                      />
                    ) : undefined;
                  }}
                  renderPortContent={({ node, port, direction }) => {
                    const workflowNode = documentContext.nodeById.get(node.id);
                    if (!workflowNode) return null;
                    const field = inlinePortField(
                      inspectorFieldsForNode(nodeTemplates, workflowNode),
                      direction,
                      port.id,
                      workflowNode.data,
                    );
                    if (
                      field &&
                      !(
                        direction === "input" &&
                        documentContext.getIncomingEdgeToPort(node.id, port.id)
                      )
                    ) {
                      return (
                        <InlinePortField
                          field={field}
                          node={workflowNode}
                          readOnly={readOnly}
                          onCommit={(data) =>
                            commitDocument(updateWorkflowEditorNode(document, node.id, { data }))
                          }
                        />
                      );
                    }
                    return isWorkflowEditorDynamicPortNode(workflowNode)
                      ? renderWorkflowDynamicPortControl({
                          document,
                          node: workflowNode,
                          portId: port.id,
                          direction,
                          readOnly,
                          commit: (nextDocument) => commitDocument(nextDocument),
                        })
                      : null;
                  }}
                  minZoom={workflowEditorMinZoom}
                  maxZoom={workflowEditorMaxZoom}
                  viewport={document.viewport}
                  toolbarLabel="Workflow"
                  onNodesChange={(changedNodes) => {
                    if (!readOnly) {
                      // Build on the changes this event already made (#302): GraphCanvas reports
                      // from the rendered graph, which still holds what an earlier change removed.
                      const current = getLatestDocument();
                      const currentNodeIds = new Set(current.nodes.map((node) => node.id));
                      const nodes = changedNodes.filter(
                        (node) =>
                          currentNodeIds.has(node.id) || !documentContext.nodeById.has(node.id),
                      );
                      const nodeIds = new Set(nodes.map((node) => node.id));
                      const movedNodeIds = nodes
                        .filter((node) => {
                          const currentNode = documentContext.nodeById.get(node.id);
                          return (
                            currentNode && (currentNode.x !== node.x || currentNode.y !== node.y)
                          );
                        })
                        .map((node) => node.id);
                      // A tie whose whole bundle moves together (a group or multi-node drag or
                      // nudge) moves with it (#168).
                      const nextDocument = normalizeWorkflowEditorDocument(
                        followWorkflowEditorWireTiesToNodes(current, {
                          ...current,
                          nodes: keepDesignPresentation(
                            fromUiWorkflowBuilderNodes(nodes, current.nodes),
                            documentContext.nodeById,
                          ),
                          edges: current.edges.filter(
                            (edge) =>
                              nodeIds.has(edge.sourceNodeId) && nodeIds.has(edge.targetNodeId),
                          ),
                        }),
                      ).document;
                      // Snapping each member separately distorts a group or multi-selection.
                      if (movedNodeIds.length !== 1) {
                        pendingNodeSnapRef.current = null;
                        commitDocument(nextDocument);
                        return;
                      }
                      const snappedDocument = snapWorkflowEditorNodePositionToCompatiblePort(
                        nextDocument,
                        movedNodeIds[0]!,
                        { typeDefinitions },
                      );
                      const pendingSnap = pendingNodeSnapRef.current ?? {
                        document: snappedDocument,
                        nodeIds: new Set<string>(),
                      };
                      pendingSnap.document = snappedDocument;

                      for (const nodeId of movedNodeIds) {
                        pendingSnap.nodeIds.add(nodeId);
                      }

                      pendingNodeSnapRef.current = pendingSnap;

                      commitDocument(snappedDocument);
                    }
                  }}
                  getNodeDragGroupIds={(nodeId) => {
                    const groupId = getWorkflowEditorNodeGroupId(document, nodeId);
                    const group = groupId
                      ? document.groups?.find((candidate) => candidate.id === groupId)
                      : undefined;
                    return group?.nodeIds ?? [nodeId];
                  }}
                  onNodePointerSelect={(nodeId) => {
                    const groupId = getWorkflowEditorNodeGroupId(document, nodeId);
                    return groupId ? { type: "group", id: groupId } : undefined;
                  }}
                  onEdgesChange={(edges) => {
                    if (!readOnly) {
                      const uiCreatedEdge = edges.find(
                        (edge) => !documentContext.edgeById.has(edge.id),
                      );

                      if (uiCreatedEdge) {
                        commitWorkflowEditorConnection(uiCreatedEdge, { fromUiCreatedEdge: true });
                        return;
                      }

                      // Build on the changes this event already made (#302), such as a removed
                      // node's connections, instead of writing back the rendered graph.
                      commitDocument((current) => {
                        const currentEdgeIds = new Set(current.edges.map((edge) => edge.id));
                        return normalizeWorkflowEditorDocument({
                          ...current,
                          edges: keepDesignPresentation(
                            fromUiWorkflowBuilderEdges(
                              edges.filter((edge) => currentEdgeIds.has(edge.id)),
                              current.edges,
                            ),
                            documentContext.edgeById,
                          ),
                        }).document;
                      });
                    }
                  }}
                  onViewportChange={(viewport) => {
                    commitViewportChange(viewport);
                  }}
                  onSelectionStateChange={(nextSelection) => {
                    emitSelectionState(nextSelection);
                  }}
                  onConnectionStart={() => {
                    connectionInProgressRef.current = true;
                    dismissConversion();
                  }}
                  onConnectionCancel={() => {
                    connectionInProgressRef.current = false;
                  }}
                  onConnectionDrop={openNodeSearchFromConnectionDrop}
                  getNodeDropOnEdge={getWorkflowNodeDropOnEdge}
                  onNodeDropOnEdge={insertWorkflowNodeDropOnEdge}
                  getEdgeMenuItems={getWorkflowEdgeMenuItems}
                  isConnectionValid={isWorkflowConnectionValid}
                  onConnectionReject={announceWorkflowConnectionRejection}
                  showConnectionRejectionStatus={false}
                  onConnectionComplete={(connection) => {
                    connectionInProgressRef.current = false;
                    if (!readOnly) {
                      commitWorkflowEditorConnection(connection);
                      return true;
                    }
                  }}
                  onDoubleClick={() => {
                    // Double-click (or double-tap) a node to open the level it leads to (#257).
                    openSelectedNestedLevel();
                  }}
                />
                {conversionOffer && !readOnly ? (
                  <WorkflowConnectionConversionOffer
                    offer={conversionOffer}
                    onChoose={chooseConversion}
                    onDismiss={dismissConversion}
                  />
                ) : null}
                {portConnectionMenu ? (
                  <WorkflowPortConnectionMenu
                    document={document}
                    menu={portConnectionMenu}
                    typeDefinitions={typeDefinitions}
                    connectionBridges={connectionBridges}
                    onClose={() => setPortConnectionMenu(null)}
                    onConnect={(connection) => {
                      setPortConnectionMenu(null);
                      commitWorkflowEditorConnection(connection);
                    }}
                    onConvert={(request, choice) => {
                      setPortConnectionMenu(null);
                      if (!connectionBridges.apply(request, choice)) {
                        setAnnouncement(`${choice.label} no longer fits this connection.`);
                      }
                    }}
                    onCreateNode={() => openConnectedNodeSearch(portConnectionMenu)}
                  />
                ) : null}
                {chrome?.nodeControls === "hidden" ? null : (
                  <>
                    <WorkflowGroupOverlays
                      document={document}
                      readOnly={readOnly}
                      selectedGroupId={primarySelectedGroupId}
                      zoom={document.viewport?.zoom ?? 1}
                      onDeleteGroup={(groupId) => {
                        emitSelectionState({
                          nodeIds: [],
                          edgeIds: [],
                          groupIds: [groupId],
                          primary: { type: "group", id: groupId },
                        });
                        commitDocument(
                          removeWorkflowEditorSelection(document, {
                            nodeIds: [],
                            edgeIds: [],
                            groupIds: [groupId],
                            primary: { type: "group", id: groupId },
                          }),
                        );
                      }}
                      onMoveGroup={(groupId, delta) => {
                        commitDocument(moveWorkflowEditorGroup(document, groupId, delta));
                      }}
                      onRenameGroup={(groupId, label) => {
                        const nextLabel = label.trim();
                        if (nextLabel) {
                          commitDocument(
                            updateWorkflowEditorGroup(document, groupId, { label: nextLabel }),
                          );
                        }
                      }}
                      onSelectGroup={(groupId) => {
                        emitSelectionState({
                          nodeIds: [],
                          edgeIds: [],
                          groupIds: [groupId],
                          primary: { type: "group", id: groupId },
                        });
                      }}
                      onToggleGroupMinimized={(groupId) => {
                        const group = document.groups?.find(
                          (candidate) => candidate.id === groupId,
                        );
                        if (group) {
                          commitDocument(
                            updateWorkflowEditorGroup(document, groupId, {
                              minimized: group.minimized !== true,
                            }),
                          );
                        }
                      }}
                      onUngroupGroup={(groupId) => {
                        const group = document.groups?.find(
                          (candidate) => candidate.id === groupId,
                        );
                        const nextDocument = ungroupWorkflowEditorGroup(document, groupId);
                        commitDocument(nextDocument);
                        emitSelectionState(
                          {
                            nodeIds: group?.nodeIds ?? [],
                            edgeIds: [],
                            ...(group?.nodeIds[0]
                              ? { primary: { type: "node", id: group.nodeIds[0] } }
                              : {}),
                          },
                          nextDocument,
                        );
                      }}
                    />
                    <WorkflowSelectionOverlay
                      document={document}
                      marquee={null}
                      primaryNodeId={primarySelectedNodeId}
                      selection={selection}
                    />
                  </>
                )}
                {typeof chrome?.palette === "function"
                  ? chrome.palette(workbenchController)
                  : docked
                    ? null
                    : defaultPalette}
                {typeof chrome?.inspector === "function"
                  ? chrome.inspector(workbenchController)
                  : null}
              </div>
            </div>
          </main>
        </EditorPaneMain>
        {typeof chrome?.inspector === "function" || chrome?.inspector === "hidden" ? null : (
          <WorkflowWorkbenchInspectorPane
            controller={workbenchController}
            execution={execution}
            humanTasks={humanTasks}
            id={inspectorPaneId}
            panel={holdInspector ? { ...overlays.inspector, collapsed: true } : overlays.inspector}
            renderExecutionDetails={renderExecutionDetails}
          />
        )}
      </EditorPaneLayout>
      {nodeSearch.request ? (
        <WorkflowNodeSearchMenu
          document={document}
          request={nodeSearch.request}
          templates={nodeTemplates}
          typeDefinitions={typeDefinitions}
          restoreFocusTarget={nodeSearch.returnFocusTarget}
          onClose={nodeSearch.close}
          onCreate={(candidate) => {
            const request = nodeSearch.request;
            nodeSearch.close();
            if (!request) {
              return;
            }
            if (request.connection) {
              // Inserted into the connection the search was opened from, centred where it opened.
              if (
                candidate.bridge &&
                !connectionBridges.apply(request.connection, candidate.bridge, {
                  position: request.position,
                })
              ) {
                setAnnouncement(`${candidate.bridge.label} no longer fits this connection.`);
              }
            } else if (request.origin) {
              addConnectedTemplateNode(
                candidate.template,
                request.position,
                request.origin,
                candidate.port?.id,
              );
            } else {
              addTemplateNode(candidate.template, request.position);
            }
          }}
        />
      ) : null}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-slot="workflow-workbench-announcer"
        className="sr-only"
      >
        {announcement}
      </div>
    </div>
  );
}

export function WorkflowWorkbenchCanvas<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
>({
  controller,
  className,
}: {
  controller: WorkflowWorkbenchController<TNodeData, TEdgeData, TTemplateData>;
  className?: string;
}) {
  return (
    <WorkflowWorkbench
      className={className}
      document={controller.document}
      readOnly={controller.readOnly}
      selectedNodeIds={controller.selection.nodeIds}
      selectedEdgeIds={controller.selection.edgeIds}
      selectedGroupIds={controller.selection.groupIds}
      nodeTemplates={controller.configuration.nodeTemplates}
      typeDefinitions={controller.configuration.typeDefinitions}
      portTypeColors={controller.configuration.portTypeColors}
      documentReferences={controller.configuration.documentReferences}
      chrome={{ toolbar: "hidden", palette: "hidden", inspector: "hidden" }}
      onDocumentChange={controller.actions.updateDocument}
      onSelectionChange={controller.configuration.onSelectionChange}
      onSelectionStateChange={controller.actions.setSelection}
      onViewportChange={controller.configuration.onViewportChange}
      onOpenWorkflowReference={controller.configuration.onOpenWorkflowReference}
      onCreateWorkflowReference={controller.configuration.onCreateWorkflowReference}
      renderNodeTemplate={controller.configuration.renderNodeTemplate}
      renderInspector={controller.configuration.renderInspector}
      renderToolbarActions={controller.configuration.renderToolbarActions}
    />
  );
}

export function WorkflowWorkbenchNodeControls() {
  return null;
}
