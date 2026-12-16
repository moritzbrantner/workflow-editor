import {
  type Dispatch,
  type CSSProperties,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  clampWorkflowOverlayPosition,
  getWorkflowOverlayMaxHeight,
  getWorkflowPalettePinnedStyle,
  workflowWorkbenchOverlayMargin,
  type WorkflowWorkbenchOverlayPosition,
  type WorkflowWorkbenchPanelPlacement,
  type WorkflowWorkbenchPanelState,
} from "./overlay-position";
import type { WorkflowWorkbenchProps } from "./workbench-types";

type WorkflowOverlayDragState = {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startX: number;
  startY: number;
  width: number;
  height: number;
};

/** Keeps a dragged overlay inside the canvas as the window, canvas or overlay resizes. */
function useWorkflowWorkbenchOverlayPositionClamp(
  position: WorkflowWorkbenchOverlayPosition,
  setPosition: Dispatch<SetStateAction<WorkflowWorkbenchOverlayPosition>>,
  containerRef: RefObject<HTMLDivElement | null>,
  overlayRef: RefObject<HTMLDivElement | null>,
  overlayCollapsed: boolean,
  narrowOverlayLayout: boolean,
) {
  useEffect(() => {
    if (!position) {
      return;
    }

    const syncPosition = () => {
      setPosition((current) => {
        if (!current) {
          return current;
        }

        const next = clampWorkflowOverlayPosition(
          current,
          containerRef.current,
          overlayRef.current,
        );
        return next.x === current.x && next.y === current.y ? current : next;
      });
    };

    syncPosition();
    window.addEventListener("resize", syncPosition);

    const resizeObserver =
      typeof ResizeObserver === "function" ? new ResizeObserver(syncPosition) : null;
    if (containerRef.current) {
      resizeObserver?.observe(containerRef.current);
    }
    if (overlayRef.current) {
      resizeObserver?.observe(overlayRef.current);
    }

    return () => {
      window.removeEventListener("resize", syncPosition);
      resizeObserver?.disconnect();
    };
  }, [narrowOverlayLayout, overlayCollapsed, position !== null]);
}

/** Default docked width of the inspector pane in pixels. */
export const workflowWorkbenchInspectorDefaultSize = 320;
export const workflowWorkbenchPaletteDefaultSize = 284;

/**
 * Palette overlay position, collapse and drag state, and the inspector pane's collapse and size
 * state. The inspector is a docked `EditorPane` (an overlay drawer on narrow containers), so its
 * legacy overlay `position` is kept only for hosts that still read or control it.
 */
