import { useState } from "react";

import { Button, Input } from "@moritzbrantner/ui";

import {
  isWorkflowEditorHumanTaskNode,
  validateWorkflowEditorHumanTaskResponse,
  workflowEditorPortTypeSource,
  type CompiledWorkflowHumanTask,
  type WorkflowEditorHumanApprovalResponse,
  type WorkflowEditorHumanInputResponse,
  type WorkflowEditorTypeDefinition,
} from "../core";

/**
 * A waiting human task of a connected run (#105). The host reads it from Workflow Engine
 * (`listPendingTasks`) and answers through it (`respondToTask`); the editor never stores waits.
 */
export type WorkflowWorkbenchPendingHumanTask = {
  runId: string;
  nodeId: string;
  taskId: string;
  humanTask: CompiledWorkflowHumanTask;
  /** The value that reached the task, shown as its context. */
  request?: unknown;
  since?: string;
};

export type WorkflowWorkbenchHumanTaskResponse =
  | WorkflowEditorHumanApprovalResponse
  | WorkflowEditorHumanInputResponse;

/** Host wiring for pending human tasks of connected runs (#105). */
export type WorkflowWorkbenchHumanTasks = {
  pending: readonly WorkflowWorkbenchPendingHumanTask[];
  /**
   * Submits a validated answer; the host authorizes the responder and resumes the same run.
   * A rejected promise is shown to the person (for example a stale or already answered task).
   */
  respond: (
    task: WorkflowWorkbenchPendingHumanTask,
    response: WorkflowWorkbenchHumanTaskResponse,
  ) => void | Promise<unknown>;
  /**
   * Why pending tasks cannot be read right now, for example an unreachable host. Shown instead of
   * claiming that nothing is waiting.
   */
  error?: string;
};

