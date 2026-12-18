import { useState } from "react";

import { Button, Input } from "@moritzbrantner/ui";

import {
  addWorkflowEditorOutput,
  getWorkflowEditorOutputDeclarations,
  getWorkflowEditorOutputResults,
  isWorkflowExecutionArtifact,
  readWorkflowExecutionArtifact,
  removeWorkflowEditorOutput,
  validateWorkflowEditorOutputDraft,
  type WorkflowEditorOutputResult,
  type WorkflowEditorRunValue,
  type WorkflowExecutionArtifactReader,
} from "../core-workflow-outputs";
import type { WorkflowExecutionArtifact, WorkflowExecutionSnapshot } from "../core-execution";
import { workflowExecutionPortValuePreviewLength } from "../core-execution-values";
import { formatWorkflowEditorPortPayload } from "../core-payload";
import { workflowEditorPortTypeSource } from "../core-type-source";
import type { WorkflowEditorDocument, WorkflowEditorTypeDefinition } from "../core-types";

/**
 * A connected host's access to retained run artifacts (#102). The editor stores no files: it reads
 * bytes through `read` only when the user downloads, and offers `available` artifacts as typed
 * workflow inputs.
 */
export type WorkflowWorkbenchArtifactAccess = {
  read: WorkflowExecutionArtifactReader;
  /** Artifacts the host retains from earlier runs, selectable as inputs of compatible workflows. */
  available?: readonly WorkflowExecutionArtifact[];
};

/** Artifacts offered as input values: the shown run's file outputs and the host's retained ones. */
export function workflowRunArtifacts(
  execution: WorkflowExecutionSnapshot | undefined,
  access: WorkflowWorkbenchArtifactAccess | undefined,
): WorkflowExecutionArtifact[] {
  const seen = new Set<string>();
  return [
    ...Object.values(execution?.outputs ?? {}).filter(isWorkflowExecutionArtifact),
    ...(access?.available ?? []),
  ].filter((artifact) => !seen.has(artifact.artifactId) && !!seen.add(artifact.artifactId));
}

const maxPreviewLength = workflowExecutionPortValuePreviewLength;

/** A byte count as B, KB or MB. */
export function formatBytes(byteLength: number) {
  if (byteLength < 1024) return `${byteLength} B`;
  if (byteLength < 1024 * 1024) return `${(byteLength / 1024).toFixed(1)} KB`;
  return `${(byteLength / (1024 * 1024)).toFixed(1)} MB`;
}

function preview(value: unknown) {
  const text = JSON.stringify(value, null, 2) ?? String(value);
  return text.length > maxPreviewLength ? `${text.slice(0, maxPreviewLength)}\n…` : text;
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = window.document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.rel = "noopener";
  window.document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** A retained file's metadata and provenance, with a verified download through the host. */
export function WorkflowRunArtifactDetails({
  artifact,
  document,
  access,
}: {
  artifact: WorkflowExecutionArtifact;
  document: WorkflowEditorDocument<unknown, unknown>;
  access: WorkflowWorkbenchArtifactAccess | undefined;
}) {
  const [status, setStatus] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const name = artifact.name ?? artifact.artifactId;
  const producer = document.nodes.find((node) => node.id === artifact.provenance.nodeId);
  const provenance = artifact.provenance;
  const rows: Array<[string, string]> = [
    ["File", name],
    ["Media type", artifact.mediaType],
    ["Size", formatBytes(artifact.byteLength)],
    ...(artifact.sha256 ? [["SHA-256", artifact.sha256] as [string, string]] : []),
    [
      "Produced by",
      `${producer?.label ?? provenance.nodeId} · ${provenance.portId}${provenance.attempt ? ` · attempt ${provenance.attempt}` : ""}`,
    ],
    ["Run", provenance.runId],
    ...(provenance.workflowId
      ? [
          [
            "Workflow",
            `${provenance.workflowId}${provenance.workflowVersion === undefined ? "" : ` v${provenance.workflowVersion}`}`,
          ] as [string, string],
        ]
      : []),
    ...(provenance.producedAt ? [["Produced", provenance.producedAt] as [string, string]] : []),
  ];
  return (
    <div className="grid gap-1">
      {provenance.simulated ? (
        <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
          Simulated artifact from a mock operation, not a file produced by real execution.
        </p>
      ) : null}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-xs">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-all">{value}</dd>
          </div>
        ))}
      </dl>
      {access ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="justify-self-start"
          onClick={() => {
            setStatus({ tone: "info", text: "Downloading…" });
            readWorkflowExecutionArtifact(access.read, artifact).then(
              (blob) => {
                saveBlob(blob, name);
                setStatus({ tone: "info", text: `Downloaded ${name}.` });
              },
              (error: unknown) =>
                setStatus({
                  tone: "error",
                  text:
                    error instanceof Error ? error.message : "The host could not read the file.",
                }),
            );
          }}
        >
          Download {name}
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">
          Download unavailable: no workflow host is connected.
        </p>
      )}
      {status ? (
        <p
          role={status.tone === "error" ? "alert" : "status"}
          className={status.tone === "error" ? "text-xs text-destructive" : "text-xs"}
        >
          {status.text}
        </p>
      ) : null}
    </div>
  );
}

