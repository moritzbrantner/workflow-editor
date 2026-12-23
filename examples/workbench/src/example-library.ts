import {
  defaultWorkflowEditorNodeTemplates,
  addWorkflowEditorObjectConstructorInputToNode,
  createWorkflowEditorEntry,
  createWorkflowEditorLibrary,
  normalizeWorkflowEditorDocument,
  type WorkflowEditorLibrary,
  type WorkflowEditorNode,
  type WorkflowEditorPortType,
} from "@moritzbrantner/workflow-editor";

import {
  domainTemplates,
  newtonSquareRootIteration,
  edge,
  stringType,
  numberType,
  booleanType,
  anyType,
  objectType,
  incidentType,
  type ExampleNodeData,
  type ExampleDocument,
} from "./node-templates";
import {
  agentWorkflowDocument,
  agentWorkflowExampleId,
  backendOrchestrationDocument,
  backendOrchestrationExampleId,
  dataPipelineDocument,
  dataPipelineExampleId,
  dataPipelineInputProfiles,
  enrichLeadDocument,
  enrichLeadExampleId,
  leadIntakeDocument,
  leadIntakeExampleId,
  mediaPipelineDocument,
  mediaPipelineExampleId,
  videoCorpusDocument,
  videoCorpusExampleId,
} from "./reference-examples";

type ExampleLibrary = WorkflowEditorLibrary<ExampleNodeData>;

const seededAt = "2026-05-27T00:00:00.000Z";

export function createExamplesLibrary(): ExampleLibrary {
  const documents = [
    createWorkflowEditorEntry({
      id: dataPipelineExampleId,
      name: "Sales Data Pipeline",
      description:
        "Source → normalize → validate → branch → warehouse or quarantine; compiled, not executed, in Pages.",
      tags: ["data", "pipeline", "example"],
      createdAt: seededAt,
      updatedAt: seededAt,
      document: dataPipelineDocument(),
      inputProfiles: dataPipelineInputProfiles,
    }),
    createWorkflowEditorEntry({
      id: mediaPipelineExampleId,
      name: "Product Image Generation",
      description:
        "Photo and prompt → one external ComfyUI operation → resize → published artifact; no model runs in Pages.",
      tags: ["media", "ai", "asset", "example"],
      createdAt: seededAt,
      updatedAt: seededAt,
      document: mediaPipelineDocument(),
    }),
    createWorkflowEditorEntry({
      id: videoCorpusExampleId,
      name: "Video Corpus Transcription",
      description:
        "Video and captions → transcription, metadata extraction and media similarity → corpus entry; a dense typed graph to bundle with wire ties. Compiled, not executed, in Pages.",
      tags: ["media", "transcription", "wire-ties", "example"],
      createdAt: seededAt,
      updatedAt: seededAt,
      document: videoCorpusDocument(),
    }),
    createWorkflowEditorEntry({
      id: agentWorkflowExampleId,
      name: "Support Agent with Review",
      description:
        "Plan → tool call with retry and fallback → draft → human review → final reply; compiled, not executed, in Pages.",
      tags: ["agent", "ai", "approval", "example"],
      createdAt: seededAt,
      updatedAt: seededAt,
      document: agentWorkflowDocument(),
    }),
    createWorkflowEditorEntry({
      id: backendOrchestrationExampleId,
      name: "Order Fulfillment Orchestration",
      description:
        "HTTP order → parallel payment, inventory and label tasks → confirm, or cancel on payment failure; compiled, not executed, in Pages.",
      tags: ["backend", "http", "orchestration", "example"],
      createdAt: seededAt,
      updatedAt: seededAt,
      document: backendOrchestrationDocument(),
    }),
    createWorkflowEditorEntry({
      id: "typescript-ports",
      name: "TypeScript ports",
      createdAt: seededAt,
      updatedAt: seededAt,
      document: typescriptPortsDocument(),
    }),
    createWorkflowEditorEntry({
      id: "bounded-approximation",
      name: "Bounded Approximation (Newton √2)",
      description:
        "Refines √2 at most 10 times; stops early once both the step and the residual |x² − 2| are tiny, and reports the residual. Compiled, not executed, in Pages.",
      tags: ["iteration", "example"],
      createdAt: seededAt,
      updatedAt: seededAt,
      document: boundedApproximationDocument(),
    }),
    createWorkflowEditorEntry({
      id: "external-asset-handoff",
      name: "External Asset Handoff (example)",
      description: "Typed opaque operation reference; no ComfyUI model or executor runs in Pages.",
      tags: ["integration", "asset", "example"],
      createdAt: seededAt,
      updatedAt: seededAt,
      document: externalAssetHandoffDocument(),
    }),
    createWorkflowEditorEntry({
      id: "binary-audio-ports",
      name: "Binary Audio Ports",
      description:
        "Buffered WAV values and streamed WAV chunks fan out to two consumers each; a runner moves the bytes.",
      tags: ["binary", "audio", "example"],
      createdAt: seededAt,
      updatedAt: seededAt,
      document: binaryAudioPortsDocument(),
    }),
    createWorkflowEditorEntry({
      id: leadIntakeExampleId,
      name: "Lead Intake Automation",
      description:
        "Lead intake → nested enrichment → scoring → conditional assignment and owner notification.",
      tags: ["crm", "branching", "nested", "example"],
      createdAt: seededAt,
      updatedAt: seededAt,
      document: leadIntakeDocument(),
    }),
    createWorkflowEditorEntry({
      id: enrichLeadExampleId,
      name: "Enrich Lead",
      description: "Nested document referenced from the lead intake workflow.",
      tags: ["nested", "integration"],
      createdAt: seededAt,
      updatedAt: seededAt,
      document: enrichLeadDocument(),
    }),
    createWorkflowEditorEntry({
      id: "campaign-payload",
      name: "Campaign Payload Builder",
      description: "JSON object construction with editable property inputs.",
      tags: ["json", "object"],
      createdAt: seededAt,
      updatedAt: seededAt,
      document: campaignPayloadDocument(),
    }),
    createWorkflowEditorEntry({
      id: "incident-escalation",
      name: "Incident Escalation",
      description: "Control flow, notifications, and approval handoff.",
      tags: ["incident", "approval"],
      createdAt: seededAt,
      updatedAt: seededAt,
      document: incidentEscalationDocument(),
    }),
    createWorkflowEditorEntry({
      id: "approval-checklist",
      name: "Approval Checklist",
      description: "Nested approval workflow for human review.",
      tags: ["nested", "human-task"],
      createdAt: seededAt,
      updatedAt: seededAt,
      document: approvalChecklistDocument(),
    }),
  ];

  return createWorkflowEditorLibrary({
    // First-time visitors open into the editable data pipeline (Decision Atlas 5.4).
    activeDocumentId: dataPipelineExampleId,
    documents,
  });
}