export function useWorkflowWorkbenchOverlayState({
  containerRef,
  nothingSelected,
  overlayBehavior,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  nothingSelected: boolean;
  overlayBehavior: WorkflowWorkbenchProps["overlayBehavior"];
}) {
  const paletteRef = useRef<HTMLDivElement | null>(null);
  const paletteDragRef = useRef<WorkflowOverlayDragState | null>(null);
  const [inspectorMinimized, setInspectorMinimized] = useState(false);
  const [inspectorPosition, setInspectorPosition] =
    useState<WorkflowWorkbenchOverlayPosition>(null);
  const [inspectorSize, setInspectorSize] = useState(workflowWorkbenchInspectorDefaultSize);
  const [narrowOverlayLayout, setNarrowOverlayLayout] = useState(false);
  const [paletteSize, setPaletteSize] = useState(workflowWorkbenchPaletteDefaultSize);
  const [paletteMinimized, setPaletteMinimized] = useState(false);
  const [paletteCorner, setPaletteCorner] = useState<WorkflowWorkbenchPanelPlacement>(
    overlayBehavior?.palette?.defaultPlacement ?? "top-left",
  );
  const [paletteDragging, setPaletteDragging] = useState(false);
  const [palettePosition, setPalettePosition] = useState<WorkflowWorkbenchOverlayPosition>(null);
  const palettePanelBehavior = overlayBehavior?.palette;
  const inspectorPanelBehavior = overlayBehavior?.inspector;
  const effectivePaletteSize = palettePanelBehavior?.controlledState?.size ?? paletteSize;
  const effectivePaletteMinimized =
    palettePanelBehavior?.controlledState?.minimized ?? paletteMinimized;
  const effectivePaletteCorner =
    palettePanelBehavior?.controlledState?.placement ??
    paletteCorner ??
    palettePanelBehavior?.defaultPlacement ??
    "top-left";
  const effectivePalettePosition =
    palettePanelBehavior?.controlledState?.position === undefined
      ? palettePosition
      : palettePanelBehavior.controlledState.position;
  const effectiveInspectorMinimized =
    inspectorPanelBehavior?.controlledState?.minimized ?? inspectorMinimized;
  const effectiveInspectorPosition =
    inspectorPanelBehavior?.controlledState?.position === undefined
      ? inspectorPosition
      : inspectorPanelBehavior.controlledState.position;
  const effectiveInspectorSize = inspectorPanelBehavior?.controlledState?.size ?? inspectorSize;
  // With nothing selected the panel stays collapsed until the user opens document settings (#91).
  const [documentSettingsOpen, setDocumentSettingsOpen] = useState(false);
  // The inspector's drawer on narrow workbenches (overlay presentation) opens independently of
  // `collapsed`; it is controlled so commands such as Test can open it (#107).
  const [inspectorOverlayOpen, setInspectorOverlayOpen] = useState(false);
  const inspectorCollapsed = nothingSelected ? !documentSettingsOpen : effectiveInspectorMinimized;

  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return;
    }

    const mediaQuery = window.matchMedia("(max-width: 767px)");
    const syncOverlayLayout = () => setNarrowOverlayLayout(mediaQuery.matches);

    syncOverlayLayout();
    mediaQuery.addEventListener("change", syncOverlayLayout);
    return () => mediaQuery.removeEventListener("change", syncOverlayLayout);
  }, []);

  useWorkflowWorkbenchOverlayPositionClamp(
    palettePosition,
    setPalettePosition,
    containerRef,
    paletteRef,
    paletteMinimized,
    narrowOverlayLayout,
  );

  const startOverlayDrag = (
    event: ReactPointerEvent<HTMLDivElement>,
    overlay: HTMLDivElement | null,
    dragRef: MutableRefObject<WorkflowOverlayDragState | null>,
    setDragging: (dragging: boolean) => void,
  ) => {
    if (
      event.button !== 0 ||
      !(event.target instanceof Element) ||
      event.target.closest(
        "button, input, textarea, select, [contenteditable='true'], [role='textbox'], [data-slot='dropdown-menu-content']",
      )
    ) {
      return;
    }

    const containerRect = containerRef.current?.getBoundingClientRect();
    const overlayRect = overlay?.getBoundingClientRect();
    if (!containerRect || !overlayRect) {
      return;
    }

    const startPosition = clampWorkflowOverlayPosition(
      {
        x: overlayRect.left - containerRect.left,
        y: overlayRect.top - containerRect.top,
      },
      containerRef.current,
      overlay,
      { width: overlayRect.width, height: overlayRect.height },
    );

    dragRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: startPosition.x,
      startY: startPosition.y,
      width: overlayRect.width,
      height: overlayRect.height,
    };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  };

  const updateOverlayDrag = (
    event: ReactPointerEvent<HTMLDivElement>,
    overlay: HTMLDivElement | null,
    dragRef: MutableRefObject<WorkflowOverlayDragState | null>,
    setPosition: (position: WorkflowWorkbenchOverlayPosition) => void,
  ) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }

    const nextPosition = clampWorkflowOverlayPosition(
      {
        x: drag.startX + event.clientX - drag.startClientX,
        y: drag.startY + event.clientY - drag.startClientY,
      },
      containerRef.current,
      overlay,
      { width: drag.width, height: drag.height },
    );

    setPosition(nextPosition);
    event.preventDefault();
    event.stopPropagation();
  };

  const completeOverlayDrag = (
    event: ReactPointerEvent<HTMLDivElement>,
    dragRef: MutableRefObject<WorkflowOverlayDragState | null>,
    setDragging: (dragging: boolean) => void,
  ) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }

    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    event.preventDefault();
    event.stopPropagation();
  };

  const startPaletteDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    startOverlayDrag(event, paletteRef.current, paletteDragRef, setPaletteDragging);
  };

  const updatePaletteDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    updateOverlayDrag(event, paletteRef.current, paletteDragRef, setPalettePositionState);
  };

  const completePaletteDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    completeOverlayDrag(event, paletteDragRef, setPaletteDragging);
  };

  const reportPaletteChange = (patch: WorkflowWorkbenchPanelState) => {
    palettePanelBehavior?.onStateChange?.({
      minimized: effectivePaletteMinimized,
      placement: effectivePaletteCorner,
      position: effectivePalettePosition,
      size: effectivePaletteSize,
      ...patch,
    });
  };

  const setPaletteMinimizedState = (minimized: boolean) => {
    setPaletteMinimized(minimized);
    reportPaletteChange({ minimized });
  };

  const setPalettePositionState = (position: WorkflowWorkbenchOverlayPosition) => {
    setPalettePosition(position);
    reportPaletteChange({ position });
  };

  const setPalettePlacementState = (placement: WorkflowWorkbenchPanelPlacement) => {
    setPaletteCorner(placement);
    setPalettePosition(null);
    reportPaletteChange({ placement, position: null });
  };

  const setPaletteSizeState = (size: number) => {
    setPaletteSize(size);
    reportPaletteChange({ size });
  };

  const setInspectorMinimizedState = (minimized: boolean) => {
    setInspectorMinimized(minimized);
    inspectorPanelBehavior?.onStateChange?.({
      minimized,
      position: effectiveInspectorPosition,
      size: effectiveInspectorSize,
    });
  };

  const setInspectorPositionState = (position: WorkflowWorkbenchOverlayPosition) => {
    setInspectorPosition(position);
    inspectorPanelBehavior?.onStateChange?.({
      minimized: effectiveInspectorMinimized,
      position,
      size: effectiveInspectorSize,
    });
  };

  const setInspectorSizeState = (size: number) => {
    setInspectorSize(size);
  };

  const commitInspectorSize = (size: number) => {
    setInspectorSize(size);
    inspectorPanelBehavior?.onStateChange?.({
      minimized: effectiveInspectorMinimized,
      position: effectiveInspectorPosition,
      size,
    });
  };

  // With nothing selected, collapsing and expanding toggles document settings instead (#91).
  const setInspectorCollapsedState = (collapsed: boolean) => {
    if (nothingSelected) {
      setDocumentSettingsOpen(!collapsed);
      return;
    }
    setInspectorMinimizedState(collapsed);
  };

  const paletteOverlayPosition: CSSProperties = effectivePalettePosition
    ? {
        left: effectivePalettePosition.x,
        maxHeight: getWorkflowOverlayMaxHeight(effectivePalettePosition.y),
        top: effectivePalettePosition.y,
      }
    : {
        ...getWorkflowPalettePinnedStyle(effectivePaletteCorner),
        maxHeight: `calc(100% - ${workflowWorkbenchOverlayMargin * 2}px)`,
      };

  return {
    palette: {
      ref: paletteRef,
      size: effectivePaletteSize,
      setSize: setPaletteSizeState,
      dragging: paletteDragging,
      minimized: effectivePaletteMinimized,
      placement: effectivePaletteCorner,
      position: effectivePalettePosition,
      style: paletteOverlayPosition,
      setMinimized: setPaletteMinimizedState,
      setPlacement: setPalettePlacementState,
      setPosition: setPalettePositionState,
      startDrag: startPaletteDrag,
      updateDrag: updatePaletteDrag,
      completeDrag: completePaletteDrag,
    },
    inspector: {
      collapsed: inspectorCollapsed,
      minimized: effectiveInspectorMinimized,
      position: effectiveInspectorPosition,
      size: effectiveInspectorSize,
      setCollapsed: setInspectorCollapsedState,
      overlayOpen: inspectorOverlayOpen,
      setOverlayOpen: setInspectorOverlayOpen,
      /**
       * Opens document settings, shown once nothing is selected, docked or as the narrow drawer
       * (the Test command, #107).
       */
      openDocumentSettings: () => {
        setDocumentSettingsOpen(true);
        setInspectorOverlayOpen(true);
      },
      setMinimized: setInspectorMinimizedState,
      setPosition: setInspectorPositionState,
      setSize: setInspectorSizeState,
      commitSize: commitInspectorSize,
    },
  };
}

export type WorkflowWorkbenchOverlayState = ReturnType<typeof useWorkflowWorkbenchOverlayState>;