/**
 * A reported run value: a bounded JSON preview with copy, a file's metadata, provenance and
 * download, or why bytes and streams cannot be shown. Shared by run results and connection values.
 */
export function WorkflowRunValueBody({
  value,
  label,
  typed,
  document,
  access,
}: {
  value: WorkflowEditorRunValue;
  /** Names the copied value. */
  label: string;
  /** Whether a declared type exists, so an unchecked value was too large to check. */
  typed: boolean;
  document: WorkflowEditorDocument<unknown, unknown>;
  access: WorkflowWorkbenchArtifactAccess | undefined;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      {value.kind === "value" ? (
        <>
          <pre className="max-h-48 overflow-auto rounded bg-muted p-2 text-[11px] leading-snug">
            {preview(value.value)}
          </pre>
          {typeof navigator !== "undefined" && navigator.clipboard ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="justify-self-start"
              onClick={() =>
                navigator.clipboard
                  .writeText(JSON.stringify(value.value, null, 2))
                  .then(() => setCopied(true))
              }
            >
              {copied ? "Copied" : `Copy ${label}`}
            </Button>
          ) : null}
        </>
      ) : null}
      {value.kind === "artifact" ? (
        <WorkflowRunArtifactDetails artifact={value.artifact} document={document} access={access} />
      ) : null}
      {value.kind === "bytes" && value.byteLength !== undefined ? (
        <p className="text-xs text-muted-foreground">{formatBytes(value.byteLength)} of bytes</p>
      ) : null}
      {value.kind === "missing" && !value.diagnostic ? (
        <p className="text-xs text-muted-foreground">No value (optional).</p>
      ) : null}
      {value.diagnostic ? (
        <p role="alert" className="text-xs text-destructive">
          {value.diagnostic}
        </p>
      ) : null}
      {value.typeCheck === "unchecked" && value.kind === "value" && typed ? (
        <p className="text-xs text-muted-foreground">Too large to type-check in the editor.</p>
      ) : null}
    </>
  );
}

function OutputResult({
  result,
  document,
  access,
}: {
  result: WorkflowEditorOutputResult;
  document: WorkflowEditorDocument<unknown, unknown>;
  access: WorkflowWorkbenchArtifactAccess | undefined;
}) {
  return (
    <li
      aria-label={`Result ${result.label}`}
      data-output-kind={result.kind}
      data-type-check={result.typeCheck}
      className="grid gap-1 rounded-md border border-border p-2"
    >
      <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
        <span className="font-medium">{result.label}</span>
        {result.declaration ? (
          <code className="text-muted-foreground">
            {workflowEditorPortTypeSource(result.declaration.type)}
          </code>
        ) : null}
      </div>
      <WorkflowRunValueBody
        value={result}
        label={result.label}
        typed={!!result.declaration}
        document={document}
        access={access}
      />
    </li>
  );
}

/** The run's evidence: simulated results are always labelled as not real execution (5.17). */
export function WorkflowRunEvidenceNote({
  evidence,
  subject = "results",
}: {
  evidence: WorkflowExecutionSnapshot["evidence"];
  subject?: string;
}) {
  if (evidence === "simulated") {
    return (
      <p
        data-slot="workflow-run-evidence"
        data-evidence="simulated"
        className="text-xs font-medium text-amber-700 dark:text-amber-400"
      >
        {`Simulated ${subject} from an isolated test with mocked operations. They are not evidence of real execution.`}
      </p>
    );
  }
  if (evidence === "real") {
    return (
      <p
        data-slot="workflow-run-evidence"
        data-evidence="real"
        className="text-xs text-muted-foreground"
      >
        {`${subject[0]!.toUpperCase()}${subject.slice(1)} reported by the connected host.`}
      </p>
    );
  }
  return null;
}

const terminalStates = new Set(["succeeded", "failed", "cancelled", "skipped"]);

