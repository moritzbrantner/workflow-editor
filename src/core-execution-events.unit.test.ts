import { describe, expect, it } from "vitest";

import {
  applyWorkflowRunnerEventToSnapshot,
  createWorkflowExecutionSnapshotFromLiveRun,
  createWorkflowExecutionSnapshotFromRunnerEvents,
  getWorkflowExecutionNodePresentation,
  type WorkflowRunnerLifecycleEvent,
} from "./core";

const t = (seconds: number) => new Date(Date.UTC(2026, 9, 18, 9, 0, seconds)).toISOString();

const events: WorkflowRunnerLifecycleEvent[] = [
  { type: "run.started", runId: "r1", timestamp: t(0) },
  { type: "node.started", runId: "r1", nodeId: "fetch", attempt: 1, timestamp: t(1) },
  {
    type: "node.retrying",
    runId: "r1",
    nodeId: "fetch",
    attempt: 1,
    nextAttempt: 2,
    reason: "timeout",
    timestamp: t(2),
  },
  { type: "node.started", runId: "r1", nodeId: "fetch", attempt: 2, timestamp: t(3) },
  {
    type: "node.succeeded",
    runId: "r1",
    nodeId: "fetch",
    attempt: 2,
    timestamp: t(5),
    outputs: { rows: [1, 2], secret: "s" },
  },
  { type: "node.skipped", runId: "r1", nodeId: "fallback", timestamp: t(5) },
  { type: "node.started", runId: "r1", nodeId: "review", attempt: 1, timestamp: t(6) },
  {
    type: "node.suspended",
    runId: "r1",
    nodeId: "review",
    attempt: 1,
    taskId: "task-7",
    timestamp: t(7),
  },
  { type: "run.suspended", runId: "r1", timestamp: t(7) },
];

describe("runner events → execution snapshot", () => {
  it("tracks attempts, retries, durations, skips and waiting tasks without output values", () => {
    const snapshot = createWorkflowExecutionSnapshotFromRunnerEvents(events)!;
    expect(snapshot).toMatchObject({ runId: "r1", state: "waiting", mode: "live" });
    expect(snapshot.nodes.fetch).toEqual({
      state: "succeeded",
      attempt: 2,
      startedAt: t(3),
      endedAt: t(5),
      durationMs: 2000,
      outputSummary: "Outputs: rows, secret",
    });
    expect(snapshot.nodes.fallback).toMatchObject({ state: "skipped" });
    expect(snapshot.nodes.review).toMatchObject({
      state: "waiting",
      outputSummary: "Waiting for task task-7",
    });
    expect(JSON.stringify(snapshot)).not.toContain('"s"');
    expect(getWorkflowExecutionNodePresentation(snapshot.nodes.review!).label).toBe("Waiting");
  });

  it("reports failures and ignores other runs and unknown events", () => {
    let snapshot = createWorkflowExecutionSnapshotFromRunnerEvents(events.slice(0, 2));
    snapshot = applyWorkflowRunnerEventToSnapshot(snapshot, {
      type: "node.failed",
      runId: "r1",
      nodeId: "fetch",
      attempt: 1,
      timestamp: t(4),
      error: { message: "503 from upstream" },
    });
    snapshot = applyWorkflowRunnerEventToSnapshot(snapshot, {
      type: "run.failed",
      runId: "r1",
      timestamp: t(4),
    });
    expect(snapshot).toMatchObject({
      state: "failed",
      nodes: { fetch: { state: "failed", errorSummary: "503 from upstream", durationMs: 3000 } },
    });
    expect(
      applyWorkflowRunnerEventToSnapshot(snapshot, {
        type: "run.started",
        runId: "other",
        timestamp: t(9),
      }),
    ).toBe(snapshot);
    expect(
      applyWorkflowRunnerEventToSnapshot(snapshot, { type: "something.new", runId: "r1" }),
    ).toBe(snapshot);
    expect(
      createWorkflowExecutionSnapshotFromRunnerEvents(events, { mode: "historical" })?.mode,
    ).toBe("historical");
  });

  it("keeps the worker limit the runner reports for the run (Runner TECH-012, #107)", () => {
    expect(
      createWorkflowExecutionSnapshotFromRunnerEvents([
        { type: "run.started", runId: "r2", timestamp: t(0), maxWorkers: 2 },
        { type: "run.succeeded", runId: "r2", timestamp: t(1) },
      ])?.maxWorkers,
    ).toBe(2);
    expect(
      createWorkflowExecutionSnapshotFromRunnerEvents([
        { type: "run.started", runId: "r3", timestamp: t(0), maxWorkers: 0 },
      ]),
    ).not.toHaveProperty("maxWorkers");
  });
});