function externalAssetHandoffDocument(): ExampleDocument {
  const externalOperation = domainTemplates.find(
    (template) => template.id === "template-external-asset-operation",
  );
  if (!externalOperation) throw new Error("External operation example template is missing");
  return normalizeWorkflowEditorDocument({
    nodes: [
      {
        id: "start",
        label: "Start",
        kind: "control.start",
        x: 0,
        y: 0,
        outputs: [{ id: "out", label: "Request", type: anyType }],
      },
      { ...externalOperation, id: "generate", x: 300, y: 0 },
      {
        id: "end",
        label: "End",
        kind: "control.end",
        x: 620,
        y: 0,
        inputs: [{ id: "in", label: "AssetRef", type: objectType }],
      },
    ],
    edges: [
      {
        id: "start-generate",
        sourceNodeId: "start",
        sourcePortId: "out",
        targetNodeId: "generate",
        targetPortId: "request",
      },
      {
        id: "generate-end",
        sourceNodeId: "generate",
        sourcePortId: "asset",
        targetNodeId: "end",
        targetPortId: "in",
      },
    ],
  }).document;
}

function boundedApproximationDocument(): ExampleDocument {
  const number = (id: string, label: string, value: number, y: number) => ({
    ...defaultWorkflowEditorNodeTemplates.find((item) => item.kind === "json.number")!,
    id,
    label,
    x: 0,
    y,
    data: { value, sourceName: id === "target" ? "target" : "initialGuess" },
  });
  return normalizeWorkflowEditorDocument({
    viewport: { x: 25, y: 35, zoom: 0.72 },
    nodes: [
      number("target", "Target", 2, 0) as WorkflowEditorNode<ExampleNodeData>,
      number("initial-guess", "Initial guess", 1, 180) as WorkflowEditorNode<ExampleNodeData>,
      newtonSquareRootIteration("refine", 320, 60),
      {
        id: "approximation",
        label: "Approximation",
        kind: "control.end",
        x: 700,
        y: 60,
        inputs: [{ id: "in", label: "Result", type: { kind: "typescript", source: "unknown" } }],
      },
    ],
    edges: [
      edge("initial-guess", "value", "refine", "state"),
      edge("target", "value", "refine", "target"),
      edge("refine", "result", "approximation", "in"),
    ],
  }).document;
}

