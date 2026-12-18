import "./styles.css";

import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";

import {
  WorkflowEditor,
  activeWorkflowEditorEntry,
  composeWorkflowEditorNodes,
  createWorkflowEditorIterationNode,
  createWorkflowEditorEntry,
  createWorkflowEditorLibrary,
  normalizeWorkflowEditorDocument,
  type WorkflowEditorDocumentPathItem,
  type WorkflowEditorDocument,
  type WorkflowEditorLibrary,
  type WorkflowEditorNodeTemplate,
  type WorkflowWorkbenchSelection,
  type WorkflowExecutionSnapshot,
} from "@moritzbrantner/workflow-editor";
import {
  createEdgeValuesFixtureArtifactAccess,
  createEdgeValuesFixtureSnapshot,
  edgeValuesFixtureDocument,
} from "../../edge-run-values.fixtures";

/** Host-side run snapshots the fixture can switch between (`?execution=1`). */
const demoFixtureRuns: Record<string, WorkflowExecutionSnapshot> = {
  running: {
    runId: "run-1",
    state: "running",
    nodes: {
      input: { state: "succeeded", attempt: 1 },
      transform: { state: "running", attempt: 1, progress: 0.5 },
      output: { state: "queued" },
    },
  },
  failed: {
    runId: "run-1",
    state: "failed",
    nodes: {
      input: { state: "succeeded", attempt: 1 },
      transform: { state: "failed", attempt: 1, errorSummary: "Upstream timeout" },
      output: { state: "skipped" },
    },
  },
  retrying: {
    runId: "run-1",
    state: "running",
    nodes: {
      input: { state: "succeeded", attempt: 1 },
      transform: { state: "running", attempt: 2 },
      output: { state: "queued" },
    },
  },
  previous: {
    runId: "run-0",
    state: "succeeded",
    mode: "historical",
    nodes: {
      input: { state: "succeeded", attempt: 1 },
      transform: { state: "succeeded", attempt: 1, outputSummary: "ok" },
      output: { state: "succeeded", attempt: 1 },
    },
  },
};

const demoDocument: WorkflowEditorDocument = normalizeWorkflowEditorDocument({
  nodes: [
    {
      id: "input",
      label: "Input",
      x: 0,
      y: 0,
      category: "Source",
      outputs: [{ id: "out", label: "Out", type: { kind: "string" } }],
    },
    {
      id: "transform",
      label: "Transform",
      x: 280,
      y: 0,
      category: "Processor",
      inputs: [{ id: "in", label: "In", type: { kind: "string" } }],
      outputs: [{ id: "out", label: "Out", type: { kind: "string" } }],
    },
    {
      id: "output",
      label: "Output",
      x: 560,
      y: 0,
      category: "Sink",
      inputs: [{ id: "in", label: "In", type: { kind: "string" } }],
    },
  ],
  edges: [
    {
      id: "input-transform",
      sourceNodeId: "input",
      sourcePortId: "out",
      targetNodeId: "transform",
      targetPortId: "in",
    },
  ],
}).document;

const text = { kind: "string" } as const;
const count = { kind: "number" } as const;

/**
 * `?fixture=conversion` (#256): a text connection to split, an unconnected text node to drag onto
 * it, and a number source whose direct connection to a text input is refused, with a catalog that
 * holds one converter (Format number),
 * a text template with several inputs (Join text) and one in the wrong direction (Parse number).
 */
const conversionDocument: WorkflowEditorDocument = normalizeWorkflowEditorDocument({
  nodes: [
    {
      id: "label",
      label: "Label",
      kind: "test.label",
      x: 0,
      y: 0,
      outputs: [{ id: "out", label: "Out", type: text }],
    },
    {
      id: "display",
      label: "Display",
      kind: "test.display",
      x: 640,
      y: 0,
      inputs: [{ id: "in", label: "In", type: text }],
    },
    {
      id: "count",
      label: "Count",
      kind: "test.count",
      x: 0,
      y: 260,
      outputs: [{ id: "out", label: "Out", type: count }],
    },
    {
      id: "report",
      label: "Report",
      kind: "test.report",
      x: 640,
      y: 260,
      inputs: [{ id: "in", label: "In", type: text }],
    },
    // An unconnected text node to drag onto a connection.
    {
      id: "tidy",
      label: "Tidy",
      kind: "test.tidy",
      x: 60,
      y: 140,
      inputs: [{ id: "text", label: "Text", type: text }],
      outputs: [{ id: "text", label: "Text", type: text }],
    },
  ],
  edges: [
    {
      id: "label-display",
      sourceNodeId: "label",
      sourcePortId: "out",
      targetNodeId: "display",
      targetPortId: "in",
    },
  ],
}).document;