/**
 * A run that waited for a task keeps its whole event list (workflow-engine#91): the node that
 * waited is started twice, both times as attempt 1, with `run.suspended` and `run.resumed` between.
 */
describe("a node that waited for a task", () => {
  const untilFirstWait: WorkflowRunnerLifecycleEvent[] = [
    { type: "run.started", runId: "r1", timestamp: t(0) },
    { type: "node.started", runId: "r1", nodeId: "a", attempt: 1, timestamp: t(1) },
    { type: "node.succeeded", runId: "r1", nodeId: "a", attempt: 1, timestamp: t(2), outputs: {} },
    { type: "node.started", runId: "r1", nodeId: "b", attempt: 1, timestamp: t(3) },
    { type: "node.suspended", runId: "r1", nodeId: "b", attempt: 1, taskId: "t1", timestamp: t(4) },
    { type: "run.suspended", runId: "r1", timestamp: t(4) },
  ];
  const resumed: WorkflowRunnerLifecycleEvent[] = [
    { type: "run.resumed", runId: "r1", nodeId: "b", timestamp: t(30) },
    { type: "node.started", runId: "r1", nodeId: "b", attempt: 1, timestamp: t(30) },
  ];
  const fold = (events: WorkflowRunnerLifecycleEvent[]) =>
    createWorkflowExecutionSnapshotFromRunnerEvents(events)!;

  it("drops the waiting summary when it succeeds without outputs", () => {
    const snapshot = fold([
      ...untilFirstWait,
      ...resumed,
      { type: "node.succeeded", runId: "r1", nodeId: "b", attempt: 1, timestamp: t(31) },
      { type: "run.succeeded", runId: "r1", timestamp: t(31) },
    ]);
    expect(snapshot.state).toBe("succeeded");
    // Measured from the node's first start, so the 26 seconds of waiting count.
    expect(snapshot.nodes.b).toEqual({
      state: "succeeded",
      attempt: 1,
      startedAt: t(3),
      endedAt: t(31),
      durationMs: 28_000,
    });
  });

  it("says it is waiting only while it waits", () => {
    expect(fold(untilFirstWait).nodes.b).toMatchObject({
      state: "waiting",
      outputSummary: "Waiting for task t1",
    });
    const afterResume = fold([...untilFirstWait, resumed[0]!]);
    expect(afterResume.state).toBe("running");
    expect(afterResume.nodes.b).toEqual({ state: "running", attempt: 1, startedAt: t(3) });
    expect(fold([...untilFirstWait, ...resumed]).nodes.b).toEqual({
      state: "running",
      attempt: 1,
      startedAt: t(3),
    });
  });

  it("names the task of each wait when it waits a second time", () => {
    const untilSecondWait: WorkflowRunnerLifecycleEvent[] = [
      ...untilFirstWait,
      ...resumed,
      {
        type: "node.suspended",
        runId: "r1",
        nodeId: "b",
        attempt: 1,
        taskId: "t2",
        timestamp: t(31),
      },
      { type: "run.suspended", runId: "r1", timestamp: t(31) },
    ];
    expect(fold(untilSecondWait)).toMatchObject({
      state: "waiting",
      nodes: { b: { state: "waiting", outputSummary: "Waiting for task t2", startedAt: t(3) } },
    });
    const resumedAgain: WorkflowRunnerLifecycleEvent[] = [
      { type: "run.resumed", runId: "r1", nodeId: "b", timestamp: t(50) },
      { type: "node.started", runId: "r1", nodeId: "b", attempt: 1, timestamp: t(50) },
    ];
    expect(fold([...untilSecondWait, resumedAgain[0]!]).nodes.b).toEqual({
      state: "running",
      attempt: 1,
      startedAt: t(3),
    });
    expect(
      fold([
        ...untilSecondWait,
        ...resumedAgain,
        {
          type: "node.succeeded",
          runId: "r1",
          nodeId: "b",
          attempt: 1,
          timestamp: t(51),
          outputs: { approved: true },
        },
      ]).nodes.b,
    ).toEqual({
      state: "succeeded",
      attempt: 1,
      startedAt: t(3),
      endedAt: t(51),
      durationMs: 48_000,
      outputSummary: "Outputs: approved",
    });
  });

  it("drops the waiting summary when it fails", () => {
    const snapshot = fold([
      ...untilFirstWait,
      ...resumed,
      {
        type: "node.failed",
        runId: "r1",
        nodeId: "b",
        attempt: 1,
        timestamp: t(31),
        error: { message: "Rejected" },
      },
      { type: "run.failed", runId: "r1", timestamp: t(31) },
    ]);
    expect(snapshot.nodes.b).toEqual({
      state: "failed",
      attempt: 1,
      startedAt: t(3),
      endedAt: t(31),
      durationMs: 28_000,
      errorSummary: "Rejected",
    });
  });

  it("is cancelled with the run, whether it is running again or still waiting", () => {
    // Runner reports no node event for a node it cancels: `run.cancelled` is all there is.
    const cancelled = { type: "run.cancelled", runId: "r1", timestamp: t(40) } as const;
    const expected = {
      state: "cancelled",
      attempt: 1,
      startedAt: t(3),
      endedAt: t(40),
      durationMs: 37_000,
    };
    const whileRunning = fold([...untilFirstWait, ...resumed, cancelled]);
    expect(whileRunning.state).toBe("cancelled");
    expect(whileRunning.nodes.b).toEqual(expected);
    expect(fold([...untilFirstWait, cancelled]).nodes.b).toEqual(expected);
    // A node that had finished keeps its result.
    expect(whileRunning.nodes.a).toEqual({
      state: "succeeded",
      attempt: 1,
      startedAt: t(1),
      endedAt: t(2),
      durationMs: 1000,
    });
  });

  it("still measures a retried node from its last attempt", () => {
    const snapshot = fold([
      ...untilFirstWait,
      ...resumed,
      {
        type: "node.retrying",
        runId: "r1",
        nodeId: "b",
        attempt: 1,
        nextAttempt: 2,
        reason: "timeout",
        timestamp: t(32),
      },
    ]);
    // The second attempt has not started yet.
    expect(snapshot.nodes.b).toEqual({
      state: "running",
      attempt: 2,
      errorSummary: "Retrying after attempt 1: timeout",
    });
    expect(
      fold([
        ...untilFirstWait,
        ...resumed,
        {
          type: "node.retrying",
          runId: "r1",
          nodeId: "b",
          attempt: 1,
          nextAttempt: 2,
          reason: "timeout",
          timestamp: t(32),
        },
        { type: "node.started", runId: "r1", nodeId: "b", attempt: 2, timestamp: t(35) },
        { type: "node.succeeded", runId: "r1", nodeId: "b", attempt: 2, timestamp: t(36) },
      ]).nodes.b,
    ).toEqual({
      state: "succeeded",
      attempt: 2,
      startedAt: t(35),
      endedAt: t(36),
      durationMs: 1000,
    });
  });
});

