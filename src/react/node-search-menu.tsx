import {
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  type SyntheticEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { CircleSlashIcon, SearchIcon } from "lucide-react";
import { cn } from "@moritzbrantner/ui";

import {
  createWorkflowEditorDocumentContext,
  type WorkflowEditorDocument,
  type WorkflowEditorTypeDefinition,
} from "../core";
import {
  filterWorkflowNodeSearchCandidates,
  getWorkflowNodeSearchCandidates,
  type WorkflowNodeSearchCandidate,
  type WorkflowNodeSearchOrigin,
} from "./node-search-model";
import {
  describeWorkflowConnectionBridgeEnds,
  type WorkflowConnectionBridgeRequest,
} from "./connection-bridge-model";
import type { WorkflowWorkbenchPaletteItem } from "./palette-model";
import { getWorkflowEditorPointFromClient } from "./workbench-dom";
import type { WorkflowEditorPoint } from "./workbench-types";

/** Where a node search opened: the screen point it shows at and the graph point it creates at. */
export type WorkflowNodeSearchRequest = {
  clientX: number;
  clientY: number;
  /** Graph coordinates at the current pan and zoom. */
  position: WorkflowEditorPoint;
  /** Set when the search starts from a port: the chosen node connects to it. */
  origin?: WorkflowNodeSearchOrigin;
  /** Set when the search starts from a connection: the chosen node is inserted into it (#256). */
  connection?: WorkflowConnectionBridgeRequest;
};

/**
 * Opening state of the node search (#255). Every entry point (context menu, double-click, Tab,
 * the toolbar command, a port's menu) goes through `openAt` or `openOnCanvas`, so they share one
 * placement rule: screen point in, graph point at the current pan and zoom out.
 */
export function useWorkflowNodeSearch({
  containerRef,
  readOnly,
  zoom,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  readOnly: boolean;
  zoom: number;
}) {
  const [request, setRequest] = useState<WorkflowNodeSearchRequest | null>(null);
  const hoverPointRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (readOnly) {
      setRequest(null);
    }
  }, [readOnly]);

  const getSurface = () =>
    containerRef.current?.querySelector<HTMLElement>("[data-slot='workflow-builder-surface']") ??
    null;

  const openAt = (
    clientX: number,
    clientY: number,
    options: {
      origin?: WorkflowNodeSearchOrigin;
      connection?: WorkflowConnectionBridgeRequest;
      returnFocus?: HTMLElement | null;
    } = {},
  ) => {
    const position = getWorkflowEditorPointFromClient(containerRef.current, clientX, clientY, zoom);
    if (readOnly || !position) {
      return false;
    }
    const focused = globalThis.document?.activeElement;
    returnFocusRef.current =
      options.returnFocus ??
      (focused instanceof HTMLElement && focused !== globalThis.document.body ? focused : null);
    setRequest({
      clientX: Math.round(clientX),
      clientY: Math.round(clientY),
      position,
      ...(options.origin ? { origin: options.origin } : {}),
      ...(options.connection ? { connection: options.connection } : {}),
    });
    return true;
  };

  /** Opens at the pointer when it rests over the canvas, else at the canvas centre. */
  const openOnCanvas = (options: { preferPointer?: boolean } = {}) => {
    const rect = getSurface()?.getBoundingClientRect();
    if (!rect) {
      return false;
    }
    const hover = hoverPointRef.current;
    const useHover =
      options.preferPointer !== false &&
      hover &&
      hover.clientX >= rect.left &&
      hover.clientX <= rect.right &&
      hover.clientY >= rect.top &&
      hover.clientY <= rect.bottom;
    return openAt(
      useHover ? hover.clientX : rect.left + rect.width / 2,
      useHover ? hover.clientY : rect.top + rect.height / 2,
    );
  };

  return {
    request,
    openAt,
    openOnCanvas,
    close: () => setRequest(null),
    /** Remembers where a mouse or pen rests, for keyboard opening at the cursor. */
    trackPointer: (event: { clientX: number; clientY: number; pointerType: string }) => {
      if (event.pointerType !== "touch") {
        hoverPointRef.current = { clientX: event.clientX, clientY: event.clientY };
      }
    },
    returnFocusTarget: () =>
      returnFocusRef.current?.isConnected ? returnFocusRef.current : getSurface(),
  };
}

/**
 * The searchable "add node" menu opened at the cursor (#255): a combobox over the palette's
 * templates. Arrow keys move through valid candidates, Enter or a click creates the active one,
 * Escape or a press outside cancels without changing the document. Tab and Shift+Tab close it
 * and continue the page's focus order from the canvas, so it never traps focus.
 */