/** Results of a host-supplied run; nothing here enters the document or its history. */
export function WorkflowRunResults({
  document,
  typeDefinitions,
  execution,
  artifactAccess,
  nodeId,
}: {
  document: WorkflowEditorDocument<unknown, unknown>;
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
  execution: WorkflowExecutionSnapshot | undefined;
  artifactAccess?: WorkflowWorkbenchArtifactAccess;
  /** Only the outputs declared on this End node. */
  nodeId?: string;
}) {
  if (!execution) {
    return (
      <p className="text-xs text-muted-foreground">
        No run results. A connected workflow host shows output values and files here after a run;
        this editor does not execute workflows.
      </p>
    );
  }
  const results = getWorkflowEditorOutputResults(document, execution.outputs, {
    typeDefinitions,
  }).filter((result) => !nodeId || result.declaration?.nodeId === nodeId);
  return (
    <div
      className="grid gap-2"
      data-slot="workflow-run-results"
      data-run-id={execution.runId}
      data-evidence={execution.evidence ?? "unspecified"}
    >
      <div className="text-xs font-medium">
        Results of {execution.mode === "historical" ? "past run" : "run"} {execution.runId}
      </div>
      <WorkflowRunEvidenceNote evidence={execution.evidence} />
      {execution.maxWorkers ? (
        <p data-slot="workflow-run-workers" className="text-xs text-muted-foreground">
          {`Effective workers: up to ${execution.maxWorkers} at once, as reported by the runner.`}
        </p>
      ) : null}
      {execution.outputs === undefined ? (
        <p className="text-xs text-muted-foreground">
          {execution.state && !terminalStates.has(execution.state)
            ? "The run has not finished; output values appear when the host reports them."
            : "The host reported no output values for this run."}
        </p>
      ) : results.length === 0 ? (
        <p className="text-xs text-muted-foreground">No outputs.</p>
      ) : (
        <ul className="grid gap-2">
          {results.map((result) => (
            <OutputResult
              key={result.id}
              result={result}
              document={document}
              access={artifactAccess}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The document's typed outputs (End node input ports) and the latest host-supplied results, shown
 * in document settings next to inputs and triggers.
 */
export function WorkflowOutputsPanel({
  document,
  typeDefinitions,
  readOnly,
  execution,
  artifactAccess,
  updateDocument,
}: {
  document: WorkflowEditorDocument<unknown, unknown>;
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
  readOnly: boolean;
  execution?: WorkflowExecutionSnapshot;
  artifactAccess?: WorkflowWorkbenchArtifactAccess;
  updateDocument?: (document: WorkflowEditorDocument<unknown, unknown>) => void;
}) {
  const declarations = getWorkflowEditorOutputDeclarations(document);
  const [name, setName] = useState("");
  const [type, setType] = useState("");
  const draftError =
    name.trim() || type.trim()
      ? validateWorkflowEditorOutputDraft(
          document,
          { id: name.trim(), type: { kind: "typescript", source: type.trim() || "unknown" } },
          { typeDefinitions },
        )
      : undefined;
  const editable = !readOnly && !!updateDocument;
  const hasEnd = document.nodes.some((node) => node.kind === "control.end");

  return (
    <section aria-label="Outputs" className="grid gap-2 border-t p-4 text-sm">
      <h3 className="text-sm font-semibold">Outputs</h3>
      {declarations.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {hasEnd
            ? "Add input ports to an End node to declare named, typed workflow outputs."
            : "Add an End node to declare named, typed workflow outputs."}
        </p>
      ) : (
        <ul className="grid gap-1">
          {declarations.map((output) => (
            <li
              key={`${output.nodeId}:${output.id}`}
              aria-label={`Output ${output.label}`}
              className="flex flex-wrap items-center gap-x-2 text-xs"
            >
              <span className="font-medium">{output.label}</span>
              <code className="text-muted-foreground">
                {workflowEditorPortTypeSource(output.type)}
              </code>
              {output.payload ? (
                <span className="text-muted-foreground">
                  {formatWorkflowEditorPortPayload(output.payload)}
                </span>
              ) : null}
              {output.optional ? <span className="text-muted-foreground">optional</span> : null}
              {editable ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="ml-auto h-6 px-2"
                  aria-label={`Remove output ${output.label}`}
                  onClick={() => updateDocument(removeWorkflowEditorOutput(document, output))}
                >
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {editable && hasEnd ? (
        <form
          className="grid gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            if (draftError || !name.trim() || !type.trim()) return;
            updateDocument(
              addWorkflowEditorOutput(document, {
                id: name.trim(),
                type: { kind: "typescript", source: type.trim() },
              }),
            );
            setName("");
            setType("");
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="New output name"
              className="h-8 w-28"
              placeholder="name"
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
            />
            <Input
              aria-label="New output TypeScript type"
              className="h-8 min-w-0 flex-1 font-mono text-xs"
              placeholder="TypeScript type"
              value={type}
              onChange={(event) => setType(event.currentTarget.value)}
            />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={!!draftError || !name.trim() || !type.trim()}
            >
              Add output
            </Button>
          </div>
          {draftError ? (
            <span role="alert" className="text-xs text-destructive">
              {draftError}
            </span>
          ) : null}
        </form>
      ) : null}
      <h4 className="pt-1 text-xs font-semibold">Run results</h4>
      <WorkflowRunResults
        document={document}
        typeDefinitions={typeDefinitions}
        execution={execution}
        {...(artifactAccess ? { artifactAccess } : {})}
      />
    </section>
  );
}