const conversionNodeTemplates: WorkflowEditorNodeTemplate<Record<string, unknown>>[] = [
  {
    id: "format-number",
    label: "Format number",
    kind: "test.format-number",
    category: "Conversion",
    inputs: [{ id: "value", label: "Value", type: count }],
    outputs: [{ id: "text", label: "Text", type: text }],
  },
  {
    id: "trim-text",
    label: "Trim text",
    kind: "test.trim-text",
    category: "Text",
    inputs: [{ id: "text", label: "Text", type: text }],
    outputs: [{ id: "text", label: "Text", type: text }],
  },
  {
    id: "join-text",
    label: "Join text",
    kind: "test.join-text",
    category: "Text",
    inputs: [
      { id: "left", label: "Left", type: text },
      { id: "right", label: "Right", type: text },
    ],
    outputs: [{ id: "text", label: "Text", type: text }],
  },
  {
    id: "parse-number",
    label: "Parse number",
    kind: "test.parse-number",
    category: "Conversion",
    inputs: [{ id: "text", label: "Text", type: text }],
    outputs: [{ id: "value", label: "Value", type: count }],
  },
];

/**
 * `?fixture=nested` (#257): two levels of workflow references, two instances of one reference,
 * a missing reference, an iteration body and an embedded composition. "Enrich" and its nested
 * lookup share one name, so the breadcrumbs must tell them apart.
 */
function createNestedFixtureLibrary() {
  const step = (id: string, label: string, x: number, y: number) => ({
    id,
    label,
    x,
    y,
    inputs: [{ id: "in", label: "In", type: text }],
    outputs: [{ id: "out", label: "Out", type: text }],
  });
  const link = (source: string, target: string) => ({
    id: `${source}-${target}`,
    sourceNodeId: source,
    sourcePortId: "out",
    targetNodeId: target,
    targetPortId: "in",
  });
  const withComposition = composeWorkflowEditorNodes(
    normalizeWorkflowEditorDocument({
      nodes: [
        {
          id: "intake",
          label: "Intake",
          x: 0,
          y: 150,
          outputs: [{ id: "out", label: "Out", type: text }],
        },
        {
          ...step("enrich-billing", "Enrich billing", 300, 0),
          workflowRef: { documentId: "enrich" },
        },
        {
          ...step("enrich-shipping", "Enrich shipping", 300, 150),
          workflowRef: { documentId: "enrich" },
        },
        {
          ...step("legacy", "Legacy step", 300, 300),
          workflowRef: { documentId: "archived-step" },
        },
        step("trim", "Trim", 620, 0),
        step("lowercase", "Lowercase", 880, 0),
      ],
      edges: [
        link("intake", "enrich-billing"),
        link("intake", "enrich-shipping"),
        link("enrich-billing", "trim"),
        link("trim", "lowercase"),
      ],
    }).document,
    ["trim", "lowercase"],
    { id: "normalize", label: "Normalize" },
  );
  const orders: WorkflowEditorDocument = {
    ...withComposition,
    nodes: [
      ...withComposition.nodes,
      createWorkflowEditorIterationNode({
        id: "retry",
        label: "Retry until valid",
        x: 620,
        y: 220,
        stateType: text,
        maxIterations: 5,
        body: {
          nodes: [step("validate", "Validate", 0, 0), step("repair", "Repair", 280, 0)],
          edges: [link("validate", "repair")],
          inputBoundaries: [],
          outputBoundaries: [],
        },
      }),
    ],
  };
  const enrich = normalizeWorkflowEditorDocument({
    nodes: [
      { ...step("lookup", "Lookup address", 0, 0), workflowRef: { documentId: "lookup" } },
      step("merge", "Merge", 320, 0),
    ],
    edges: [link("lookup", "merge")],
  }).document;
  const lookup = normalizeWorkflowEditorDocument({
    nodes: [step("geocode", "Geocode", 0, 0), step("score", "Score", 320, 0)],
    edges: [link("geocode", "score")],
  }).document;
  return createWorkflowEditorLibrary({
    activeDocumentId: "orders",
    documents: [
      createWorkflowEditorEntry({ id: "orders", name: "Order Pipeline", document: orders }),
      createWorkflowEditorEntry({ id: "enrich", name: "Enrich", document: enrich }),
      createWorkflowEditorEntry({ id: "lookup", name: "Enrich", document: lookup }),
    ],
  });
}

