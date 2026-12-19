import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import { Badge, Button, EditorToolbarButton, cn } from "@moritzbrantner/ui";
import { uiTheme as studioTheme } from "@moritzbrantner/ui/studio";
import { FileCode2Icon, SlidersHorizontalIcon } from "lucide-react";

import {
  compileWorkflowEditorDocument,
  WorkflowEditorCompileError,
  type CompiledWorkflow,
} from "@moritzbrantner/workflow-editor/compiler";
import {
  WorkflowEditor,
  addWorkflowEditorObjectConstructorInputToNode,
  createWorkflowEditorIterationNode,
  createWorkflowEditorEntry,
  createWorkflowEditorLibrary,
  createWorkflowEditorLibraryReferenceResolver,
  createWorkflowEngineHttpResultsHost,
  createWorkflowEngineHttpRunHost,
  createWorkflowEngineHttpTriggerHost,
  defaultWorkflowEditorNodeTemplates,
  defaultWorkflowEditorBuiltInSettings,
  normalizeWorkflowEditorDocument,
  type WorkflowEditorDocument,
  type WorkflowEditorLibrary,
  type WorkflowEditorNode,
  type WorkflowEditorNodeComposition,
  type WorkflowEditorSettings,
  type WorkflowEditorNodeTemplate,
  type WorkflowEditorPortType,
  type WorkflowEditorTriggerStatus,
  type WorkflowEditorTypeDefinition,
  type WorkflowExecutionArtifact,
  type WorkflowExecutionSnapshot,
  type WorkflowEngineHttpRunFollower,
  type WorkflowWorkbenchTestRunOptions,
  type WorkflowWorkbenchHumanTasks,
  type WorkflowWorkbenchPendingHumanTask,
} from "@moritzbrantner/workflow-editor";

import {
  agentWorkflowDocument,
  agentWorkflowExampleId,
  backendOrchestrationDocument,
  backendOrchestrationExampleId,
  crmTypeDefinitions,
  dataPipelineDocument,
  dataPipelineExampleId,
  dataPipelineInputProfiles,
  enrichLeadDocument,
  enrichLeadExampleId,
  leadIntakeDocument,
  leadIntakeExampleId,
  leadType,
  mediaPipelineDocument,
  mediaPipelineExampleId,
  qualifiedLeadType,
  videoCorpusDocument,
  videoCorpusExampleId,
} from "./reference-examples";
import { describeTestRun, latestTriggeredRunId, readExampleEngineHostConfig } from "./engine-host";
import {
  ShellPreferencesPanel,
  useWorkbenchSharedSettings,
  useStudioColorScheme,
  useWorkbenchShellBindings,
} from "./shell-preferences-panel";
import { readOnlySettingId, workbenchShellActions } from "./shell-preferences";
import "./styles.css";

type ExampleNodeData = Record<string, unknown>;
type ExampleDocument = WorkflowEditorDocument<ExampleNodeData>;
type ExampleLibrary = WorkflowEditorLibrary<ExampleNodeData>;

const storageKey = "moritzbrantner.workflow-editor.examples.v1";
/** Published shared template revisions (#65): this static host's part of the node catalog. */
const sharedTemplatesStorageKey = "moritzbrantner.workflow-editor.examples.shared-templates.v1";

function loadSharedTemplates(): WorkflowEditorNodeTemplate<ExampleNodeData>[] {
  try {
    const stored = JSON.parse(window.localStorage.getItem(sharedTemplatesStorageKey) ?? "[]");
    return Array.isArray(stored)
      ? stored.filter(
          (template): template is WorkflowEditorNodeTemplate<ExampleNodeData> =>
            typeof template?.id === "string" && typeof template?.shared?.templateId === "string",
        )
      : [];
  } catch {
    return [];
  }
}
const settingsStorageKey = `${storageKey}.settings.v1`;