function binaryAudioPortsDocument(): ExampleDocument {
  const bytes = { kind: "typescript", source: "Uint8Array" } as const;
  const bufferedWav = { mode: "buffered", mediaType: "audio/wav" } as const;
  const streamedWav = { mode: "streamed", mediaType: "audio/wav" } as const;
  const consumer = (
    id: string,
    label: string,
    payload: typeof bufferedWav | typeof streamedWav,
    y: number,
  ): WorkflowEditorNode<ExampleNodeData> => ({
    id,
    label,
    kind: `audio.${id}`,
    x: 420,
    y,
    inputs: [{ id: "audio", label: "Audio", type: bytes, payload }],
  });
  return normalizeWorkflowEditorDocument({
    viewport: { x: 25, y: 35, zoom: 0.72 },
    nodes: [
      {
        id: "recorder",
        label: "WAV recorder",
        kind: "audio.source",
        x: 0,
        y: 150,
        outputs: [
          { id: "recording", label: "Recording", type: bytes, payload: bufferedWav },
          { id: "chunks", label: "Live chunks", type: bytes, payload: streamedWav },
        ],
      },
      consumer("archive", "Archive recording", bufferedWav, 0),
      consumer("waveform", "Render waveform", bufferedWav, 150),
      consumer("monitor", "Live monitor", streamedWav, 300),
      consumer("transcribe", "Live transcription", streamedWav, 450),
    ],
    edges: [
      edge("recorder", "recording", "archive", "audio"),
      edge("recorder", "recording", "waveform", "audio"),
      edge("recorder", "chunks", "monitor", "audio"),
      edge("recorder", "chunks", "transcribe", "audio"),
    ],
  }).document;
}

function typescriptPortsDocument(): ExampleDocument {
  const template = (
    kind: string,
    id: string,
    label: string,
    x: number,
    y: number,
  ): WorkflowEditorNode<ExampleNodeData> => ({
    ...defaultWorkflowEditorNodeTemplates.find((item) => item.kind === kind)!,
    id,
    label,
    x,
    y,
  });
  return normalizeWorkflowEditorDocument({
    typeDeclarations: "type Customer = { id: string; name?: string };",
    viewport: { x: 25, y: 35, zoom: 0.72 },
    nodes: [
      {
        id: "customer",
        label: "Customer source",
        kind: "data.value",
        x: 0,
        y: 0,
        outputs: [
          { id: "value", label: "Value", type: { kind: "typescript", source: "Customer" } },
        ],
      },
      {
        id: "receiver",
        label: "Customer receiver",
        kind: "data.input",
        x: 340,
        y: 0,
        inputs: [
          { id: "value", label: "Value", type: { kind: "typescript", source: "{ id: string }" } },
        ],
      },
      {
        id: "number",
        label: "Number receiver",
        kind: "data.input",
        x: 340,
        y: 190,
        inputs: [{ id: "value", label: "Value", type: numberType }],
      },
      template("control.if", "branch", "Customer branch", 0, 250),
      {
        id: "fallback",
        label: "Fallback",
        kind: "data.value",
        x: 0,
        y: 520,
        outputs: [
          { id: "value", label: "Value", type: { kind: "typescript", source: '"anonymous"' } },
        ],
      },
      template("control.merge", "merge", "Possible customer", 340, 390),
    ],
    edges: [],
  }).document;
}