export function WorkflowNodeSearchMenu<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
>({
  document,
  request,
  templates,
  typeDefinitions,
  restoreFocusTarget,
  onClose,
  onCreate,
}: {
  document: WorkflowEditorDocument<TNodeData, TEdgeData>;
  request: WorkflowNodeSearchRequest;
  templates: ReadonlyArray<WorkflowWorkbenchPaletteItem<TTemplateData>>;
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
  /** Receives focus when the search closes without creating, and anchors Tab traversal. */
  restoreFocusTarget: () => HTMLElement | null | undefined;
  onClose: () => void;
  onCreate: (candidate: WorkflowNodeSearchCandidate<TTemplateData>) => void;
}) {
  const id = useId().replaceAll(":", "");
  const listboxId = `workflow-node-search-${id}-list`;
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  // Candidates depend on the document and origin, not the query: validate once per opening.
  const candidates = useMemo(
    () =>
      getWorkflowNodeSearchCandidates({
        document,
        templates,
        origin: request.origin,
        connection: request.connection,
        position: request.position,
        typeDefinitions,
      }),
    [document, request, templates, typeDefinitions],
  );
  const visible = useMemo(
    () => filterWorkflowNodeSearchCandidates(candidates, query),
    [candidates, query],
  );
  const enabledIndexes = visible.flatMap((candidate, index) =>
    candidate.disabledReason ? [] : [index],
  );
  const active = enabledIndexes.includes(activeIndex) ? activeIndex : (enabledIndexes[0] ?? -1);
  const originLabel = useMemo(() => {
    if (!request.origin) {
      return null;
    }
    const context = createWorkflowEditorDocumentContext(document);
    const node = context.nodeById.get(request.origin.nodeId);
    const port =
      request.origin.direction === "output"
        ? context.getOutputPort(request.origin.nodeId, request.origin.portId)
        : context.getInputPort(request.origin.nodeId, request.origin.portId);
    return `${node?.label ?? request.origin.nodeId} ${port?.label ?? request.origin.portId}`;
  }, [document, request.origin]);
  const connectionLabel = useMemo(() => {
    if (!request.connection) {
      return null;
    }
    const { source, target } = describeWorkflowConnectionBridgeEnds(
      document,
      request.connection.connection,
      typeDefinitions,
    );
    return `${source} → ${target}`;
  }, [document, request.connection, typeDefinitions]);
  const title = connectionLabel
    ? `Insert node into ${connectionLabel}`
    : originLabel
      ? `Add node connected to ${originLabel}`
      : "Add node";

  useLayoutEffect(() => {
    const element = rootRef.current;
    if (!element || !globalThis.window) {
      return;
    }
    const bounds = element.getBoundingClientRect();
    element.style.left = `${Math.max(8, Math.min(request.clientX, window.innerWidth - bounds.width - 8))}px`;
    element.style.top = `${Math.max(8, Math.min(request.clientY, window.innerHeight - bounds.height - 8))}px`;
    inputRef.current?.focus({ preventScroll: true });
  }, [request]);

  // Close on a press outside; focus returns to the canvas unless the press focused something else.
  useEffect(() => {
    const ownerDocument = rootRef.current?.ownerDocument;
    if (!ownerDocument) {
      return;
    }
    const closeOnPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) {
        return;
      }
      onClose();
    };
    ownerDocument.addEventListener("pointerdown", closeOnPointerDown, true);
    return () => ownerDocument.removeEventListener("pointerdown", closeOnPointerDown, true);
  }, [onClose]);

  useEffect(
    () => () => {
      // After the menu is gone, give focus back only if nothing else took it.
      const ownerDocument = globalThis.document;
      const focused = ownerDocument?.activeElement;
      if (!focused || focused === ownerDocument.body || !focused.isConnected) {
        restoreFocusTarget()?.focus({ preventScroll: true });
      }
    },
    // The target is resolved when the menu closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useLayoutEffect(() => {
    if (active < 0) {
      return;
    }
    globalThis.document
      ?.getElementById(`${listboxId}-${active}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [active, listboxId]);

  const moveActive = (step: number | "first" | "last") => {
    if (enabledIndexes.length === 0) {
      return;
    }
    if (step === "first" || step === "last") {
      setActiveIndex(enabledIndexes[step === "first" ? 0 : enabledIndexes.length - 1]!);
      return;
    }
    const position = Math.max(0, enabledIndexes.indexOf(active));
    const next = (position + step + enabledIndexes.length) % enabledIndexes.length;
    setActiveIndex(enabledIndexes[next]!);
  };

  const create = (candidate: WorkflowNodeSearchCandidate<TTemplateData> | undefined) => {
    if (!candidate || candidate.disabledReason) {
      return;
    }
    onCreate(candidate);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp":
        event.preventDefault();
        moveActive(event.key === "ArrowDown" ? 1 : -1);
        return;
      case "PageDown":
      case "PageUp":
        event.preventDefault();
        moveActive(event.key === "PageDown" ? "last" : "first");
        return;
      case "Enter":
        event.preventDefault();
        create(visible[active]);
        return;
      case "Escape":
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      case "Tab":
        // Hand focus back to the canvas before the browser moves it, so Tab continues from there.
        restoreFocusTarget()?.focus({ preventScroll: true });
        onClose();
        return;
    }
  };

  const stopPropagation = (event: SyntheticEvent) => event.stopPropagation();
  const ownerDocument = globalThis.document;
  if (!ownerDocument?.body) {
    return null;
  }

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-label={title}
      data-slot="workflow-node-search"
      data-node-search-mode={request.connection ? "insert" : request.origin ? "connect" : "create"}
      className="fixed z-[30000] grid w-72 gap-1 rounded-md bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
      style={{ left: Math.max(8, request.clientX), top: Math.max(8, request.clientY) }}
      onClick={stopPropagation}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onDoubleClick={stopPropagation}
      onKeyDown={stopPropagation}
      onMouseDown={stopPropagation}
      onPointerDown={stopPropagation}
    >
      {connectionLabel ? (
        <div className="truncate px-1.5 pt-1 text-[11px] text-muted-foreground">
          Inserts into {connectionLabel}
        </div>
      ) : originLabel ? (
        <div className="truncate px-1.5 pt-1 text-[11px] text-muted-foreground">
          Connects to {originLabel}
        </div>
      ) : null}
      <label className="flex items-center gap-1.5 rounded-sm border border-input bg-background px-1.5 focus-within:ring-2 focus-within:ring-ring/50">
        <SearchIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label={title}
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls={listboxId}
          aria-activedescendant={active >= 0 ? `${listboxId}-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder="Search nodes"
          value={query}
          className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
        />
      </label>
      <ul
        id={listboxId}
        role="listbox"
        aria-label="Node templates"
        className="grid max-h-72 gap-px overflow-y-auto"
      >
        {visible.length === 0 ? (
          <li role="presentation" className="px-1.5 py-1.5 text-sm text-muted-foreground">
            {candidates.length === 0
              ? request.connection
                ? "No node fits this connection"
                : request.origin
                  ? "No node can connect to this port"
                  : "No node templates"
              : "No matching nodes"}
          </li>
        ) : (
          visible.map((candidate, index) => (
            <li
              key={candidate.bridge?.id ?? `${candidate.template.id}:${candidate.port?.id ?? ""}`}
              id={`${listboxId}-${index}`}
              role="option"
              aria-selected={index === active}
              aria-disabled={candidate.disabledReason ? true : undefined}
              data-template-id={candidate.template.id}
              data-port-id={candidate.port?.id}
              data-input-port-id={candidate.bridge?.inputPortId}
              data-output-port-id={candidate.bridge?.outputPortId}
              title={candidate.disabledReason ?? candidate.template.description}
              className={cn(
                "grid min-w-0 cursor-pointer gap-0.5 rounded-sm px-1.5 py-1 text-sm",
                index === active && "bg-accent text-accent-foreground",
                candidate.disabledReason && "cursor-not-allowed text-muted-foreground",
              )}
              // Keep focus in the search field while choosing with the pointer.
              onPointerDown={(event) => event.preventDefault()}
              onMouseDown={(event) => event.preventDefault()}
              onPointerEnter={() => {
                if (!candidate.disabledReason) {
                  setActiveIndex(index);
                }
              }}
              onClick={() => create(candidate)}
            >
              <span className="flex min-w-0 items-baseline justify-between gap-2">
                <span className="truncate font-medium">{candidate.template.label}</span>
                <span className="flex-none truncate text-[11px] text-muted-foreground">
                  {candidate.bridge
                    ? `${candidate.bridge.inputLabel} → ${candidate.bridge.outputLabel}`
                    : candidate.port
                      ? `→ ${candidate.port.label}`
                      : candidate.categoryLabel}
                </span>
              </span>
              {candidate.disabledReason ? (
                <span
                  data-slot="workflow-node-search-diagnostic"
                  className="flex min-w-0 items-start gap-1 text-xs text-destructive"
                >
                  <CircleSlashIcon aria-hidden="true" className="mt-px size-3 shrink-0" />
                  <span className="min-w-0">{candidate.disabledReason}</span>
                </span>
              ) : candidate.bridge &&
                (candidate.bridge.inputType || candidate.bridge.outputType) ? (
                <span className="truncate text-[11px] text-muted-foreground">
                  {candidate.bridge.inputType ?? "any"} → {candidate.bridge.outputType ?? "any"}
                </span>
              ) : candidate.port?.typeLabel ? (
                <span className="truncate text-[11px] text-muted-foreground">
                  {candidate.port.typeLabel}
                </span>
              ) : null}
            </li>
          ))
        )}
      </ul>
    </div>,
    ownerDocument.body,
  );
}