const fixtureName = new URLSearchParams(globalThis.location?.search ?? "").get("fixture");
const conversionFixture = fixtureName === "conversion";
/**
 * `?fixture=edge-values` (#258): connection values of deterministic, test-only engine-shaped runs
 * (`src/edge-run-values.fixtures.ts`); never presented as live execution outside this fixture app.
 */
const edgeValuesFixture = fixtureName === "edge-values";
const initialDocument = conversionFixture
  ? conversionDocument
  : edgeValuesFixture
    ? edgeValuesFixtureDocument
    : demoDocument;
const fixtureRuns: Record<string, WorkflowExecutionSnapshot> = edgeValuesFixture
  ? Object.fromEntries(
      (["succeeded", "failed", "simulated", "running"] as const).map((run) => [
        run,
        createEdgeValuesFixtureSnapshot(run),
      ]),
    )
  : demoFixtureRuns;
const fixtureArtifactAccess = edgeValuesFixture
  ? createEdgeValuesFixtureArtifactAccess()
  : undefined;

const initialLibrary =
  fixtureName === "nested"
    ? createNestedFixtureLibrary()
    : createWorkflowEditorLibrary({
        activeDocumentId: "demo-workflow",
        documents: [
          createWorkflowEditorEntry({
            id: "demo-workflow",
            name: "Demo Workflow",
            document: initialDocument,
          }),
        ],
      });

const demoNodeTemplates: WorkflowEditorNodeTemplate<Record<string, unknown>>[] = [
  {
    id: "decision",
    label: "Decision",
    description: "Route a workflow by condition.",
    category: "Logic",
    categoryPath: ["Logic", "Branches"],
    inputs: [{ id: "in", label: "In", type: { kind: "string" } }],
    outputs: [
      { id: "yes", label: "Yes", type: { kind: "string" } },
      { id: "no", label: "No", type: { kind: "string" } },
    ],
  },
  {
    id: "webhook",
    label: "Webhook",
    description: "Send workflow data to an HTTP endpoint.",
    category: "Integration",
    categoryPath: ["Integration", "Outbound"],
    inputs: [{ id: "in", label: "In", type: { kind: "string" } }],
  },
  {
    id: "json-string",
    label: "String",
    description: "Create a JSON string value.",
    kind: "json.string",
    category: "JSON",
    minimized: true,
    outputs: [{ id: "value", label: "Value", type: { kind: "string" } }],
    data: { value: "hello" },
  },
  {
    id: "json-number",
    label: "Number",
    description: "Create a JSON number value.",
    kind: "json.number",
    category: "JSON",
    minimized: true,
    outputs: [{ id: "value", label: "Value", type: { kind: "number" } }],
    data: { value: 0 },
  },
  {
    id: "json-object",
    label: "Object",
    description: "Construct a JSON object from named input properties.",
    kind: "json.object",
    category: "JSON",
    inputs: [
      {
        id: "property",
        label: "Add property",
        type: { kind: "any" },
        badge: "new",
        metadata: { objectConstructorRole: "add-property" },
      },
    ],
    outputs: [{ id: "value", label: "Object", type: { kind: "object" } }],
    data: { properties: {} },
  },
];

const nodeTemplates = conversionFixture ? conversionNodeTemplates : demoNodeTemplates;