function loadWorkbenchSettings(): WorkflowEditorSettings {
  const defaults: WorkflowEditorSettings = { editor: defaultWorkflowEditorBuiltInSettings };
  try {
    const stored = JSON.parse(window.localStorage.getItem(settingsStorageKey) ?? "null") as {
      editor?: { portTypeColors?: unknown };
    } | null;
    const colors = stored?.editor?.portTypeColors;
    if (!colors || typeof colors !== "object" || Array.isArray(colors)) {
      return defaults;
    }
    const portTypeColors = Object.fromEntries(
      Object.entries(colors).filter(
        ([name, color]) =>
          name.trim() && typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color),
      ),
    ) as Record<string, string>;
    return { editor: { ...defaultWorkflowEditorBuiltInSettings, portTypeColors } };
  } catch {
    return defaults;
  }
}
const seededAt = "2026-05-27T00:00:00.000Z";

const stringType = { kind: "string" } satisfies WorkflowEditorPortType;
const numberType = { kind: "number" } satisfies WorkflowEditorPortType;
const booleanType = { kind: "boolean" } satisfies WorkflowEditorPortType;
const anyType = { kind: "any" } satisfies WorkflowEditorPortType;
const objectType = { kind: "object" } satisfies WorkflowEditorPortType;
const incidentType = { kind: "ref", name: "Incident" } satisfies WorkflowEditorPortType;

const typeDefinitions: readonly WorkflowEditorTypeDefinition[] = [
  ...crmTypeDefinitions,
  {
    name: "Incident",
    type: {
      kind: "object",
      properties: {
        title: { type: stringType },
        service: { type: stringType },
        severity: { type: stringType },
        customerImpact: { type: booleanType },
      },
    },
  },
] satisfies readonly WorkflowEditorTypeDefinition[];

