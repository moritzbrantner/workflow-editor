import {
  compileWorkflowEditorDocument,
  WorkflowEditorCompileError,
  type CompiledWorkflow,
} from "./compiler";
import type {
  WorkflowEditorTriggerActivationRequest,
  WorkflowEditorTriggerInspectionRequest,
  WorkflowEditorTriggerStatus,
} from "./core-triggers";
import type { WorkflowEditorDocument } from "./core-types";
import {
  createWorkflowEngineHttpClient,
  isRecord,
  type WorkflowEngineHttpFetch,
} from "./engine-http";

/**
 * A Workflow Engine connected host's view of one activated workflow (`PUT .../activation` and
 * `GET .../triggers` of workflow-engine's `createWorkflowEngineHost`).
 */
export type WorkflowEngineHttpTriggerActivation = {
  workflowId: string;
  workflowVersion?: number;
  workflowDigest?: string;
  triggers: WorkflowEditorTriggerStatus[];
};

/** Options of `createWorkflowEngineHttpTriggerHost`. */
export type WorkflowEngineHttpTriggerHostOptions = {
  /** Base URL of the connected host, for example `http://127.0.0.1:8790`. */
  baseUrl: string;
  /** Bearer token the host was started with. */
  token: string;
  /**
   * Engine workflow id. Defaults to the library entry id the editor passes as `documentId`, so
   * activating the same document again registers a new version of the same workflow.
   */
  workflowId?: string | ((request: WorkflowEditorTriggerInspectionRequest) => string);
  /**
   * Compiles the document before activation. Defaults to `compileWorkflowEditorDocument` without
   * options; pass one with the host's type definitions, templates and reference resolver.
   */
  compile?: (
    document: WorkflowEditorDocument<unknown, unknown>,
    request: WorkflowEditorTriggerActivationRequest,
  ) => CompiledWorkflow;
  /** Defaults to the global `fetch`. */
  fetch?: WorkflowEngineHttpFetch;
  /** Shown next to the activate action. */
  label?: string;
};

/**
 * The editor's connected-host interface (`activate`/`inspect`) over a Workflow Engine host's HTTP
 * API. It is assignable to the workbench's `triggerActivation`.
 */
export type WorkflowEngineHttpTriggerHost = {
  label: string;
  activate(
    request: WorkflowEditorTriggerActivationRequest,
  ): Promise<readonly WorkflowEditorTriggerStatus[]>;
  inspect(
    request: WorkflowEditorTriggerInspectionRequest,
  ): Promise<readonly WorkflowEditorTriggerStatus[]>;
  /** The host's last answer for a workflow, including its registered version and digest. */
  describe(
    request: WorkflowEditorTriggerInspectionRequest,
  ): Promise<WorkflowEngineHttpTriggerActivation>;
};

const workflowIdPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;

/** A Workflow Engine workflow id derived from a library entry id. */
function toWorkflowId(value: string) {
  const id = value
    .replace(/[^A-Za-z0-9._-]+/gu, "-")
    .replace(/^[^A-Za-z0-9]+/u, "")
    .slice(0, 200);
  return workflowIdPattern.test(id) ? id : undefined;
}

function parseActivation(value: unknown): WorkflowEngineHttpTriggerActivation {
  if (!isRecord(value) || typeof value.workflowId !== "string" || !Array.isArray(value.triggers)) {
    throw new Error("The Workflow Engine host answered with an unexpected trigger status.");
  }
  return value as WorkflowEngineHttpTriggerActivation;
}

/**
 * Connects the editor's Triggers panel to a Workflow Engine host (`createWorkflowEngineHost`,
 * engine TECH-003) over HTTP. `activate` compiles the document and sends it with the trigger
 * deployment; `inspect` reads the registered trigger status. The host owns registration,
 * scheduling, event delivery and dispatch; this adapter runs no scheduler (ADR 0002).
 */
export function createWorkflowEngineHttpTriggerHost(
  options: WorkflowEngineHttpTriggerHostOptions,
): WorkflowEngineHttpTriggerHost {
  const client = createWorkflowEngineHttpClient(options);
  const compile =
    options.compile ?? ((document) => compileWorkflowEditorDocument(document as never));

  const workflowIdOf = (request: WorkflowEditorTriggerInspectionRequest) => {
    const configured =
      typeof options.workflowId === "function" ? options.workflowId(request) : options.workflowId;
    const workflowId =
      configured ?? (request.documentId ? toWorkflowId(request.documentId) : undefined);
    if (!workflowId || !workflowIdPattern.test(workflowId)) {
      throw new Error(
        configured
          ? `Workflow id "${configured}" must start with a letter or digit and use letters, digits, ".", "_" or "-".`
          : "The Workflow Engine host needs a workflow id for this document.",
      );
    }
    return workflowId;
  };

  const request = async (path: string, init?: RequestInit) =>
    parseActivation(await client.json(path, init));

  const describe = (inspection: WorkflowEditorTriggerInspectionRequest) =>
    request(`/v1/workflows/${encodeURIComponent(workflowIdOf(inspection))}/triggers`);

  return {
    label: options.label ?? "Workflow Engine",
    async activate(activation) {
      const workflowId = workflowIdOf(activation);
      let workflow: CompiledWorkflow;
      try {
        workflow = compile(activation.document, activation);
      } catch (error) {
        if (error instanceof WorkflowEditorCompileError) {
          throw new Error(
            `The workflow does not compile: ${error.diagnostics.map((diagnostic) => diagnostic.message).join(" ")}`,
            { cause: error },
          );
        }
        throw error;
      }
      const result = await request(`/v1/workflows/${encodeURIComponent(workflowId)}/activation`, {
        method: "PUT",
        body: JSON.stringify({ workflow, deployment: activation.deployment }),
      });
      return result.triggers;
    },
    async inspect(inspection) {
      return (await describe(inspection)).triggers;
    },
    describe,
  };
}
