/**
 * The workflow-engine source entry the real connected-host acceptance tests import (#91, #102).
 * Vitest aliases it to `$WORKFLOW_ENGINE_SOURCE/src/index.ts` (default: the sibling checkout
 * `../workflow-engine`), or to an empty stand-in when that checkout is absent. Only the parts
 * the tests use are declared, structurally.
 */
declare module "workflow-engine-source" {
  export type DispatchRequest = {
    runId: string;
    workflow: { format: string; order: string[] };
    input?: Record<string, unknown>;
    context?: Record<string, unknown>;
  };
  export type DispatchResult =
    | { status: "succeeded"; output: unknown; events?: readonly unknown[] }
    | { status: "failed"; error: unknown; events?: readonly unknown[] }
    | { status: "cancelled"; events?: readonly unknown[] };
  export type DispatchObserver = { onEvent(event: unknown): void };
  export type Engine = {
    readArtifact(artifactId: string): { artifact: unknown; bytes: Uint8Array } | undefined;
  };
  export const createWorkflowEngine:
    | ((options: {
        dispatcher: {
          dispatch(request: DispatchRequest, observer?: DispatchObserver): Promise<DispatchResult>;
        };
        now: () => Date;
        createId: () => string;
      }) => Engine)
    | undefined;
  export const createWorkflowEngineHost:
    | ((options: {
        engine: Engine;
        token: string;
        now?: () => Date;
        timers?: { setInterval(callback: () => void, ms: number): unknown; clearInterval(): void };
        onError: (error: unknown) => void;
      }) => {
        ticker: { start(): void; stop(): void };
        listen(options?: { port?: number }): Promise<{ url: string; close(): Promise<void> }>;
      })
    | undefined;
}

/**
 * The workflow-runner source entry the connected results acceptance test imports (#102), aliased
 * like `workflow-engine-source` to `$WORKFLOW_RUNNER_SOURCE/src/index.ts` (default: the sibling
 * checkout `../workflow-runner`) or to an empty stand-in.
 */
declare module "workflow-runner-source" {
  export type NodeExecutor = (context: {
    node: { id: string; kind: string };
    inputs: Readonly<Record<string, unknown>>;
  }) => { outputs?: Record<string, unknown> } | Promise<{ outputs?: Record<string, unknown> }>;
  export type RunResult =
    | { status: "succeeded"; output: unknown; events: unknown[] }
    | { status: "failed"; error: unknown; events: unknown[] }
    | { status: "cancelled"; events: unknown[] }
    | { status: "suspended"; checkpoint: unknown; events: unknown[] };
  export const createWorkflowRunner:
    | ((options: { executors: Record<string, NodeExecutor>; now?: () => Date }) => {
        dispatch(request: {
          runId: string;
          workflow: unknown;
          input?: Record<string, unknown>;
          context?: Record<string, unknown>;
          onEvent?: (event: unknown) => void;
        }): Promise<RunResult>;
      })
    | undefined;
}