const domainTemplates = [
  {
    id: "template-typed-value",
    label: "Typed value",
    kind: "data.value",
    category: "Types",
    outputs: [{ id: "value", label: "Value", type: { kind: "typescript", source: "unknown" } }],
  },
  {
    id: "template-typed-input",
    label: "Typed input",
    kind: "data.input",
    category: "Types",
    inputs: [{ id: "value", label: "Value", type: { kind: "typescript", source: "unknown" } }],
  },
  {
    id: "template-webhook-trigger",
    label: "Webhook trigger",
    description: "Starts from an external event.",
    kind: "integration.webhook.trigger",
    category: "Integration",
    outputs: [{ id: "event", label: "Event", type: objectType }],
  },
  {
    id: "template-external-asset-operation",
    label: "External asset operation (example)",
    description: "Authoring-only example; an external host must supply the executor.",
    kind: "asset.operation",
    category: "Integration",
    inputs: [{ id: "request", label: "Request", type: anyType }],
    outputs: [{ id: "asset", label: "AssetRef", type: objectType }],
    data: {
      assetOperation: {
        id: "image.comfyui.generate",
        version: "1",
        parameters: {
          provider: "comfyui",
          workflow: {
            schemaVersion: 1,
            kind: "workflow",
            mediaType: "application/json",
            sha256: "a".repeat(64),
            byteLength: 256,
            metadata: { format: "comfyui-api-prompt" },
          },
        },
      },
    },
  },
  {
    id: "template-api-request",
    label: "API request",
    description: "Sends data to another service.",
    kind: "integration.api.request",
    category: "Integration",
    inputs: [{ id: "body", label: "Body", type: objectType }],
    outputs: [{ id: "response", label: "Response", type: objectType }],
    inspectorFields: [
      { path: "url", label: "URL", kind: "text", required: true, pattern: "^https://" },
      {
        path: "method",
        inlinePort: { direction: "output", id: "response" },
        label: "Method",
        kind: "select",
        defaultValue: "GET",
        options: [
          { label: "GET", value: "GET" },
          { label: "POST", value: "POST" },
        ],
      },
      {
        path: "body",
        label: "Body",
        kind: "json",
        visibleWhen: { path: "method", equals: ["POST"] },
      },
      { path: "headers", label: "Headers", kind: "key-value", section: "Advanced" },
      { path: "auth.token", label: "Token", kind: "secret-ref", section: "Advanced" },
    ],
  },
  {
    id: "template-lead-source",
    label: "Lead source",
    description: "Produces a typed lead object.",
    kind: "crm.lead.source",
    category: "CRM",
    outputs: [{ id: "lead", label: "Lead", type: leadType }],
  },
  {
    id: "template-score-lead",
    label: "Score lead",
    description: "Calculates a qualification score.",
    kind: "crm.lead.score",
    category: "CRM",
    inputs: [{ id: "lead", label: "Lead", type: leadType }],
    outputs: [{ id: "score", label: "Score", type: numberType }],
    inspectorFields: [
      {
        path: "model",
        label: "Scoring model",
        kind: "select",
        defaultValue: "rules",
        options: [
          { label: "Rules", value: "rules" },
          { label: "ML", value: "ml" },
        ],
      },
      {
        path: "threshold",
        inlinePort: { direction: "output", id: "score" },
        label: "Qualified at",
        kind: "number",
        min: 0,
        max: 100,
        unit: "pts",
        defaultValue: 70,
      },
      // Advanced settings stay in the inspector (#259): precise, less frequent adjustments.
      {
        path: "weights.engagement",
        label: "Engagement weight",
        description: "Share of the score that comes from engagement signals.",
        kind: "number",
        min: 0,
        max: 1,
        step: 0.05,
        slider: true,
        defaultValue: 0.5,
        section: "Advanced",
      },
      {
        path: "offset",
        label: "Score offset",
        description: "Added to every score before the threshold applies.",
        kind: "number",
        min: -50,
        max: 50,
        unit: "pts",
        section: "Advanced",
      },
    ],
  },
  {
    id: "template-qualification-rule",
    label: "Qualification rule",
    description: "Returns true when a lead should convert.",
    kind: "crm.lead.qualify",
    category: "CRM",
    inputs: [{ id: "score", label: "Score", type: numberType }],
    outputs: [{ id: "qualified", label: "Qualified", type: booleanType }],
    inspectorFields: [
      {
        path: "strict",
        inlinePort: { direction: "output", id: "qualified" },
        label: "Strict",
        description: "Qualify only above the threshold, not at it.",
        kind: "boolean",
        defaultValue: false,
      },
    ],
  },
  {
    id: "template-create-deal",
    label: "Create deal",
    description: "Creates a pipeline opportunity.",
    kind: "crm.deal.create",
    category: "CRM",
    inputs: [{ id: "lead", label: "Lead", type: qualifiedLeadType }],
  },
  {
    id: "template-send-message",
    label: "Send message",
    description: "Delivers a notification or email.",
    kind: "messaging.send",
    category: "Messaging",
    inputs: [{ id: "message", label: "Message", type: objectType }],
  },
  // Human tasks come from the built-in "Human task" templates (Approval, Human input; #105).
  {
    // Deliberately invalid host template: its port type is not declared, so the palette lists it
    // disabled with the registry diagnostic instead of hiding it or creating a broken node.
    id: "template-legacy-contact-sync",
    label: "Legacy contact sync",
    description: "Imports contacts from a retired CRM.",
    kind: "crm.legacy.sync",
    category: "CRM",
    inputs: [{ id: "contact", label: "Contact", type: { kind: "ref", name: "LegacyContact" } }],
  },
] satisfies WorkflowEditorNodeTemplate<ExampleNodeData>[];

/**
 * The Newton √2 body (TECH-004). The stop predicate is composed from ordinary typed nodes:
 * converged = (|next − previous| ≤ tolerance) AND (|next² − target| < epsilon). The residual
 * |next² − target| is also exposed as the named numeric measurement `residual`. Pages compiles the
 * body; a runner evaluates it.
 */