describe("engine live runs (#20, Engine #24)", () => {
  it("maps live node states into an overlay snapshot", () => {
    const snapshot = createWorkflowExecutionSnapshotFromLiveRun({
      runId: "run-7",
      status: "running",
      nodes: {
        fetch: { state: "succeeded", updatedAt: "2026-10-18T10:00:01.000Z" },
        parse: { state: "retrying", attempt: 2, updatedAt: "2026-10-18T10:00:02.000Z" },
        approve: { state: "suspended" },
      },
    });
    expect(snapshot).toEqual({
      runId: "run-7",
      state: "running",
      mode: "live",
      nodes: {
        fetch: { state: "succeeded", endedAt: "2026-10-18T10:00:01.000Z" },
        parse: { state: "running", attempt: 2, startedAt: "2026-10-18T10:00:02.000Z" },
        approve: { state: "waiting" },
      },
    });
    expect(getWorkflowExecutionNodePresentation(snapshot.nodes.parse!).label).toBe(
      "Running · attempt 2",
    );
    expect(getWorkflowExecutionNodePresentation(snapshot.nodes.approve!)).toMatchObject({
      label: "Waiting",
      tone: "warning",
    });
  });

  it("treats the final notification as finished history", () => {
    expect(
      createWorkflowExecutionSnapshotFromLiveRun({
        runId: "run-7",
        status: "succeeded",
        nodes: {},
      }),
    ).toMatchObject({ state: "succeeded", mode: "historical" });
  });
});
