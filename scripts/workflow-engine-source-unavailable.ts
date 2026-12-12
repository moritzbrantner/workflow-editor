// Stand-in for `workflow-engine-source` when no workflow-engine checkout is present (see
// vitest.config.ts). The real connected-host acceptance test skips itself then.
export const createWorkflowEngine = undefined;
export const createWorkflowEngineHost = undefined;