function newtonSquareRootBody(): WorkflowEditorNodeComposition<ExampleNodeData> {
  return {
    nodes: [
      {
        id: "newton-step",
        label: "Newton step",
        description: "next = (estimate + target / estimate) / 2",
        kind: "math.sqrt.newtonStep",
        x: 0,
        y: 0,
        inputs: [
          { id: "estimate", label: "Estimate", type: numberType },
          { id: "target", label: "Target", type: numberType },
        ],
        outputs: [{ id: "next", label: "Next", type: numberType }],
      },
      {
        id: "within-tolerance",
        label: "Within tolerance",
        kind: "math.compare.withinTolerance",
        x: 260,
        y: 0,
        inputs: [
          { id: "previous", label: "Previous", type: numberType },
          { id: "next", label: "Next", type: numberType },
        ],
        outputs: [{ id: "converged", label: "Converged", type: booleanType }],
        data: { tolerance: 1e-9 },
      },
      {
        id: "square",
        label: "Square",
        description: "squared = value × value",
        kind: "math.square",
        x: 260,
        y: 200,
        inputs: [{ id: "value", label: "Value", type: numberType }],
        outputs: [{ id: "squared", label: "Squared", type: numberType }],
      },
      {
        id: "residual",
        label: "Absolute difference",
        description: "difference = |left − right|",
        kind: "math.absoluteDifference",
        x: 520,
        y: 200,
        inputs: [
          { id: "left", label: "Left", type: numberType },
          { id: "right", label: "Right", type: numberType },
        ],
        outputs: [{ id: "difference", label: "Difference", type: numberType }],
      },
      {
        ...defaultWorkflowEditorNodeTemplates.find((item) => item.kind === "json.number")!,
        id: "epsilon",
        label: "Epsilon",
        x: 520,
        y: 400,
        minimized: false,
        data: { value: 1e-12, sourceName: "epsilon" },
      } as WorkflowEditorNode<ExampleNodeData>,
      {
        id: "below-epsilon",
        label: "Less than",
        description: "result = value < limit",
        kind: "math.compare.lessThan",
        x: 780,
        y: 260,
        inputs: [
          { id: "value", label: "Value", type: numberType },
          { id: "limit", label: "Limit", type: numberType },
        ],
        outputs: [{ id: "result", label: "Result", type: booleanType }],
      },
      {
        id: "both",
        label: "Both true",
        description: "result = first AND second",
        kind: "logic.and",
        x: 1040,
        y: 120,
        inputs: [
          { id: "first", label: "First", type: booleanType },
          { id: "second", label: "Second", type: booleanType },
        ],
        outputs: [{ id: "result", label: "Result", type: booleanType }],
      },
    ],
    edges: [
      {
        id: "step-next",
        sourceNodeId: "newton-step",
        sourcePortId: "next",
        targetNodeId: "within-tolerance",
        targetPortId: "next",
      },
      edge("newton-step", "next", "square", "value"),
      edge("square", "squared", "residual", "left"),
      edge("residual", "difference", "below-epsilon", "value"),
      edge("epsilon", "value", "below-epsilon", "limit"),
      edge("within-tolerance", "converged", "both", "first"),
      edge("below-epsilon", "result", "both", "second"),
    ],
    inputBoundaries: [
      { wrapperPortId: "state", nodeId: "newton-step", portId: "estimate" },
      { wrapperPortId: "state", nodeId: "within-tolerance", portId: "previous" },
      { wrapperPortId: "target", nodeId: "newton-step", portId: "target" },
      { wrapperPortId: "target", nodeId: "residual", portId: "right" },
    ],
    outputBoundaries: [
      { wrapperPortId: "next", nodeId: "newton-step", portId: "next" },
      { wrapperPortId: "converged", nodeId: "both", portId: "result" },
      { wrapperPortId: "residual", nodeId: "residual", portId: "difference" },
    ],
  };
}