function formatContext(value: unknown) {
  if (value === undefined) return undefined;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/** Shows a node's pending task with its context and lets a person answer it. */
export function WorkflowPendingHumanTaskPanel({
  task,
  respond,
  readOnly,
  nodeLabel,
  typeDeclarations,
  typeDefinitions,
}: {
  task: WorkflowWorkbenchPendingHumanTask;
  /** Names the waiting node when the panel is shown outside its node's inspector. */
  nodeLabel?: string;
  respond: WorkflowWorkbenchHumanTasks["respond"];
  readOnly: boolean;
  typeDeclarations?: string;
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
}) {
  const [comment, setComment] = useState("");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const context = formatContext(task.request);
  const humanTask = task.humanTask;
  const responseTypeSource =
    humanTask.kind === "input" ? workflowEditorPortTypeSource(humanTask.responseType) : undefined;

  const parseValue = () => {
    if (responseTypeSource === "string") return draft;
    try {
      return JSON.parse(draft) as unknown;
    } catch {
      return draft;
    }
  };
  const inputResponse: WorkflowEditorHumanInputResponse | undefined =
    humanTask.kind === "input"
      ? { value: parseValue(), ...(comment.trim() ? { comment: comment.trim() } : {}) }
      : undefined;
  const problems =
    inputResponse && draft.trim() !== ""
      ? validateWorkflowEditorHumanTaskResponse(humanTask, inputResponse, {
          typeDeclarations,
          typeDefinitions,
        })
      : [];

  const submit = async (response: WorkflowWorkbenchHumanTaskResponse) => {
    setBusy(true);
    setError(null);
    try {
      await respond(task, response);
      setSent(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };
  const disabled = readOnly || busy || sent;

  return (
    <section
      aria-label={nodeLabel ? `Pending task ${nodeLabel}` : "Pending task"}
      data-slot="workflow-pending-human-task"
      data-task-id={task.taskId}
      className="grid gap-2 border-b border-border p-3 text-xs"
    >
      <div className="font-medium">
        {nodeLabel ? `${nodeLabel} · ` : ""}Waiting for a person · run {task.runId}
      </div>
      <p className="text-sm">{humanTask.prompt}</p>
      {context ? (
        <pre
          aria-label="Task context"
          className="max-h-40 overflow-auto rounded bg-muted p-2 font-mono text-[11px]"
        >
          {context}
        </pre>
      ) : null}
      {humanTask.kind === "input" ? (
        <label className="grid gap-1">
          <span>
            Value <code className="text-muted-foreground">{responseTypeSource}</code>
          </span>
          <Input
            aria-label="Task value"
            value={draft}
            disabled={disabled}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
          {problems.map((problem) => (
            <span key={problem} role="alert" className="text-destructive">
              {problem}
            </span>
          ))}
        </label>
      ) : null}
      <Input
        aria-label="Task comment"
        placeholder="Comment (optional)"
        value={comment}
        disabled={disabled}
        onChange={(event) => setComment(event.currentTarget.value)}
      />
      <div className="flex flex-wrap gap-2">
        {humanTask.kind === "approval" ? (
          <>
            <Button
              type="button"
              size="sm"
              disabled={disabled}
              onClick={() =>
                void submit({
                  decision: "approved",
                  ...(comment.trim() ? { comment: comment.trim() } : {}),
                })
              }
            >
              Approve
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() =>
                void submit({
                  decision: "rejected",
                  ...(comment.trim() ? { comment: comment.trim() } : {}),
                })
              }
            >
              Reject
            </Button>
          </>
        ) : (
          <Button
            type="button"
            size="sm"
            disabled={disabled || draft.trim() === "" || problems.length > 0}
            onClick={() => inputResponse && void submit(inputResponse)}
          >
            Submit value
          </Button>
        )}
      </div>
      {sent ? <p role="status">Answer sent. The host resumes the same run.</p> : null}
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}

/**
 * Pending human tasks in the inspector (#105): the selected node's tasks, or every pending task
 * while nothing is selected. A selected human task node without a task says why: no connected
 * host (static Pages authors and compiles tasks only), an unreadable host, or nothing waiting.
 */
export function WorkflowHumanTasksSection({
  humanTasks,
  nodes,
  selectedNode,
  showAll,
  typeDeclarations,
  typeDefinitions,
}: {
  humanTasks: WorkflowWorkbenchHumanTasks | undefined;
  nodes: readonly { id: string; label: string }[];
  selectedNode: { id: string; label: string; kind?: string } | null | undefined;
  /** Lists every pending task; used while nothing is selected. */
  showAll: boolean;
  typeDeclarations?: string;
  typeDefinitions?: readonly WorkflowEditorTypeDefinition[];
}) {
  const tasks = selectedNode
    ? (humanTasks?.pending ?? []).filter((task) => task.nodeId === selectedNode.id)
    : showAll
      ? (humanTasks?.pending ?? [])
      : [];
  const isHumanTaskNode = selectedNode ? isWorkflowEditorHumanTaskNode(selectedNode) : false;
  const labelOf = (nodeId: string) => nodes.find((node) => node.id === nodeId)?.label ?? nodeId;

  return (
    <>
      {humanTasks?.error && (isHumanTaskNode || (!selectedNode && showAll)) ? (
        <p role="alert" className="border-b border-border p-3 text-xs text-destructive">
          Pending tasks are unavailable: {humanTasks.error}
        </p>
      ) : null}
      {humanTasks
        ? tasks.map((task) => (
            <WorkflowPendingHumanTaskPanel
              key={`${task.runId}:${task.taskId}`}
              task={task}
              respond={humanTasks.respond}
              readOnly={false}
              {...(selectedNode ? {} : { nodeLabel: labelOf(task.nodeId) })}
              typeDeclarations={typeDeclarations}
              typeDefinitions={typeDefinitions}
            />
          ))
        : null}
      {isHumanTaskNode && tasks.length === 0 && !humanTasks?.error ? (
        <p
          data-slot="workflow-human-task-host-state"
          className="border-b border-border p-3 text-xs text-muted-foreground"
        >
          {humanTasks
            ? "No task of this node is waiting for a person."
            : "No workflow host is connected, so this task never waits for a person here. It is authored, validated and compiled; a connected host shows it when a run reaches it."}
        </p>
      ) : null}
    </>
  );
}