function campaignPayloadDocument(): ExampleDocument {
  const payload = createObjectConstructorNode("build-payload", "Build campaign payload", 680, 80, [
    { portId: "email", propertyKey: "email", sourceExpression: "lead.email", type: stringType },
    { portId: "plan", propertyKey: "plan", sourceExpression: "plan", type: stringType },
    {
      portId: "trialDays",
      propertyKey: "trialDays",
      sourceExpression: "trialDays",
      type: numberType,
    },
    { portId: "vip", propertyKey: "vip", sourceExpression: "vip", type: booleanType },
  ]);

  return normalizeWorkflowEditorDocument({
    viewport: { x: 70, y: 50, zoom: 0.86 },
    nodes: [
      {
        id: "email",
        label: "Email",
        kind: "json.string",
        category: "JSON",
        x: 40,
        y: 0,
        outputs: [{ id: "value", label: "Value", type: stringType }],
        data: { value: "ada@example.com" },
      },
      {
        id: "plan",
        label: "Plan",
        kind: "json.string",
        category: "JSON",
        x: 40,
        y: 150,
        outputs: [{ id: "value", label: "Value", type: stringType }],
        data: { value: "pro" },
      },
      {
        id: "trial-days",
        label: "Trial days",
        kind: "json.number",
        category: "JSON",
        x: 330,
        y: 0,
        outputs: [{ id: "value", label: "Value", type: numberType }],
        data: { value: 14 },
      },
      {
        id: "vip",
        label: "VIP",
        kind: "json.boolean",
        category: "JSON",
        x: 330,
        y: 150,
        outputs: [{ id: "value", label: "Value", type: booleanType }],
        data: { value: true },
      },
      payload,
      {
        id: "send-webhook",
        label: "Send campaign webhook",
        kind: "integration.api.request",
        category: "Integration",
        x: 1060,
        y: 125,
        inputs: [{ id: "body", label: "Body", type: objectType }],
        outputs: [{ id: "response", label: "Response", type: objectType }],
      },
    ],
    edges: [
      edge("email", "value", "build-payload", "email"),
      edge("plan", "value", "build-payload", "plan"),
      edge("trial-days", "value", "build-payload", "trialDays"),
      edge("vip", "value", "build-payload", "vip"),
      edge("build-payload", "value", "send-webhook", "body"),
    ],
  }).document;
}

function incidentEscalationDocument(): ExampleDocument {
  return normalizeWorkflowEditorDocument({
    viewport: { x: 60, y: 35, zoom: 0.82 },
    nodes: [
      {
        id: "monitor",
        label: "Monitor alert",
        kind: "integration.webhook.trigger",
        category: "Integration",
        x: 0,
        y: 90,
        outputs: [{ id: "incident", label: "Incident", type: incidentType }],
      },
      {
        id: "classify",
        label: "Classify severity",
        kind: "incident.classify",
        category: "Incident",
        x: 300,
        y: 90,
        inputs: [{ id: "incident", label: "Incident", type: incidentType }],
        outputs: [
          { id: "incident", label: "Incident", type: incidentType },
          { id: "critical", label: "Critical", type: booleanType },
        ],
      },
      {
        id: "route",
        label: "Critical?",
        kind: "control.if",
        category: "Control flow",
        x: 650,
        y: 90,
        inputs: [
          { id: "value", label: "Incident", type: incidentType },
          { id: "condition", label: "Critical", type: booleanType },
        ],
        outputs: [
          { id: "true", label: "Escalate", type: incidentType },
          { id: "false", label: "Track", type: incidentType },
        ],
      },
      {
        id: "approval",
        label: "Approval checklist",
        kind: "workflow.reference",
        category: "Nested workflow",
        x: 1000,
        y: -40,
        workflowRef: { documentId: "approval-checklist" },
        inputs: [{ id: "request", label: "Incident", type: incidentType }],
        outputs: [{ id: "approved", label: "Approved", type: booleanType }],
      },
      {
        id: "page",
        label: "Page on-call",
        kind: "messaging.send",
        category: "Messaging",
        x: 1350,
        y: -40,
        tone: "warning",
        inputs: [
          { id: "incident", label: "Incident", type: incidentType },
          { id: "approved", label: "Approved", type: booleanType },
        ],
      },
      {
        id: "log",
        label: "Create ticket",
        kind: "integration.api.request",
        category: "Integration",
        x: 1000,
        y: 260,
        inputs: [{ id: "body", label: "Incident", type: incidentType }],
        outputs: [{ id: "ticket", label: "Ticket", type: objectType }],
      },
    ],
    edges: [
      edge("monitor", "incident", "classify", "incident"),
      edge("classify", "incident", "route", "value"),
      edge("classify", "critical", "route", "condition"),
      edge("route", "true", "approval", "request"),
      edge("approval", "approved", "page", "approved"),
      edge("route", "true", "page", "incident"),
      edge("route", "false", "log", "body"),
    ],
  }).document;
}