function newtonSquareRootIteration(id: string, x: number, y: number) {
  return createWorkflowEditorIterationNode<ExampleNodeData>({
    id,
    label: "Refine square root",
    x,
    y,
    stateType: { kind: "typescript", source: "number" },
    maxIterations: 10,
    invariantInputs: [{ id: "target", label: "Target", type: numberType }],
    body: newtonSquareRootBody(),
  });
}

const {
  id: _iterationId,
  x: _iterationX,
  y: _iterationY,
  ...newtonIteration
} = newtonSquareRootIteration("template", 0, 0);

const {
  id: _emptyIterationId,
  x: _emptyIterationX,
  y: _emptyIterationY,
  ...emptyIteration
} = createWorkflowEditorIterationNode<ExampleNodeData>({
  id: "template",
  label: "Bounded iteration",
  x: 0,
  y: 0,
  stateType: { kind: "typescript", source: "number" },
  maxIterations: 10,
  invariantInputs: [{ id: "target", label: "Target", type: numberType }],
  body: { nodes: [], edges: [], inputBoundaries: [], outputBoundaries: [] },
});

// Ordinary body nodes of the Newton example, offered in the palette so authors can compose their
// own stop predicates and measurements (TECH-004). Constants come from the JSON Number node.
const newtonBodyTemplates: WorkflowEditorNodeTemplate<ExampleNodeData>[] = newtonSquareRootBody()
  .nodes.filter((node) => node.kind !== "json.number")
  .map(({ id, x: _x, y: _y, ...node }) => ({
    ...node,
    id: `template-${id}`,
    category: node.kind?.startsWith("logic.") ? "Logic" : "Math",
  }));

const iterationTemplates: WorkflowEditorNodeTemplate<ExampleNodeData>[] = [
  {
    ...newtonIteration,
    id: "template-bounded-newton-iteration",
    label: "Bounded iteration (Newton step)",
    description: "Refines a square root at most 10 times; a runner executes it.",
    category: "Control flow",
  },
  {
    ...emptyIteration,
    id: "template-bounded-iteration",
    label: "Bounded iteration (empty body)",
    description: "Repeats a body you build at most 10 times; open it with Open body.",
    category: "Control flow",
  },
  ...newtonBodyTemplates,
];

const nodeTemplates: ReadonlyArray<WorkflowEditorNodeTemplate<ExampleNodeData>> = [
  ...domainTemplates,
  ...iterationTemplates,
  ...(defaultWorkflowEditorNodeTemplates as ReadonlyArray<
    WorkflowEditorNodeTemplate<ExampleNodeData>
  >),
];

