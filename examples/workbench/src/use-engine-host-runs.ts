import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { CompiledWorkflow } from "@moritzbrantner/workflow-editor/compiler";
import {
  createWorkflowEngineHttpResultsHost,
  createWorkflowEngineHttpRunHost,
  createWorkflowEngineHttpTriggerHost,
  type WorkflowEditorDocument,
  type WorkflowEditorTriggerStatus,
  type WorkflowExecutionArtifact,
  type WorkflowExecutionSnapshot,
  type WorkflowEngineHttpRunFollower,
  type WorkflowWorkbenchTestRunOptions,
  type WorkflowWorkbenchHumanTasks,
  type WorkflowWorkbenchPendingHumanTask,
} from "@moritzbrantner/workflow-editor";

import { describeTestRun, latestTriggeredRunId, readExampleEngineHostConfig } from "./engine-host";
import type { ExampleDocument } from "./node-templates";

/**
 * Runs, results, artifacts, human tasks and trigger activation of the connected Workflow Engine
 * host, as `WorkflowEditor` props. Without a host every prop is undefined.
 */
export function useEngineHostRuns({
  activeDocumentId,
  compile,
}: {
  activeDocumentId: string | undefined;
  compile: (document: WorkflowEditorDocument<unknown, unknown>) => CompiledWorkflow;
}) {
  // Trigger activation needs a connected Workflow Engine host (#91); static Pages has none.
  const [engineHost] = useState(readExampleEngineHostConfig);
  // Run results and artifact downloads come from the same host (#102). The latest run a trigger
  // started is shown for its document; without a host nothing claims a run or a file.
  const resultsHost = useMemo(
    () => (engineHost ? createWorkflowEngineHttpResultsHost(engineHost) : undefined),
    [engineHost],
  );
  const [runResults, setRunResults] = useState<Record<string, WorkflowExecutionSnapshot>>({});
  const [retainedArtifacts, setRetainedArtifacts] = useState<WorkflowExecutionArtifact[]>([]);
  const artifactAccess = useMemo(
    () => resultsHost?.artifactAccess(retainedArtifacts),
    [resultsHost, retainedArtifacts],
  );
  // Runs started from the Inputs panel, and their pending human tasks, come from the same host
  // (#105). The host persists each wait and resumes the same run once a person answers.
  const runHost = useMemo(
    () =>
      engineHost
        ? createWorkflowEngineHttpRunHost({
            ...engineHost,
            label: `Workflow Engine · ${new URL(engineHost.baseUrl).host}`,
          })
        : undefined,
    [engineHost],
  );
  const followers = useRef(new Map<string, WorkflowEngineHttpRunFollower>());
  const followedRuns = useRef(new Map<string, string>());
  const [pendingTasks, setPendingTasks] = useState<
    Record<string, WorkflowWorkbenchPendingHumanTask[]>
  >({});
  const [tasksError, setTasksError] = useState<string>();
  const followRun = useCallback(
    (documentId: string, runId: string, runDocument?: WorkflowEditorDocument<unknown, unknown>) => {
      if (!runHost) return;
      followers.current.get(documentId)?.stop();
      followedRuns.current.set(runId, documentId);
      followers.current.set(
        documentId,
        runHost.follow(runId, {
          onUpdate: ({ snapshot, tasks, finished }) => {
            setTasksError(undefined);
            // A test run names the design it ran, so edits after it mark connection values stale.
            setRunResults((current) => ({
              ...current,
              [documentId]: runDocument ? { ...snapshot, runDocument } : snapshot,
            }));
            setPendingTasks((current) => ({ ...current, [documentId]: tasks }));
            if (finished && resultsHost) {
              void resultsHost.listArtifacts().then(setRetainedArtifacts, () => {});
            }
          },
          onError: (error) => setTasksError(error instanceof Error ? error.message : String(error)),
        }),
      );
    },
    [runHost, resultsHost],
  );
  useEffect(() => {
    const active = followers.current;
    return () => {
      for (const follower of active.values()) follower.stop();
    };
  }, []);
  const humanTasks = useMemo<WorkflowWorkbenchHumanTasks | undefined>(
    () =>
      runHost
        ? {
            pending: (activeDocumentId && pendingTasks[activeDocumentId]) || [],
            respond: async (task, response) => {
              await runHost.respond(task, response);
              const documentId = followedRuns.current.get(task.runId);
              if (documentId) void followers.current.get(documentId)?.refresh();
            },
            ...(tasksError ? { error: tasksError } : {}),
          }
        : undefined,
    [runHost, activeDocumentId, pendingTasks, tasksError],
  );
  const onRunWorkflow = useMemo(
    () =>
      runHost
        ? async (
            values: Record<string, unknown>,
            _profile: unknown,
            { documentId }: { documentId: string },
          ) => {
            const started = await runHost.startRun({ documentId, input: values });
            followRun(documentId, started.runId);
            return `Started run ${started.runId} of ${started.workflowId} v${started.workflowVersion}, the version last activated on the host.`;
          }
        : undefined,
    [runHost, followRun],
  );
  // Isolated and real tests (#107, #271) register the open document and run that version through
  // the host's Workflow Runner, whose dispatcher swaps external operations for mocks when simulated.
  const onTestWorkflow = useMemo(
    () =>
      runHost
        ? async (
            values: Record<string, unknown>,
            _profile: unknown,
            options: WorkflowWorkbenchTestRunOptions,
            { documentId, document }: { documentId: string; document: ExampleDocument },
          ) => {
            const started = await runHost.startTestRun({
              documentId,
              workflow: compile(document),
              input: values,
              ...options,
            });
            followRun(
              documentId,
              started.runId,
              document as WorkflowEditorDocument<unknown, unknown>,
            );
            return describeTestRun(started, options);
          }
        : undefined,
    [runHost, followRun, compile],
  );
  const triggerActivation = useMemo(() => {
    if (!engineHost || !resultsHost) return undefined;
    const host = createWorkflowEngineHttpTriggerHost({
      ...engineHost,
      label: `Workflow Engine · ${new URL(engineHost.baseUrl).host}`,
      compile: compile,
    });
    const showLatestRun = (
      documentId: string | undefined,
      statuses: readonly WorkflowEditorTriggerStatus[],
    ) => {
      const runId = latestTriggeredRunId(statuses);
      if (!documentId || !runId) return statuses;
      void Promise.all([resultsHost.snapshot(runId), resultsHost.listArtifacts()]).then(
        ([snapshot, artifacts]) => {
          setRunResults((current) => ({ ...current, [documentId]: snapshot }));
          setRetainedArtifacts(artifacts);
          // A triggered run that is still going, or waits for a person, is followed (#105).
          if (
            snapshot.state === "queued" ||
            snapshot.state === "running" ||
            snapshot.state === "waiting"
          ) {
            followRun(documentId, runId);
          }
        },
        // Results the host can no longer serve are not shown as if they were current.
        () =>
          setRunResults((current) => {
            const { [documentId]: _stale, ...rest } = current;
            return rest;
          }),
      );
      return statuses;
    };
    return {
      ...host,
      activate: async (request: Parameters<typeof host.activate>[0]) =>
        showLatestRun(request.documentId, await host.activate(request)),
      inspect: async (request: Parameters<typeof host.inspect>[0]) =>
        showLatestRun(request.documentId, await host.inspect(request)),
    };
  }, [engineHost, resultsHost, compile, followRun]);

  return {
    artifactAccess,
    execution: activeDocumentId ? runResults[activeDocumentId] : undefined,
    humanTasks,
    onRunWorkflow,
    onTestWorkflow,
    triggerActivation,
  };
}