/**
 * Human tasks (#105): an approval with approve/reject branches and a typed correction step. The
 * start/end interface (request in, approved out) matches the Incident Escalation reference node.
 * Static Pages authors, validates and compiles these tasks; only a connected host runs them.
 */
function approvalChecklistDocument(): ExampleDocument {
  const humanTask = (kind: string) =>
    defaultWorkflowEditorNodeTemplates.find((template) => template.kind === kind)!;
  return normalizeWorkflowEditorDocument({
    viewport: { x: 90, y: 40, zoom: 0.8 },
    nodes: [
      {
        id: "request",
        label: "Approval request",
        kind: "control.start",
        category: "Control flow",
        x: 0,
        y: 60,
        outputs: [{ id: "request", label: "Request", type: objectType }],
      },
      {
        id: "notify",
        label: "Notify owner",
        kind: "messaging.send",
        category: "Messaging",
        x: 310,
        y: -90,
        inputs: [{ id: "message", label: "Message", type: objectType }],
        outputs: [{ id: "sent", label: "Sent", type: booleanType }],
      },
      {
        ...humanTask("human.task.approval"),
        id: "approval",
        label: "Approve checklist",
        x: 310,
        y: 80,
        data: { prompt: "Is the incident checklist complete?" },
      },
      {
        id: "record",
        label: "Record decision",
        kind: "integration.api.request",
        category: "Integration",
        x: 670,
        y: 0,
        inputs: [{ id: "request", label: "Request", type: objectType }],
        outputs: [{ id: "approved", label: "Approved", type: booleanType }],
      },
      {
        ...humanTask("human.task.input"),
        id: "correction",
        label: "Request correction",
        x: 670,
        y: 200,
        outputs: [{ id: "value", label: "Missing step", type: stringType }],
        data: { prompt: "Which checklist step is missing?" },
      },
      {
        id: "resubmit",
        label: "Resubmit checklist",
        kind: "messaging.send",
        category: "Messaging",
        x: 1000,
        y: 200,
        inputs: [{ id: "message", label: "Message", type: stringType }],
        outputs: [{ id: "sent", label: "Sent", type: booleanType }],
      },
      {
        id: "end",
        label: "Decision",
        kind: "control.end",
        category: "Control flow",
        x: 1000,
        y: 0,
        inputs: [{ id: "approved", label: "Approved", type: booleanType }],
      },
    ],
    edges: [
      edge("request", "request", "notify", "message"),
      edge("request", "request", "approval", "request"),
      edge("approval", "approved", "record", "request"),
      edge("approval", "rejected", "correction", "context"),
      edge("correction", "value", "resubmit", "message"),
      edge("record", "approved", "end", "approved"),
    ],
    // A manual trigger lets a connected host register the workflow, so Inputs can run it.
    triggers: [{ id: "manual-1", type: "manual" }],
  }).document as ExampleDocument;
}

function createObjectConstructorNode(
  id: string,
  label: string,
  x: number,
  y: number,
  properties: Array<{
    portId: string;
    propertyKey: string;
    sourceExpression: string;
    type: WorkflowEditorPortType;
  }>,
): WorkflowEditorNode<ExampleNodeData> {
  let node: WorkflowEditorNode<ExampleNodeData> = {
    id,
    label,
    kind: "json.object",
    category: "JSON",
    x,
    y,
    inputs: [
      {
        id: "property",
        label: "Add property",
        type: anyType,
        badge: "new",
        metadata: { objectConstructorRole: "add-property" },
      },
    ],
    outputs: [{ id: "value", label: "Object", type: objectType }],
    data: { properties: {} },
  };

  for (const property of properties) {
    node = addWorkflowEditorObjectConstructorInputToNode(node, property);
  }

  return node;
}