function createExamplesLibrary(): ExampleLibrary {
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

function edge(
  sourceNodeId: string,
  sourcePortId: string,
  targetNodeId: string,
  targetPortId: string,
) {
  return {
    id: `${sourceNodeId}:${sourcePortId}->${targetNodeId}:${targetPortId}`,
    sourceNodeId,
    sourcePortId,
    targetNodeId,
    targetPortId,
  };
}

function App() {
  const [resetToken, setResetToken] = useState(0);
  const [compilation, setCompilation] = useState<CompilationResult | null>(null);
  const [editorSettings, setEditorSettings] = useState(loadWorkbenchSettings);
  const [sharedTemplates, setSharedTemplates] = useState(loadSharedTemplates);
  const catalog = useMemo(() => [...nodeTemplates, ...sharedTemplates], [sharedTemplates]);
  const initialLibrary = useMemo(createExamplesLibrary, [resetToken]);
  // The latest library, so "Compile workflow" can resolve Workflow References (#95).
  const libraryRef = useRef<WorkflowEditorLibrary | null>(null);
  // Trigger activation needs a connected Workflow Engine host (#91); static Pages has none.
  const [engineHost] = useState(readExampleEngineHostConfig);
  // Run results and artifact downloads come from the same host (#102). The latest run a trigger
  // started is shown for its document; without a host nothing claims a run or a file.
  const resultsHost = useMemo(
    () => (engineHost ? createWorkflowEngineHttpResultsHost(engineHost) : undefined),
    [engineHost],
  );
  const [activeDocumentId, setActiveDocumentId] = useState<string>();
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
  // Activation and tests compile alike, so a test of an unchanged design reuses its version.
  const compileForHost = useCallback(
    (document: WorkflowEditorDocument<unknown, unknown>) =>
      compileWorkflowEditorDocument(document as WorkflowEditorDocument, {
        typeDefinitions,
        resolveWorkflowReference: createWorkflowEditorLibraryReferenceResolver(
          libraryRef.current ?? (initialLibrary as unknown as WorkflowEditorLibrary),
        ),
        nodeTemplates: catalog as readonly WorkflowEditorNodeTemplate<unknown>[],
        compositions: "expand",
      }),
    [catalog, initialLibrary],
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
              workflow: compileForHost(document),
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
    [runHost, followRun, compileForHost],
  );
  const triggerActivation = useMemo(() => {
    if (!engineHost || !resultsHost) return undefined;
    const host = createWorkflowEngineHttpTriggerHost({
      ...engineHost,
      label: `Workflow Engine · ${new URL(engineHost.baseUrl).host}`,
      compile: compileForHost,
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
  }, [engineHost, resultsHost, compileForHost, followRun]);
  const onLibraryChange = useCallback((library: WorkflowEditorLibrary<ExampleNodeData>) => {
    libraryRef.current = library as unknown as WorkflowEditorLibrary;
    setActiveDocumentId(library.activeDocumentId ?? undefined);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(settingsStorageKey, JSON.stringify(editorSettings));
    } catch {
      // Keep host settings usable when local storage is unavailable.
    }
  }, [editorSettings]);

  // Shared settings and input bindings (#191): one canvas preference and a few shell commands.
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [shellStatus, setShellStatus] = useState("");
  const [shellDispatches, setShellDispatches] = useState(0);
  const sharedSettings = useWorkbenchSharedSettings(setShellStatus);
  useStudioColorScheme(sharedSettings.colorScheme);
  /** `fallback` is the toolbar context's document; the F8 shortcut has none. */
  const compileActiveWorkflow = (fallback?: ExampleDocument) => {
    const library = libraryRef.current ?? (initialLibrary as unknown as WorkflowEditorLibrary);
    // An iteration body view (#94) compiles the whole document that stores it.
    const active = libraryRef.current?.documents.find(
      (entry) => entry.id === library.activeDocumentId,
    );
    const document =
      (active?.document as ExampleDocument | undefined) ??
      fallback ??
      initialLibrary.documents.find((entry) => entry.id === initialLibrary.activeDocumentId)
        ?.document;
    if (document) setCompilation(compileExample(document, library, catalog));
  };
  const toggleReadOnly = () => {
    const next = !sharedSettings.readOnly;
    sharedSettings.set(readOnlySettingId, { type: "bool", value: next });
    setShellStatus(next ? "Canvas is read-only." : "Canvas is editable.");
  };
  const shellBindings = useWorkbenchShellBindings({
    suspended: preferencesOpen,
    onStatus: setShellStatus,
    handlers: {
      [workbenchShellActions.compileWorkflow]: () => {
        setShellDispatches((count) => count + 1);
        compileActiveWorkflow();
        setShellStatus("Compiled the open workflow.");
      },
      [workbenchShellActions.toggleReadOnly]: () => {
        setShellDispatches((count) => count + 1);
        toggleReadOnly();
      },
    },
  });

  const resetExamples = () => {
    window.localStorage.removeItem(storageKey);
    window.localStorage.removeItem(settingsStorageKey);
    window.localStorage.removeItem(sharedTemplatesStorageKey);
    setSharedTemplates([]);
    setEditorSettings({ editor: defaultWorkflowEditorBuiltInSettings });
    setResetToken((current) => current + 1);
  };

  return (
    <main
      data-shell-dispatches={shellDispatches}
      data-canvas-read-only={sharedSettings.readOnly ? "true" : "false"}
      // Shell commands that change a preference apply once the shared settings session is ready.
      data-shared-settings={sharedSettings.session ? "ready" : "loading"}
      // Studio theme metadata (#250); its tokens come from the single Studio stylesheet.
      {...studioTheme.dataAttribute}
      className={cn(
        studioTheme.className,
        "grid h-screen min-h-0 min-w-80 overflow-hidden bg-background font-sans text-foreground",
      )}
    >
      <h1 className="sr-only">Workflow Editor</h1>
      <WorkflowEditor
        key={resetToken}
        storageKey={storageKey}
        initialLibrary={initialLibrary}
        onLibraryChange={onLibraryChange}
        settings={editorSettings}
        onSettingsChange={setEditorSettings}
        readOnly={sharedSettings.readOnly}
        // The canvas owns the viewport: chrome is one compact header row above an edge-to-edge
        // workbench, with no outer frame or gutter (#250).
        className="grid h-full min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] gap-0 [&_[data-slot='workbench-layout']]:min-h-0 [&_[data-slot='workbench-layout']]:rounded-none [&_[data-slot='workbench-layout']]:border-0 [&_[data-slot='workbench-layout']>div]:min-h-0"
        nodeTemplates={catalog}
        onNodeTemplatesChange={(templates) => {
          // Only published shared revisions are host-writable here; built-in templates stay fixed.
          const next = templates.filter(
            (template) => template.shared,
          ) as WorkflowEditorNodeTemplate<ExampleNodeData>[];
          setSharedTemplates(next);
          try {
            window.localStorage.setItem(sharedTemplatesStorageKey, JSON.stringify(next));
          } catch {
            // Shared templates stay usable for this session without local storage.
          }
        }}
        typeDefinitions={typeDefinitions}
        triggerActivation={triggerActivation}
        execution={activeDocumentId ? runResults[activeDocumentId] : undefined}
        artifactAccess={artifactAccess}
        humanTasks={humanTasks}
        onRunWorkflow={onRunWorkflow}
        onTestWorkflow={onTestWorkflow}
        compactControls
        showDocumentPath={false}
        showDocumentStats={false}
        showWorkbenchStats={false}
        renderToolbarActions={(context) => (
          <>
            <EditorToolbarButton
              label="Compile workflow"
              icon={<FileCode2Icon aria-hidden="true" />}
              showLabel
              onClick={() => compileActiveWorkflow(context.document)}
            />
            <EditorToolbarButton
              label="Preferences"
              icon={<SlidersHorizontalIcon aria-hidden="true" />}
              showLabel
              variant={preferencesOpen ? "secondary" : "ghost"}
              aria-expanded={preferencesOpen}
              onClick={() => setPreferencesOpen((open) => !open)}
            >
              Preferences
              {sharedSettings.readOnly ? (
                <Badge variant="outline" className="ml-0.5 border-warning/60 text-foreground">
                  Read-only
                </Badge>
              ) : null}
            </EditorToolbarButton>
          </>
        )}
        renderCompactMenuActions={() => (
          <Button type="button" size="sm" variant="outline" onClick={resetExamples}>
            Reset examples
          </Button>
        )}
        // Category headings already group these rows. Leave the line for the full name.
        renderNodeTemplate={(template) => (
          <span className="grid w-full min-w-0 gap-0.5">
            <strong className="truncate text-sm font-medium text-foreground">
              {template.label}
            </strong>
            {template.description ? (
              <span
                className="block truncate text-xs font-normal text-muted-foreground"
                title={template.description}
              >
                {template.description}
              </span>
            ) : null}
          </span>
        )}
      />
      {compilation ? (
        <CompilationPanel result={compilation} onClose={() => setCompilation(null)} />
      ) : null}
      {preferencesOpen ? (
        <ShellPreferencesPanel
          session={sharedSettings.session}
          values={sharedSettings.values}
          onSettingChange={sharedSettings.set}
          onResetSettings={sharedSettings.resetAll}
          profile={shellBindings.profile}
          onProfileChange={shellBindings.changeProfile}
          onClose={() => setPreferencesOpen(false)}
        />
      ) : null}
      <p role="status" className="sr-only" data-shell-status="">
        {shellStatus}
      </p>
    </main>
  );
}

type CompilationResult =
  | { ok: true; compiled: CompiledWorkflow; summary: string }
  | { ok: false; problems: string[] };

/** Compiles the authored document; Pages has no runner, so nothing is executed. */
function compileExample(
  document: ExampleDocument,
  library: WorkflowEditorLibrary,
  catalog: readonly WorkflowEditorNodeTemplate<ExampleNodeData>[],
): CompilationResult {
  try {
    const compiled = compileWorkflowEditorDocument(document as WorkflowEditorDocument, {
      typeDefinitions,
      resolveWorkflowReference: createWorkflowEditorLibraryReferenceResolver(library),
      // Linked shared templates (#65) resolve through the catalog; composed nodes are inlined.
      nodeTemplates: catalog as readonly WorkflowEditorNodeTemplate<unknown>[],
      compositions: "expand",
    });
    const iterations = compiled.nodes.flatMap((node) => ("iteration" in node ? [node] : []));
    const loops = iterations.map(({ iteration }) => {
      const measured = iteration.body.outputs.measurements?.map(({ id }) => id).join(", ");
      return `max ${iteration.maxIterations}, ${iteration.stop.kind === "body-output" ? "stops when converged" : "stops only at the limit"}${measured ? `, measures ${measured}` : ""}`;
    });
    const detail = loops.length
      ? `${loops.length} bounded iteration${loops.length === 1 ? "" : "s"} (${loops.join("; ")})`
      : `${compiled.nodes.length} nodes`;
    return {
      ok: true,
      compiled,
      summary: `Compiled contract v${compiled.version} · ${detail} · not executed`,
    };
  } catch (error) {
    if (error instanceof WorkflowEditorCompileError) {
      return {
        ok: false,
        problems: error.diagnostics.map(
          (diagnostic) => `${diagnostic.code} — ${diagnostic.message}`,
        ),
      };
    }
    return { ok: false, problems: [error instanceof Error ? error.message : String(error)] };
  }
}

function CompilationPanel({ result, onClose }: { result: CompilationResult; onClose: () => void }) {
  return (
    <section
      aria-label={result.ok ? "Compiled contract" : "Compilation failed"}
      className="fixed top-14 right-3 z-50 grid max-h-[70vh] w-[min(30rem,calc(100vw-1.5rem))] gap-2 overflow-auto rounded-md border border-border bg-popover p-3 text-sm text-popover-foreground shadow-lg"
    >
      <div className="flex items-start justify-between gap-2">
        {result.ok ? (
          <strong className="[overflow-wrap:anywhere]">{result.summary}</strong>
        ) : (
          <strong>Compilation failed</strong>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label="Close compiled contract"
          onClick={onClose}
        >
          Close
        </Button>
      </div>
      {result.ok ? (
        <pre className="max-h-[50vh] overflow-auto rounded-md bg-muted p-2 font-mono text-xs">
          {JSON.stringify(result.compiled, null, 2)}
        </pre>
      ) : (
        <ul role="alert" className="grid list-disc gap-1 pl-5 text-destructive">
          {result.problems.map((problem, index) => (
            <li key={`${index}:${problem}`} className="[overflow-wrap:anywhere]">
              {problem}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
