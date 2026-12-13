/**
 * Optional connection to a local Workflow Engine host (#91, engine TECH-003). Static Pages has no
 * workflow host, so trigger activation stays unavailable unless the page is opened with one:
 *
 *   ?engineHost=http://127.0.0.1:8790&engineToken=<token>
 *
 * Start the host from a workflow-engine checkout with
 * `WORKFLOW_ENGINE_HOST_TOKEN=<token> bun run host`. The token is moved into session storage and
 * removed from the address bar, so it does not stay in history or get shared with the URL. To test
 * the data pipeline isolated or for real (#107), also pass
 * `WORKFLOW_ENGINE_DISPATCHER=../workflow-editor/examples/workbench/engine-dispatcher.ts`.
 */
const sessionKey = "moritzbrantner.workflow-editor.examples.engine-host.v1";

export type ExampleEngineHostConfig = { baseUrl: string; token: string };

function readStored(): ExampleEngineHostConfig | null {
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(sessionKey) ?? "null") as unknown;
    if (
      stored &&
      typeof stored === "object" &&
      typeof (stored as ExampleEngineHostConfig).baseUrl === "string" &&
      typeof (stored as ExampleEngineHostConfig).token === "string"
    ) {
      return stored as ExampleEngineHostConfig;
    }
  } catch {
    // Without session storage the connection lasts as long as the URL carries it.
  }
  return null;
}

/** The host configured through the URL (remembered for this tab), or `null` for static Pages. */
export function readExampleEngineHostConfig(): ExampleEngineHostConfig | null {
  const url = new URL(window.location.href);
  const baseUrl = url.searchParams.get("engineHost");
  const token = url.searchParams.get("engineToken");
  if (!baseUrl) return readStored();
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const config = {
    baseUrl: parsed.href.replace(/\/+$/u, ""),
    token: token ?? readStored()?.token ?? "",
  };
  if (!config.token) return null;
  try {
    window.sessionStorage.setItem(sessionKey, JSON.stringify(config));
  } catch {
    // Keep the connection for this page view only.
  }
  if (token) {
    url.searchParams.delete("engineToken");
    window.history.replaceState(window.history.state, "", url.href);
  }
  return config;
}

/**
 * The run a connected host started most recently for one workflow, from its trigger statuses
 * (`lastRunId` / `lastOccurrenceAt`). The workbench shows that run's results (#102).
 */
export function latestTriggeredRunId(
  statuses: readonly { lastRunId?: string; lastOccurrenceAt?: string }[],
): string | undefined {
  let latest: { lastRunId?: string; lastOccurrenceAt?: string } | undefined;
  for (const status of statuses) {
    if (!status.lastRunId) continue;
    if (!latest || (status.lastOccurrenceAt ?? "") > (latest.lastOccurrenceAt ?? "")) {
      latest = status;
    }
  }
  return latest?.lastRunId;
}

/**
 * The Test section's status for a started test run (#107): which run, which registered version,
 * and whether its results will be simulated or come from the actual services.
 */
export function describeTestRun(
  started: { runId: string; workflowId: string; workflowVersion: number; mode: string },
  options: { maxWorkers?: number },
): string {
  const workers =
    options.maxWorkers === undefined
      ? "the runner's default worker count"
      : `${options.maxWorkers} worker${options.maxWorkers === 1 ? "" : "s"} requested`;
  return started.mode === "simulated"
    ? `Started isolated test run ${started.runId} of ${started.workflowId} v${started.workflowVersion} with ${workers}: external operations are mocked and results are simulated.`
    : `Started real test run ${started.runId} of ${started.workflowId} v${started.workflowVersion} with ${workers}: it uses the actual connected services.`;
}
