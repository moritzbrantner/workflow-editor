import {
  defaultWorkflowEditorNodeTemplates,
  createWorkflowEditorIterationNode,
  type WorkflowEditorDocument,
  type WorkflowEditorNode,
  type WorkflowEditorNodeComposition,
  type WorkflowEditorNodeTemplate,
  type WorkflowEditorPortType,
  type WorkflowEditorTypeDefinition,
} from "@moritzbrantner/workflow-editor";

import { crmTypeDefinitions, leadType, qualifiedLeadType } from "./reference-examples";

export type ExampleNodeData = Record<string, unknown>;
export type ExampleDocument = WorkflowEditorDocument<ExampleNodeData>;

export const stringType = { kind: "string" } satisfies WorkflowEditorPortType;
export const numberType = { kind: "number" } satisfies WorkflowEditorPortType;
export const booleanType = { kind: "boolean" } satisfies WorkflowEditorPortType;
export const anyType = { kind: "any" } satisfies WorkflowEditorPortType;
export const objectType = { kind: "object" } satisfies WorkflowEditorPortType;
export const incidentType = { kind: "ref", name: "Incident" } satisfies WorkflowEditorPortType;

export const typeDefinitions: readonly WorkflowEditorTypeDefinition[] = [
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

export const domainTemplates = [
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
    description:
      "Broken on purpose, to show how the editor lists a node whose type is missing from the app.",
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

export function newtonSquareRootIteration(id: string, x: number, y: number) {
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

export const nodeTemplates: ReadonlyArray<WorkflowEditorNodeTemplate<ExampleNodeData>> = [
  ...domainTemplates,
  ...iterationTemplates,
  ...(defaultWorkflowEditorNodeTemplates as ReadonlyArray<
    WorkflowEditorNodeTemplate<ExampleNodeData>
  >),
];

export function edge(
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
