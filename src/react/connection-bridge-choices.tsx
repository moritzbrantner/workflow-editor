import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { Button } from "@moritzbrantner/ui";
import { ArrowRightIcon, XIcon } from "lucide-react";

import type {
  WorkflowEditorConnectionInput,
  WorkflowEditorDocument,
  WorkflowEditorEdge,
  WorkflowEditorTypeDefinition,
} from "../core";
import {
  describeMissingWorkflowConnectionConversion,
  type WorkflowConnectionBridgeChoice,
  type WorkflowConnectionBridgeRequest,
  type WorkflowWorkbenchConnectionBridges,
} from "./connection-bridge-model";

function describePort(label: string, type: string | undefined) {
  return type ? `${label} (${type})` : label;
}

/**
 * The explicit list of bridge choices (#256): one button per template and port pair, naming the
 * template and the ports it would connect, so an ambiguous mapping is always the user's choice.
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
                {choice.templateLabel}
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
    () => ({
      connection: {
        sourceNodeId: edge.sourceNodeId,
        sourcePortId: edge.sourcePortId,
        targetNodeId: edge.targetNodeId,
        targetPortId: edge.targetPortId,
      },
      replacingEdgeId: edge.id,
    }),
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

/** A refused connection that registered templates can convert, waiting for the user's choice. */
export type WorkflowConnectionConversionOfferState = {
  request: WorkflowConnectionBridgeRequest;
  /** The canonical reason the direct connection was refused. */
  message: string;
  choices: readonly WorkflowConnectionBridgeChoice[];
  /** Move focus to the first choice (a keyboard attempt). */
  focus: boolean;
};

/** Refusals a conversion node can resolve; structural ones (cycles, occupied inputs) cannot. */
const convertibleWorkflowConnectionRejections = new Set<string | undefined>([
  "type-mismatch",
  "payload-mode-mismatch",
  "media-type-mismatch",
]);

/**
 * Turns a refused connection into an explicit conversion offer (#256) when catalog templates can
 * bridge it, or into a clear diagnostic when none can. Nothing changes the document until the
 * user picks a conversion; the offer closes on any document change.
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
  const [offer, setOffer] = useState<WorkflowConnectionConversionOfferState | null>(null);

  useEffect(() => {
    setOffer(null);
  }, [document]);

  /** Announces the refusal; returns the offer it opened, if any. */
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
    if (!convertibleWorkflowConnectionRejections.has(reason)) {
      setOffer(null);
      setAnnouncement(message);
      return;
    }
    const request = { connection, ...(replacingEdgeId ? { replacingEdgeId } : {}) };
    const choices = connectionBridges.find(request);
    if (choices.length === 0) {
      setOffer(null);
      setAnnouncement(
        `${message} ${describeMissingWorkflowConnectionConversion(document, connection, typeDefinitions)}`,
      );
      return;
    }
    setOffer({ request, message, choices, focus: input === "keyboard" });
    setAnnouncement(
      `${message} ${choices.length === 1 ? "One registered conversion is" : `${choices.length} registered conversions are`} available.`,
    );
  };

  const chooseConversion = (choice: WorkflowConnectionBridgeChoice) => {
    if (!offer) {
      return;
    }
    if (!connectionBridges.apply(offer.request, choice)) {
      setAnnouncement(`${choice.templateLabel} no longer fits this connection.`);
    }
    setOffer(null);
  };

  const dismissConversion = useCallback(() => setOffer(null), []);

  return { conversionOffer: offer, offerConversion, chooseConversion, dismissConversion };
}

/**
 * Shown after a refused connection when catalog templates can bridge it: the validator's reason
 * and the explicit conversions. Nothing is inserted until a choice is activated; Escape or
 * Dismiss leaves the document unchanged.
 */
export function WorkflowConnectionConversionOffer({
  offer,
  onChoose,
  onDismiss,
}: {
  offer: WorkflowConnectionConversionOfferState;
  onChoose: (choice: WorkflowConnectionBridgeChoice) => void;
  onDismiss: () => void;
}) {
  const headingId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);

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
    ownerDocument?.addEventListener("keydown", closeOnEscape);
    return () => ownerDocument?.removeEventListener("keydown", closeOnEscape);
  }, [onDismiss]);

  return (
    <div
      ref={rootRef}
      role="group"
      aria-labelledby={headingId}
      data-slot="workflow-connection-conversion-offer"
      className="pointer-events-auto absolute bottom-3 left-1/2 z-30 grid w-[min(22rem,calc(100%-1.5rem))] -translate-x-1/2 gap-2 rounded-md border bg-popover p-3 text-popover-foreground shadow-md"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="grid gap-0.5">
          <h2 id={headingId} className="text-sm font-medium">
            Insert a conversion?
          </h2>
          <p className="text-xs text-muted-foreground">{offer.message}</p>
        </div>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label="Dismiss conversion offer"
          onClick={onDismiss}
        >
          <XIcon aria-hidden="true" />
        </Button>
      </div>
      <WorkflowConnectionBridgeChoices
        choices={offer.choices}
        label="Registered conversions"
        onChoose={onChoose}
      />
    </div>
  );
}
