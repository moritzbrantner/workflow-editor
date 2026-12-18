import { useMemo, useRef } from "react";

import {
  getWorkflowExecutionNodePresentation,
  type WorkflowExecutionSnapshot,
} from "../core-execution";
import {
  getWorkflowEditorEdgeRunValue,
  type WorkflowEditorRunEndpoint,
} from "../core-execution-values";
import { workflowEditorPortTypeSource } from "../core-type-source";
import type {
  WorkflowEditorDocument,
  WorkflowEditorEdge,
  WorkflowEditorTypeDefinition,
} from "../core-types";
import {
  WorkflowRunEvidenceNote,
  WorkflowRunValueBody,
  type WorkflowWorkbenchArtifactAccess,
} from "./outputs-panel";

const maxPinnedRuns = 16;

/**
 * The document a shown run executed: the snapshot's `runDocument`, or else the document the
 * workbench showed when it first received the run. Pins live in memory only, never in the
 * document, its history or its saved versions.
 */
export function useWorkflowExecutionRunDocument(
  execution: WorkflowExecutionSnapshot | null | undefined,
  document: WorkflowEditorDocument<unknown, unknown>,
): WorkflowEditorDocument<unknown, unknown> | undefined {
  const pins = useRef(new Map<string, WorkflowEditorDocument<unknown, unknown>>());
  if (!execution) return undefined;
  if (execution.runDocument) return execution.runDocument;
  const pinned = pins.current.get(execution.runId);
  if (pinned) return pinned;
  pins.current.set(execution.runId, document);
  if (pins.current.size > maxPinnedRuns) {
    pins.current.delete(pins.current.keys().next().value!);
  }
  return document;
}

function describeEndpoint(endpoint: WorkflowEditorRunEndpoint) {
  const type = endpoint.type ? `: ${workflowEditorPortTypeSource(endpoint.type)}` : "";
  return `${endpoint.nodeLabel} · ${endpoint.portLabel}${type}`;
}

function describeState(endpoint: WorkflowEditorRunEndpoint) {
  return endpoint.state
    ? getWorkflowExecutionNodePresentation({
        state: endpoint.state,
        ...(endpoint.attempt === undefined ? {} : { attempt: endpoint.attempt }),
      }).label
    : "No run state";
}

const problemAvailabilities = new Set(["failed", "cancelled"]);

/**
 * What flowed through the selected Connection in the shown run (#258): its typed value, a bounded
 * preview, a file with provenance and verified download, or why there is none, with real or
 * simulated evidence, staleness against the run's design and the value's lineage. Read-only.
 */
export function WorkflowEdgeRunValue({
  execution,
  edge,
  document,
  typeDefinitions,
  artifactAccess,
}: {
  execution: WorkflowExecutionSnapshot | null | undefined;
  edge: WorkflowEditorEdge<unknown>;
  document: WorkflowEditorDocument<unknown, unknown>;
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
  artifactAccess?: WorkflowWorkbenchArtifactAccess;
}) {
  const model = useMemo(
    () =>
      execution
        ? getWorkflowEditorEdgeRunValue(document, execution, edge, { typeDefinitions })
        : undefined,
    [document, edge, execution, typeDefinitions],
  );

  if (!execution || !model) {
    return (
      <section
        aria-label="Connection value"
        data-slot="workflow-edge-run-value"
        data-availability="no-run"
        className="grid gap-1.5 border-b border-border p-3 text-xs"
      >
        <div className="font-medium">Connection value</div>
        <p className="text-muted-foreground">
          No run value. A connected workflow host shows the value that flowed through this
          connection after a run; this editor does not execute workflows.
        </p>
      </section>
    );
  }

  const rows: Array<[string, string]> = [
    ["From", describeEndpoint(model.source)],
    ["To", describeEndpoint(model.target)],
    ...(model.target.fanIn > 1
      ? [["Fan-in", `One of ${model.target.fanIn} connections into this input`] as [string, string]]
      : []),
    ["Source state", describeState(model.source)],
    // A file's provenance below names its own attempt and time.
    ...(model.attempt !== undefined && model.value?.kind !== "artifact"
      ? [["Value attempt", String(model.attempt)] as [string, string]]
      : []),
    ...(model.producedAt && model.value?.kind !== "artifact"
      ? [["Produced", model.producedAt] as [string, string]]
      : []),
    ...(model.edge
      ? [
          [
            "Transfer",
            `${model.edge.state}${model.edge.summary ? ` · ${model.edge.summary}` : ""}`,
          ] as [string, string],
        ]
      : []),
  ];
  const artifact = model.value?.kind === "artifact" ? model.value.artifact : undefined;
  const showLineage = !!artifact || model.consumers.length > 1;

  return (
    <section
      aria-label="Connection value"
      data-slot="workflow-edge-run-value"
      data-run-id={model.runId}
      data-availability={model.availability}
      data-value-kind={model.value?.kind}
      data-type-check={model.value?.typeCheck}
      data-evidence={model.evidence ?? "unspecified"}
      data-stale={model.stale ? "true" : "false"}
      className="grid gap-1.5 border-b border-border p-3 text-xs"
    >
      <div className="font-medium">
        Value in {model.mode === "historical" ? "past run" : "run"} {model.runId}
      </div>
      <WorkflowRunEvidenceNote evidence={model.evidence} subject="connection values" />
      {model.stale ? (
        <p
          data-slot="workflow-edge-run-value-stale"
          className="font-medium text-amber-700 dark:text-amber-400"
        >
          {`Stale: ${model.stale} This value is from run ${model.runId}, not from the current design.`}
        </p>
      ) : null}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {model.availability === "value" && model.value ? (
        <WorkflowRunValueBody
          value={model.value}
          label={`${model.source.portLabel} value`}
          typed={!!model.source.type}
          document={document}
          access={artifactAccess}
        />
      ) : null}
      {model.availability === "truncated" && model.preview ? (
        <pre className="max-h-48 overflow-auto rounded bg-muted p-2 text-[11px] leading-snug break-all whitespace-pre-wrap">
          {`${model.preview.text}\n…`}
        </pre>
      ) : null}
      {model.message ? (
        <p
          {...(problemAvailabilities.has(model.availability) ? { role: "alert" } : {})}
          className={
            problemAvailabilities.has(model.availability)
              ? "text-destructive"
              : "text-muted-foreground"
          }
        >
          {model.message}
        </p>
      ) : null}
      {showLineage ? (
        <div aria-label="Lineage" role="group" className="grid gap-1 pt-1">
          <div className="font-medium">Lineage</div>
          <p className="text-muted-foreground">
            {`Produced by ${model.source.nodeLabel} · ${model.source.portLabel}${
              (artifact?.provenance.attempt ?? model.attempt) !== undefined
                ? ` · attempt ${artifact?.provenance.attempt ?? model.attempt}`
                : ""
            }${artifact ? ` in run ${artifact.provenance.runId}` : ""}`}
          </p>
          <ul className="grid gap-0.5" aria-label="Delivered to">
            {model.consumers.map((consumer) => (
              <li
                key={consumer.edgeId}
                data-edge-id={consumer.edgeId}
                className="flex flex-wrap gap-x-1"
              >
                <span>{`→ ${consumer.nodeLabel} · ${consumer.portLabel}`}</span>
                <span className="text-muted-foreground">{`(${describeState(consumer)})`}</span>
                {consumer.edgeId === model.edgeId ? (
                  <span className="text-muted-foreground">this connection</span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
