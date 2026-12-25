import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button, cn } from "@moritzbrantner/ui";
import { ArrowRightIcon, XIcon } from "lucide-react";

import type {
  WorkflowEditorConnectionInput,
  WorkflowEditorDocument,
  WorkflowEditorEdge,
  WorkflowEditorTypeDefinition,
} from "../core";
import {
  describeMissingWorkflowConnectionConversion,
  describeRefusedWorkflowConnectionTypes,
  getWorkflowEdgeBridgeRequest,
  isWorkflowConnectionConvertibleRejection,
  type WorkflowConnectionBridgeChoice,
  type WorkflowConnectionBridgePlacement,
  type WorkflowConnectionBridgeRequest,
  type WorkflowWorkbenchConnectionBridges,
} from "./connection-bridge-model";

function describePort(label: string, type: string | undefined) {
  return type ? `${label} (${type})` : label;
}

/**
 * The explicit list of bridge choices (#256): one button per subject and port pair, naming the
 * template or node and the ports it would connect, so an ambiguous mapping is always the user's
 * choice.
 */
export function WorkflowConnectionBridgeChoices({
  choices,
  disabled = false,
  label,
  onChoose,
}: {
  choices: readonly WorkflowConnectionBridgeChoice[];
  disabled?: boolean;
  label: string;
  onChoose: (choice: WorkflowConnectionBridgeChoice) => void;
}) {
  return (
    <ul aria-label={label} className="grid gap-1" data-slot="workflow-connection-bridge-choices">
      {choices.map((choice) => {
        const input = describePort(choice.inputLabel, choice.inputType);
        const output = describePort(choice.outputLabel, choice.outputType);
        return (
          <li key={choice.id}>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled}
              data-slot="workflow-connection-bridge-choice"
              className="h-auto w-full flex-col items-start gap-0.5 py-1.5 text-left whitespace-normal"
              onClick={() => onChoose(choice)}
            >
              {/* The name is the visible text with "Insert" and "to" for assistive tech. */}
              <span className="font-medium">
                <span className="sr-only">Insert </span>
                {choice.label}
              </span>
              <span className="flex flex-wrap items-center gap-1 text-xs font-normal text-muted-foreground">
                {input}
                <ArrowRightIcon aria-hidden="true" className="size-3" />
                <span className="sr-only"> to </span>
                {output}
              </span>
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The selected edge's insertion command (#256): every catalog template whose ports fit both ends,
 * one choice per port pair. Choosing one replaces the edge with the node and two edges in one
 * undoable edit; the inspector is only the precise entry point, the split itself is canvas state.
 */
export function WorkflowConnectionInsertionSection<TEdgeData>({
  connectionBridges,
  edge,
}: {
  connectionBridges: WorkflowWorkbenchConnectionBridges;
  edge: WorkflowEditorEdge<TEdgeData>;
}) {
  const headingId = useId();
  const request = useMemo(
    () => getWorkflowEdgeBridgeRequest(edge),
    // The request only depends on the edge's identity and endpoints.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [edge.id, edge.sourceNodeId, edge.sourcePortId, edge.targetNodeId, edge.targetPortId],
  );
  const choices = connectionBridges.find(request);

  return (
    <section
      aria-labelledby={headingId}
      className="grid gap-2 px-4 pb-4"
      data-slot="workflow-connection-insertion"
    >
      <h3 id={headingId} className="text-sm font-medium">
        Insert node
      </h3>
      {choices.length ? (
        <>
          <p className="text-xs text-muted-foreground">
            Templates whose ports fit both ends of this connection.
          </p>
          <WorkflowConnectionBridgeChoices
            choices={choices}
            label="Nodes that fit this connection"
            onChoose={(choice) => connectionBridges.apply(request, choice)}
          />
        </>
      ) : (
        <p className="text-xs text-muted-foreground">
          No template in the catalog fits both ends of this connection.
        </p>
      )}
    </section>
  );
}

/**
 * Bridge choices waiting for the user: a refused connection that registered templates can convert,
 * or a node or template dropped on a connection with several legal port pairs.
 */
export type WorkflowConnectionBridgeOfferState = {
  request: WorkflowConnectionBridgeRequest;
  /** Heading; defaults to "Insert a conversion?". */
  title?: string;
  /** Accessible name of the choice list; defaults to "Registered conversions". */
  choicesLabel?: string;
  /** Why the offer opened, such as the canonical reason a direct connection was refused. */
  message: string;
  choices: readonly WorkflowConnectionBridgeChoice[];
  /** Move focus to the first choice (a keyboard attempt). */
  focus: boolean;
  /** Client point to open at, such as a drop point; without it the offer sits below the canvas. */
  anchor?: { x: number; y: number };
  /** Where the chosen bridge leaves its nodes. */
  placement?: WorkflowConnectionBridgePlacement;
  /** Runs when the user dismisses the offer (not when the document changes under it). */
  onDismiss?: () => void;
};

/**
 * Turns a refused connection into an explicit conversion offer (#256) when catalog templates can
 * bridge it, or into a clear diagnostic when none can; `offerChoices` opens the same offer for any
 * other set of bridge choices. Nothing changes the document until the user picks a choice; the
 * offer closes on any document change.
 */
export function useWorkflowConnectionConversionOffer<TNodeData, TEdgeData>({
  connectionBridges,
  document,
  setAnnouncement,
  typeDefinitions,
}: {
  connectionBridges: WorkflowWorkbenchConnectionBridges;
  document: WorkflowEditorDocument<TNodeData, TEdgeData>;
  setAnnouncement: (message: string) => void;
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
}) {
  const [offer, setOffer] = useState<WorkflowConnectionBridgeOfferState | null>(null);
  const offerRef = useRef(offer);
  offerRef.current = offer;
  /** Why the last connection was refused, when there is nothing to offer instead. */
  const [refusal, setRefusal] = useState<string | null>(null);

  useEffect(() => {
    setOffer(null);
    setRefusal(null);
  }, [document]);

  /** Opens explicit bridge choices and announces them. */
  const offerChoices = (state: WorkflowConnectionBridgeOfferState) => {
    setOffer(state);
    const count =
      state.choices.length === 1 ? "One choice is" : `${state.choices.length} choices are`;
    setAnnouncement(`${state.message} ${count} available.`);
  };

  /** Announces the refusal; opens an offer when registered conversions fit. */
  const offerConversion = ({
    connection,
    input,
    message,
    reason,
    replacingEdgeId,
  }: {
    connection: WorkflowEditorConnectionInput;
    input: "pointer" | "keyboard";
    message: string;
    reason: string | undefined;
    replacingEdgeId?: string;
  }) => {
    if (!isWorkflowConnectionConvertibleRejection(reason)) {
      setOffer(null);
      setRefusal(message);
      setAnnouncement(message);
      return;
    }
    const request = { connection, ...(replacingEdgeId ? { replacingEdgeId } : {}) };
    const choices = connectionBridges.find(request);
    if (choices.length === 0) {
      setOffer(null);
      setRefusal(
        (reason === "type-mismatch" &&
          describeRefusedWorkflowConnectionTypes(document, connection, typeDefinitions)) ||
          message,
      );
      setAnnouncement(
        `${message} ${describeMissingWorkflowConnectionConversion(document, connection, typeDefinitions)}`,
      );
      return;
    }
    setRefusal(null);
    setOffer({ request, message, choices, focus: input === "keyboard" });
    setAnnouncement(
      `${message} ${choices.length === 1 ? "One registered conversion is" : `${choices.length} registered conversions are`} available.`,
    );
  };

  const chooseConversion = (choice: WorkflowConnectionBridgeChoice) => {
    if (!offer) {
      return;
    }
    if (!connectionBridges.apply(offer.request, choice, offer.placement)) {
      setAnnouncement(`${choice.label} no longer fits this connection.`);
      // As dismissed: a dropped node stays where it was released (#300).
      offer.onDismiss?.();
    }
    setOffer(null);
  };

  const dismissConversion = useCallback(() => {
    const current = offerRef.current;
    if (!current) {
      return;
    }
    offerRef.current = null;
    setOffer(null);
    current.onDismiss?.();
  }, []);

  const dismissRefusal = useCallback(() => setRefusal(null), []);

  return {
    connectionRefusal: refusal,
    dismissRefusal,
    conversionOffer: offer,
    offerChoices,
    offerConversion,
    chooseConversion,
    dismissConversion,
  };
}

/**
 * Shows why a connection was refused, below the canvas, until the next press or Escape. The
 * workbench announcer reads the reason out, so this is not a second live region.
 */
export function WorkflowConnectionRefusal({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: () => void;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const ownerDocument = rootRef.current?.ownerDocument;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    ownerDocument?.addEventListener("keydown", closeOnEscape);
    ownerDocument?.addEventListener("pointerdown", onDismiss, true);
    return () => {
      ownerDocument?.removeEventListener("keydown", closeOnEscape);
      ownerDocument?.removeEventListener("pointerdown", onDismiss, true);
    };
  }, [onDismiss]);

  return (
    <div
      ref={rootRef}
      data-slot="workflow-connection-refusal"
      className="pointer-events-none absolute bottom-3 left-1/2 z-30 grid w-max max-w-[min(30rem,calc(100%-1.5rem))] -translate-x-1/2 gap-0.5 rounded-md border border-l-4 border-destructive bg-popover px-3 py-2 text-popover-foreground shadow-md"
    >
      <p className="text-sm font-medium">These ports cannot be connected</p>
      <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{message}</p>
    </div>
  );
}

/**
 * Explicit bridge choices: after a refused connection, the validator's reason and the registered
 * conversions (below the canvas); after an ambiguous drop on a connection, the port pairs (at the
 * drop point). Nothing is inserted until a choice is activated; Escape, Dismiss or (when anchored)
 * a press outside leaves the document unchanged.
 */
export function WorkflowConnectionConversionOffer({
  offer,
  onChoose,
  onDismiss,
}: {
  offer: WorkflowConnectionBridgeOfferState;
  onChoose: (choice: WorkflowConnectionBridgeChoice) => void;
  onDismiss: () => void;
}) {
  const headingId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const anchored = Boolean(offer.anchor);

  useLayoutEffect(() => {
    const element = rootRef.current;
    if (!element || !offer.anchor || !globalThis.window) {
      return;
    }
    const bounds = element.getBoundingClientRect();
    element.style.left = `${Math.max(8, Math.min(offer.anchor.x, window.innerWidth - bounds.width - 8))}px`;
    element.style.top = `${Math.max(8, Math.min(offer.anchor.y, window.innerHeight - bounds.height - 8))}px`;
  }, [offer]);

  useEffect(() => {
    if (offer.focus) {
      rootRef.current
        ?.querySelector<HTMLElement>("[data-slot='workflow-connection-bridge-choice']")
        ?.focus();
    }
  }, [offer]);

  useEffect(() => {
    const ownerDocument = rootRef.current?.ownerDocument;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onDismiss();
      }
    };
    const closeOnPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node && rootRef.current?.contains(event.target))) {
        onDismiss();
      }
    };
    ownerDocument?.addEventListener("keydown", closeOnEscape);
    if (anchored) {
      ownerDocument?.addEventListener("pointerdown", closeOnPointerDown, true);
    }
    return () => {
      ownerDocument?.removeEventListener("keydown", closeOnEscape);
      ownerDocument?.removeEventListener("pointerdown", closeOnPointerDown, true);
    };
  }, [anchored, onDismiss]);

  const content = (
    <div
      ref={rootRef}
      role="group"
      aria-labelledby={headingId}
      data-slot="workflow-connection-conversion-offer"
      data-anchored={anchored ? "true" : undefined}
      className={cn(
        "pointer-events-auto grid gap-2 rounded-md border bg-popover p-3 text-popover-foreground shadow-md",
        anchored
          ? "fixed z-[30000] w-[min(20rem,calc(100vw-1rem))]"
          : "absolute bottom-3 left-1/2 z-30 w-[min(22rem,calc(100%-1.5rem))] -translate-x-1/2",
      )}
      style={anchored ? { left: offer.anchor!.x, top: offer.anchor!.y } : undefined}
      // A portalled offer still bubbles through the canvas in React; keep its presses its own.
      onPointerDown={anchored ? (event) => event.stopPropagation() : undefined}
      onMouseDown={anchored ? (event) => event.stopPropagation() : undefined}
      onClick={anchored ? (event) => event.stopPropagation() : undefined}
      onDoubleClick={anchored ? (event) => event.stopPropagation() : undefined}
      onContextMenu={
        anchored
          ? (event) => {
              event.preventDefault();
              event.stopPropagation();
            }
          : undefined
      }
    >
      <div className="flex items-start justify-between gap-2">
        <div className="grid gap-0.5">
          <h2 id={headingId} className="text-sm font-medium">
            {offer.title ?? "Insert a conversion?"}
          </h2>
          <p className="text-xs text-muted-foreground">{offer.message}</p>
        </div>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={anchored ? "Dismiss port choice" : "Dismiss conversion offer"}
          onClick={onDismiss}
        >
          <XIcon aria-hidden="true" />
        </Button>
      </div>
      <WorkflowConnectionBridgeChoices
        choices={offer.choices}
        label={offer.choicesLabel ?? "Registered conversions"}
        onChoose={onChoose}
      />
    </div>
  );

  const ownerDocument = globalThis.document;
  return anchored && ownerDocument?.body ? createPortal(content, ownerDocument.body) : content;
}