function App() {
  const searchParams = new URLSearchParams(window.location.search);
  const storageKey = searchParams.get("storageKey") ?? "workflow-editor-playwright";
  if (searchParams.get("clearStorageKey") === "1") {
    window.localStorage.removeItem(storageKey);
    searchParams.delete("clearStorageKey");
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${searchParams.size > 0 ? `?${searchParams}` : ""}${
        window.location.hash
      }`,
    );
  }
  const readOnly = searchParams.get("readonly") === "1";
  const maxDepth = Number(searchParams.get("maxDepth") ?? 64);
  const showExecutionControls = searchParams.get("execution") === "1";
  const [execution, setExecution] = useState<WorkflowExecutionSnapshot | null>(null);
  const [library, setLibrary] = useState<WorkflowEditorLibrary>(initialLibrary);
  const [selection, setSelection] = useState<WorkflowWorkbenchSelection>(null);
  const [documentPath, setDocumentPath] = useState<WorkflowEditorDocumentPathItem[]>([
    { documentId: "demo-workflow" },
  ]);
  const activeEntry = activeWorkflowEditorEntry(library);
  const document = activeEntry?.document ?? initialDocument;
  const selectedNodeId = selection?.type === "node" ? selection.id : null;
  const selectedEdgeId = selection?.type === "edge" ? selection.id : null;
  const summary = useMemo(
    () => ({
      activeDocumentId: library.activeDocumentId,
      edges: document.edges.map((edge) => edge.id).sort(),
      nodes: document.nodes.map((node) => node.id).sort(),
      selected: selection ? `${selection.type}:${selection.id}` : "none",
      versions: activeEntry?.versions.length ?? 0,
    }),
    [activeEntry?.versions.length, document, library.activeDocumentId, selection],
  );

  return (
    <div role="main" aria-label="Workflow editor Playwright fixture">
      <h1
        style={{
          clip: "rect(0 0 0 0)",
          clipPath: "inset(50%)",
          height: 1,
          overflow: "hidden",
          position: "absolute",
          whiteSpace: "nowrap",
          width: 1,
        }}
      >
        Workflow editor Playwright fixture
      </h1>
      <WorkflowEditor
        storageKey={storageKey}
        initialLibrary={initialLibrary}
        readOnly={readOnly}
        maxNestedWorkflowDepth={Number.isFinite(maxDepth) ? maxDepth : 64}
        nodeTemplates={nodeTemplates}
        renderNodeTemplate={(template) => (
          <span>
            <strong>{template.label}</strong>
            {template.description ? <span> {template.description}</span> : null}
          </span>
        )}
        execution={execution}
        {...(fixtureArtifactAccess ? { artifactAccess: fixtureArtifactAccess } : {})}
        onLibraryChange={setLibrary}
        onDocumentPathChange={setDocumentPath}
        onSelectionChange={setSelection}
      />
      {showExecutionControls ? (
        <section aria-label="Run controls">
          {Object.keys(fixtureRuns).map((key) => (
            <button key={key} type="button" onClick={() => setExecution(fixtureRuns[key]!)}>
              Show {key} run
            </button>
          ))}
          <button type="button" onClick={() => setExecution(null)}>
            Clear run
          </button>
        </section>
      ) : null}
      <section aria-label="Test state">
        <div data-testid="active-document-name">{activeEntry?.name ?? ""}</div>
        <div data-testid="document-count">{library.documents.length}</div>
        <div data-testid="node-count">{document.nodes.length}</div>
        <div data-testid="edge-count">{document.edges.length}</div>
        <div data-testid="version-count">{activeEntry?.versions.length ?? 0}</div>
        <pre data-testid="summary-json">{JSON.stringify(summary)}</pre>
        <pre data-testid="document-json">{JSON.stringify(document)}</pre>
        <pre data-testid="library-json">{JSON.stringify(library)}</pre>
        <pre data-testid="document-path-json">{JSON.stringify(documentPath)}</pre>
        <pre data-testid="selection-json">{JSON.stringify(selection)}</pre>
        <pre data-testid="selected-node-id">{JSON.stringify(selectedNodeId)}</pre>
        <pre data-testid="selected-edge-id">{JSON.stringify(selectedEdgeId)}</pre>
      </section>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
