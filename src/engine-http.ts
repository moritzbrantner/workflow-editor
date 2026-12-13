/** `fetch` as the Workflow Engine HTTP adapters call it. */
export type WorkflowEngineHttpFetch = (input: string, init?: RequestInit) => Promise<Response>;

/** Connection to a Workflow Engine connected host shared by the HTTP adapters. */
export type WorkflowEngineHttpConnection = {
  /** Base URL of the connected host, for example `http://127.0.0.1:8790`. */
  baseUrl: string;
  /** Bearer token the host was started with. */
  token: string;
  /** Defaults to the global `fetch`. */
  fetch?: WorkflowEngineHttpFetch;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function diagnosticsOf(body: Record<string, unknown>) {
  const diagnostics = Array.isArray(body.diagnostics) ? body.diagnostics : [];
  const problems = Array.isArray(body.problems) ? body.problems : [];
  return [
    ...diagnostics.map((diagnostic) =>
      isRecord(diagnostic) && typeof diagnostic.message === "string"
        ? `${typeof diagnostic.path === "string" ? `${diagnostic.path}: ` : ""}${diagnostic.message}`
        : "",
    ),
    // Problems of a rejected human task response (engine #76).
    ...problems.map((problem) => (typeof problem === "string" ? problem : "")),
  ].filter(Boolean);
}

/** HTTP status and engine error code of a failed Workflow Engine request, when it answered. */
export function workflowEngineHttpErrorOf(error: unknown): { status?: number; code?: string } {
  const cause = error instanceof Error && isRecord(error.cause) ? error.cause : {};
  return {
    ...(typeof cause.status === "number" ? { status: cause.status } : {}),
    ...(typeof cause.code === "string" ? { code: cause.code } : {}),
  };
}

const workflowIdPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;

/** Whether a Workflow Engine host accepts this workflow id. */
export function isWorkflowEngineWorkflowId(value: string) {
  return workflowIdPattern.test(value);
}

/** A Workflow Engine workflow id derived from a library entry id. */
export function toWorkflowEngineWorkflowId(value: string) {
  const id = value
    .replace(/[^A-Za-z0-9._-]+/gu, "-")
    .replace(/^[^A-Za-z0-9]+/u, "")
    .slice(0, 200);
  return workflowIdPattern.test(id) ? id : undefined;
}

function parseJson(text: string): unknown {
  try {
    return text ? (JSON.parse(text) as unknown) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Authenticated requests to a Workflow Engine host. Unreachable hosts, rejected tokens and error
 * answers become errors that say so; `send` resolves only with a successful response.
 */
export function createWorkflowEngineHttpClient(connection: WorkflowEngineHttpConnection) {
  if (!connection.token) throw new Error("A Workflow Engine host needs a bearer token.");
  const baseUrl = connection.baseUrl.replace(/\/+$/u, "");
  const fetchFrom: WorkflowEngineHttpFetch =
    connection.fetch ?? ((input, init) => globalThis.fetch(input, init));

  const send = async (path: string, init: RequestInit = {}) => {
    let response: Response;
    try {
      response = await fetchFrom(`${baseUrl}${path}`, {
        ...init,
        headers: {
          authorization: `Bearer ${connection.token}`,
          ...(init.body === undefined ? {} : { "content-type": "application/json" }),
        },
      });
    } catch (error) {
      throw new Error(
        `The Workflow Engine host at ${baseUrl} is not reachable: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
    if (response.ok) return response;
    if (response.status === 401) {
      throw new Error("The Workflow Engine host rejected the token.");
    }
    const body = parseJson(await response.text());
    const details = isRecord(body) ? body : {};
    const message = typeof details.error === "string" ? details.error : `HTTP ${response.status}`;
    const diagnostics = diagnosticsOf(details);
    throw new Error(diagnostics.length ? `${message} ${diagnostics.join("; ")}` : message, {
      cause: {
        status: response.status,
        ...(typeof details.code === "string" ? { code: details.code } : {}),
      },
    });
  };

  return {
    baseUrl,
    send,
    /** The successful JSON answer, or `undefined` when the body is empty or not JSON. */
    async json(path: string, init?: RequestInit): Promise<unknown> {
      return parseJson(await (await send(path, init)).text());
    },
  };
}
