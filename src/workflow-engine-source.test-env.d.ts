/**
 * The workflow-engine source entry the real connected-host acceptance test imports (#91). Vitest
 * aliases it to `$WORKFLOW_ENGINE_SOURCE/src/index.ts` (default: the sibling checkout
 * `../workflow-engine`), or to an empty stand-in when that checkout is absent. Only the parts
 * the test uses are declared, structurally.
 */
declare module "workflow-engine-source" {
  export type DispatchRequest = {
    runId: string;
    workflow: { format: string; order: string[] };
    input?: Record<string, unknown>;
  };
  export type DispatchResult = { status: "succeeded"; output: unknown };
  export const createWorkflowEngine:
    | ((options: {
        dispatcher: { dispatch(request: DispatchRequest): Promise<DispatchResult> };
        now: () => Date;
        createId: () => string;
      }) => unknown)
    | undefined;
  export const createWorkflowEngineHost:
    | ((options: {
        engine: unknown;
        token: string;
        now: () => Date;
        timers: { setInterval(callback: () => void, ms: number): unknown; clearInterval(): void };
        onError: (error: unknown) => void;
      }) => {
        ticker: { start(): void; stop(): void };
        listen(options?: { port?: number }): Promise<{ url: string; close(): Promise<void> }>;
      })
    | undefined;
}
