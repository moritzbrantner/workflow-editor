# @moritzbrantner/workflow-editor

Typed DAG workflow document utilities and a controlled React editor shell built on
`@moritzbrantner/graph-editor`.

[Open the example workbench](https://moritzbrantner.github.io/workflow-editor/)

The example workbench dogfoods the shared, commit-pinned settings and input-bindings
packages. Its toolbar's **Preferences** panel stores a **Read-only canvas** preference through
a `@moritzbrantner/settings-browser` session (user scope). The panel also rebinds two
workbench commands with the `@moritzbrantner/input-bindings-react` editor:
**Compile workflow** (`F8`) and **Toggle read-only canvas** (`F9`). The
`@moritzbrantner/input-bindings-web` runtime dispatches them while the panel is closed and
pauses while it is open. Bindings persist in the portable input-bindings format with an
explicit registry version. Corrupt stored preferences fall back to defaults. Canvas gestures,
node shortcuts, panning, wiring and selection stay with the editor. Compare the
[Graph Editor](https://moritzbrantner.github.io/graph-editor/) and
[Timeline Editor](https://moritzbrantner.github.io/timeline-editor/) examples.

[Product decisions and open questions](./docs/DECISION-ATLAS.md) describe the intended
experience; implementation status remains in code and GitHub issues.

## Native TypeScript ports

Open the workbench document menu and choose **TypeScript ports**. Use **Types** to edit
workflow declarations (for example `type Customer = { id: string; name?: string };`),
select a node on the canvas, and apply a TypeScript expression to its input or output.
Right-click a port or focus it and press Shift+F10 to inspect connection choices and
native incompatibility diagnostics. If/Merge/Filter expose their propagated possible
outputs in the Types panel. Export/import and saved versions retain declarations.

New port records use `{ kind: "typescript", source: "Customer" }`. A document's optional
`typeDeclarations` contains type aliases and interfaces, including generics. Existing
structured port records and host `typeDefinitions` are translated into compiler syntax;
they no longer define a separate assignability algorithm. Opaque legacy catalog names
(such as `order-item`) are encoded consistently for checking; saved reference names stay intact. Checking uses TypeScript 6,
strict mode, exact optional properties, and bundled ES2022/DOM libraries without network
or filesystem access. Imports, executable declarations, and compiler suppression comments are unsupported and diagnosed.
Static checking does not validate runtime payloads. Compiled version 1 preserves new port
records and includes optional `typeDeclarations`; legacy handoffs remain unchanged.
Pass `{ typeDefinitions }` as the compiler's second argument when a workflow uses a host
catalog: the handoff then carries those declarations alongside document-owned types.

## Install

The package is not published to npm. Install it as a commit-pinned git
dependency and trust it so its `prepare` script can build `dist`:

```json
{
  "dependencies": {
    "@moritzbrantner/workflow-editor": "git+https://github.com/moritzbrantner/workflow-editor.git#<commit-sha>"
  },
  "trustedDependencies": ["@moritzbrantner/workflow-editor"]
}
```

Pin a commit from `main`; bump the SHA to upgrade. `bun run verify:git-install` checks this
install path for the current (pushed) commit.

Its owner dependencies `@moritzbrantner/graph-editor`, `@moritzbrantner/ui` and
`@moenarch/editor-core` are pinned to built commits on their `dist/<package>` branches
(`github:moritzbrantner/<repo>#<sha>`, #291). They install without a build step, so only
`@moritzbrantner/workflow-editor` needs to be trusted. If your app depends on `ui` or `graph-editor`
directly, pin the same commits as this package's `package.json` so bun installs one copy of each.

The React workbench expects `react` as a peer dependency. Generic graph primitives,
layout, runtime operations, commands, and canvas behavior come from
`@moritzbrantner/graph-editor`; workflow-editor adds typed workflow semantics,
built-in workflow node templates, nested workflows, document-library persistence,
sharing, versions, settings, workflow panels, controls, and editor shell chrome.

## Package Boundary

- `@moritzbrantner/graph-editor` owns the generic graph model, document validation,
  graph indexes, mutation primitives, layout, runtime operations, commands, and canvas.
- `@moritzbrantner/workflow-editor` specializes those primitives for execution-ready
  directed acyclic workflow documents with native TypeScript port assignability, workflow
  constructor/decomposition behavior, workflow clipboard semantics, built-in templates,
  composed nodes, nested workflow references, persistence, sharing, history, settings,
  and workflow-specific panels/controls/editor shell.
- `WorkflowWorkbench` does not delegate to npm `GraphWorkbench`; it uses graph-editor
  runtime, operations, commands, and `GraphCanvas` primitives while workflow-editor keeps
  workflow-specific chrome, overlays, DAG validation, constructor expansion, composed nodes,
  and nested workflow behavior.

Import generic graph extension points from graph-editor directly:

```ts
import { WorkflowEditor } from "@moritzbrantner/workflow-editor";
import type { WorkflowEditorDocument } from "@moritzbrantner/workflow-editor/core";

import { createGraphEditorRuntime } from "@moritzbrantner/graph-editor/runtime";
import type { GraphEditorOperation } from "@moritzbrantner/graph-editor/operations";
```

## Main APIs

- `WorkflowWorkbench` for a workflow-specialized React graph editor whose generic runtime,
  operations, commands, and canvas are backed by `@moritzbrantner/graph-editor`.
- `WorkflowEditor` for a browser-first workflow editor shell with document library controls,
  local saving/loading, JSON import/export, explicit versions, and undo/redo.
- `defaultWorkflowEditorNodeTemplates`,
  `workflowEditorControlFlowNodeTemplates`,
  `workflowEditorJsonNodeTemplates`, and
  `workflowEditorCollectionNodeTemplates` for built-in control-flow, JSON value, and
  collection transform nodes.
- `normalizeWorkflowEditorDocument(...)`, `connectWorkflowEditorNodes(...)`, `duplicateWorkflowEditorNode(...)`, and node/edge mutation helpers.
- `copyWorkflowEditorSelection(...)`, `pasteWorkflowEditorClipboardPayload(...)`,
  `duplicateWorkflowEditorSelection(...)`, and `removeWorkflowEditorSelection(...)`
  for headless selected-subgraph clipboard operations.
- `layoutWorkflowEditorDocument(...)` for deterministic automatic workflow layout backed by
  `@moritzbrantner/graph-editor/layout`.
- `createWorkflowEditorComposedNode(...)`, `composeWorkflowEditorNodes(...)`,
  `restoreWorkflowEditorComposedNode(...)`, and `hasWorkflowEditorNodeComposition(...)`
  for reusable component-style nodes backed by embedded subgraphs.
- `updateWorkflowEditorNodeWorkflowReference(...)`,
  `getWorkflowEditorReferencedDocumentIds(...)`, and
  `getWorkflowEditorReferenceDiagnostics(...)` for reference-based nested workflow support.
- `validateWorkflowEditorConnection(...)`, `detectWorkflowEditorCycles(...)`, and `topologicallySortWorkflowEditorNodes(...)` for headless graph checks.
- `toUiWorkflowBuilderNodes(...)`, `fromUiWorkflowBuilderNodes(...)`,
  `toUiWorkflowBuilderEdges(...)`, `fromUiWorkflowBuilderEdges(...)`, and
  `toUiWorkflowBuilderViewport(...)` for React/workbench UI adapters.
- `validateWorkflowEditorDocument(...)`, `assertWorkflowEditorDocument(...)`,
  `repairWorkflowEditorDocument(...)`, `workflowEditorValidationPolicies` and
  `WorkflowEditorDocumentValidationError` for policy-based document validation diagnostics.
- `createWorkflowEditorLibrary(...)`, `createLocalStorageWorkflowEditorStorage(...)`,
  `buildWorkflowEditorDocumentFile(...)`, and `parseWorkflowEditorDocumentFile(...)`
  for headless persistence.
- `createWorkflowEditorHistory(...)`, `commitWorkflowEditorHistory(...)`,
  `undoWorkflowEditorHistory(...)`, and `redoWorkflowEditorHistory(...)` for
  headless transaction history. Pass `selectionBefore` / `selectionAfter` when committing and
  undo/redo set `history.selection` to the selection to restore with the document. A host that
  owns history passes the workbench's `onDocumentChange(document, change)` second argument on as
  the commit options: `{ transient: true }` marks a frame of a gesture such as a node drag, and
  the next commit without it records the whole gesture as one edit. Other continuous gestures use
  the same flag. A commit that changes only the viewport (pan, zoom, fit, find focus) updates
  `history.present` without adding an edit, and undo/redo keep the current viewport.
- `encodeWorkflowEditorSharePayload(...)` and `decodeWorkflowEditorSharePayload(...)`
  for dependency-free share tokens.

## Browser-first Editor

```tsx
import "@moritzbrantner/ui/styles.css";

import {
  WorkflowEditor,
  createWorkflowEditorEntry,
  createWorkflowEditorLibrary,
  defaultWorkflowEditorNodeTemplates,
  normalizeWorkflowEditorDocument,
} from "@moritzbrantner/workflow-editor";

const initialLibrary = createWorkflowEditorLibrary({
  documents: [
    createWorkflowEditorEntry({
      id: "demo",
      name: "Demo workflow",
      document: normalizeWorkflowEditorDocument({
        nodes: [],
        edges: [],
      }).document,
    }),
  ],
  activeDocumentId: "demo",
});

export function App() {
  return (
    <WorkflowEditor
      storageKey="my-product.workflow-editor"
      initialLibrary={initialLibrary}
      nodeTemplates={defaultWorkflowEditorNodeTemplates}
    />
  );
}
```

## Modular Chrome

The default editor shell is still available, but the React API also exposes controller hooks and
movable chrome components for custom layouts.

```tsx
import {
  WorkflowEditorOverviewPanel,
  WorkflowEditorSettingsPanel,
  WorkflowEditorDocumentMenu,
  WorkflowWorkbenchCanvas,
  WorkflowWorkbenchInspector,
  WorkflowWorkbenchPalette,
  useWorkflowEditorController,
} from "@moritzbrantner/workflow-editor";

export function CustomWorkflowEditor(props) {
  const controller = useWorkflowEditorController(props);

  return (
    <div className="grid h-screen grid-cols-[18rem_minmax(0,1fr)_22rem] grid-rows-[auto_1fr]">
      <header className="col-span-3">
        <WorkflowEditorDocumentMenu controller={controller} />
        <WorkflowEditorSettingsPanel controller={controller} />
      </header>
      <WorkflowWorkbenchPalette controller={controller.workbench} />
      <WorkflowWorkbenchCanvas controller={controller.workbench} />
      <aside className="grid min-h-0 gap-3 overflow-y-auto">
        <WorkflowWorkbenchInspector controller={controller.workbench} />
        <WorkflowEditorOverviewPanel controller={controller} />
      </aside>
    </div>
  );
}
```

Settings and catalogs are controlled by the host app. Scalar editor props remain supported; when
both a scalar prop and `settings.editor` provide the same value, the scalar prop wins.

```tsx
const [settings, setSettings] = useState({
  editor: {
    compactControls: false,
    enableNestedWorkflows: true,
    maxNestedWorkflowDepth: 64,
    maxVersions: 10,
    readOnly: false,
    showDocumentPath: true,
    showDocumentStats: true,
    showWorkbenchStats: true,
  },
  app: { environment: "staging" },
});
const [typeDefinitions, setTypeDefinitions] = useState([]);
const [nodeTemplates, setNodeTemplates] = useState(defaultWorkflowEditorNodeTemplates);

const controller = useWorkflowEditorController({
  settings,
  settingsFields: [
    {
      key: "environment",
      label: "Environment",
      kind: "select",
      options: [
        { value: "staging", label: "Staging" },
        { value: "production", label: "Production" },
      ],
    },
  ],
  onSettingsChange: setSettings,
  typeDefinitions,
  onTypeDefinitionsChange: setTypeDefinitions,
  nodeTemplates,
  onNodeTemplatesChange: setNodeTemplates,
});
```

For smaller changes, use slots on the existing components:

```tsx
<WorkflowEditor
  {...props}
  chrome={{
    documentControls: (controller) => (
      <header>
        <WorkflowEditorDocumentMenu controller={controller} />
      </header>
    ),
    palette: "hidden",
  }}
/>
```

## Notes

- The package also exposes `@moritzbrantner/workflow-editor/core` and `@moritzbrantner/workflow-editor/react` subpaths.
- UI adapter helpers moved out of the headless core subpath. Use
  `import { toUiWorkflowBuilderNodes } from "@moritzbrantner/workflow-editor/react"` or the
  package root instead of
  `import { toUiWorkflowBuilderNodes } from "@moritzbrantner/workflow-editor/core"`.
- Persistence, history, share, and editor shell helpers are also available through
  `@moritzbrantner/workflow-editor/persistence`,
  `@moritzbrantner/workflow-editor/history`,
  `@moritzbrantner/workflow-editor/share`, and
  `@moritzbrantner/workflow-editor/editor`.
- Generic graph helpers now live in `@moritzbrantner/graph-editor`. Workflow-editor keeps
  workflow-named wrappers only when they enforce workflow semantics such as DAG behavior,
  typed port assignability, constructor expansion, compositions, and nested workflow metadata.
- On desktop the Nodes pane opens beside the canvas. Drag its divider or focus it and use
  the arrow keys. Hide the pane for more canvas space, or use Float node palette to move
  it over the graph. Dock node palette returns it to its previous width. Narrow layouts use
  the overlay. Hosts can start floating with `chrome={{ palette: "overlay" }}`, replace the
  palette or customize individual rows with `renderNodeTemplate`. The built-in rows show
  the template label and optional description.
- Selection puts node-specific controls first. Expand Node details for the label, description,
  type, coordinates and status. Execution and Port delivery also start collapsed.
- Node templates can set `category` or `categoryPath` to group the node palette into flat
  categories or nested category trees.
- Hosts pass node templates as a plain array. `createWorkflowEditorNodeTemplateRegistry(templates,
  { typeDefinitions })` validates it (stable `code`/`path` diagnostics for duplicate template or
  port ids, missing type references, invalid category paths and invalid compositions) and offers
  lookups by id, category path and TypeScript-compatible port type in both directions. The palette
  and template catalog use it; invalid templates are listed disabled with their diagnostics.
- Document validation is configured through one per-rule `WorkflowEditorValidationPolicy`
  (`allowCycles`, `allowDanglingEdges`, `allowSelfEdges`, `unknownPortBehavior`) with the presets
  `workflowEditorValidationPolicies.strict` (the default), `draft`, `import` and `execution`.
  An allowed condition is reported as a `warning` diagnostic and its content is kept; a disallowed
  one is an `error`. Every diagnostic carries a stable `code`, `severity`, `path` and related ids.

  ```ts
  const { document, diagnostics } = normalizeWorkflowEditorDocument(importedDocument, {
    policy: workflowEditorValidationPolicies.import,
  });
  ```

  `normalizeWorkflowEditorDocument(...)` returns `{ document, diagnostics }` (the warnings) and
  throws `WorkflowEditorDocumentValidationError` when any error-severity diagnostic exists.
  `validateWorkflowEditorDocument(...)` returns all diagnostics without throwing.

- Normalization never repairs. `repairWorkflowEditorDocument(document)` explicitly removes
  dangling, self, unknown-port and cycle-closing edges and returns the removed problems as
  diagnostics.
- Storage adapters return a `WorkflowEditorLibraryLoadResult` (`loaded`, `empty`,
  `recoverable-error`, `unsupported-future-version`). Unreadable data keeps its raw payload; the
  editor opens its defaults, pauses autosave and offers "Download saved data", "Restore backup" and
  "Discard and start fresh". The local-storage adapter keeps the replaced library as one
  last-known-good backup and throws `WorkflowEditorStorageError` with codes such as
  `quota-exceeded` on failed writes.
- Workflow libraries, editing history and imported workflow JSON files use the `import` policy:
  dangling, self and unknown-port edges stay in the document as warnings, the editor lists them
  under "Document problems" and removes them only through its "Repair document" action. Cycles
  and malformed documents are still rejected. The compiler validates with the `execution` policy.
- Workflow ports use serializable `type` objects checked by TypeScript instead of port-level
  `kind` strings. `validateWorkflowEditorConnection(...)` accepts an optional
  `typeDefinitions` registry and allows an output to connect to an input when the
  output type is assignable to the input type.
- Nested workflows are reusable document references stored on nodes as
  `workflowRef: { documentId }`. References may point to any document, including
  the current document. The editor shell supports drill-in breadcrumbs with a
  finite `maxNestedWorkflowDepth` guard; graph DAG validation remains scoped to
  edges inside each individual document.
- Composed workflow nodes embed a normalized subgraph on the node as `composition`.
  `composeWorkflowEditorNodes(...)` wraps selected nodes, exposes boundary ports
  for unconnected or externally connected inputs/outputs, and reroutes external
  edges through the wrapper. `restoreWorkflowEditorComposedNode(...)` expands the
  wrapper back into ordinary nodes and edges.
- Workflow triggers (`document.triggers`: `manual`, `cron`, `webhook`, and `event` for file
  arrivals, repository events and other host-delivered sources) are edited in the inspector's
  **Triggers** panel when nothing is selected. A trigger can bind a named input profile. The editor
  never schedules or listens. A connected host passes `triggerActivation={{ activate, inspect }}`.
  `activate` receives `{ document, deployment }`, where the deployment comes from
  `createWorkflowEditorTriggerDeployment` and holds each trigger with a snapshot of its resolved
  input values. `inspect` returns a `WorkflowEditorTriggerStatus` for each trigger. `WorkflowEditor`
  adds the active library entry's id to both requests as `documentId`.
  `toWorkflowEditorEngineTriggerInputs` maps manual, cron, webhook and event triggers to Workflow
  Engine registrations. Without a host, the panel reports that activation is unavailable.
- `createWorkflowEngineHttpTriggerHost({ baseUrl, token, compile?, workflowId?, fetch? })` connects
  the Triggers panel to Workflow Engine's connected host (`createWorkflowEngineHost`, started with
  `bun run host` in a workflow-engine checkout). `activate` compiles the document and sends
  `PUT /v1/workflows/:workflowId/activation` with `{ workflow, deployment }`; `inspect` reads
  `GET /v1/workflows/:workflowId/triggers`. The workflow id defaults to the library entry id. The
  host owns scheduling, webhooks, event delivery (`POST /v1/events`) and dispatch. The example
  workbench connects when opened with `?engineHost=http://127.0.0.1:8790&engineToken=<token>`.
  It moves the token into session storage and removes it from the address bar.
- `createWorkflowEngineHttpResultsHost({ baseUrl, token, fetch? })` reads run results and retained
  artifacts from the same host (#102). `snapshot(runId)` turns `GET /v1/runs/:runId/results`
  into a `WorkflowExecutionSnapshot` with node states, named outputs (files as artifact
  references), real/simulated evidence and the bounded value each node output port produced
  (`portValues`). Selecting a connection shows its value, lineage and staleness (#258; see
  [docs/execution-overlay.md](docs/execution-overlay.md)). `listArtifacts()` reads `GET /v1/artifacts`, and
  `artifactAccess(available)` is the workbench's `artifactAccess`: downloads read the exact bytes
  from `GET /v1/artifacts/:artifactId` and are checked against the recorded size and SHA-256.
  Connected, the example workbench shows the latest triggered run of the active document whenever
  the Triggers panel activates or refreshes status, and enables downloads and artifact inputs.
- `createWorkflowEngineHttpRunHost({ baseUrl, token, fetch? })` starts runs and answers human
  tasks on the same host (#105). `startRun({ documentId, input })` sends
  `POST /v1/workflows/:workflowId/runs` (the version last activated; triggers are untouched),
  `follow(runId, { onUpdate })` polls live status, pending tasks and results until the run
  finishes, and `respond(task, response)` answers a task so the host resumes the same run.
  Connected, the example workbench wires it to **Run with these inputs** (`onRunWorkflow`) and to
  `humanTasks`; see [docs/execution-overlay.md](docs/execution-overlay.md).
  `startTestRun({ documentId, workflow, input, mode, maxWorkers })` starts an isolated
  (`simulated`, registered mock external operations) or real test of the compiled open document
  (#107). It registers the document as a version (`POST /v1/workflows/:workflowId/versions`) and
  pins the run to it, so an edited design is tested without activating it; triggers, their pinned
  versions and the activation are never touched (#271).
  The toolbar's **Test** command and `onTestWorkflow` drive it.
- `WorkflowWorkbench` supports multi-select, copy/paste, duplicate, delete, and
  arrange actions. Use `selectedNodeIds`, `selectedEdgeIds`, and
  `onSelectionStateChange(...)` for controlled multi-selection; the older
  `selectedNodeId`, `selectedEdgeId`, and `onSelectionChange(...)` props remain
  available for single-selection integrations.

## Development

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the full local verification workflow, release
expectations, and generated-file policy.

Tests and benchmarks default to one worker to keep memory use predictable. Override the cap with
`WORKFLOW_EDITOR_WORKERS`, or use the narrower `WORKFLOW_EDITOR_TEST_WORKERS` and
`WORKFLOW_EDITOR_PLAYWRIGHT_WORKERS` variables when needed.

```sh
WORKFLOW_EDITOR_WORKERS=2 bun run test
WORKFLOW_EDITOR_WORKERS=2 bun run bench
WORKFLOW_EDITOR_PLAYWRIGHT_WORKERS=2 bun run test:playwright
```

Storybook is available for the React workbench and editor shell:

```sh
bun run storybook
bun run storybook:build
```

Unit, integration, e2e, and Storybook files are colocated in `src` next to the source surface they
cover. Root config files remain at the repository root because they configure the package-wide
tooling.

Local development may use sibling source aliases for related packages in Vite and Vitest configs,
but package dependencies must use installable semver ranges so packed and git installs work in
clean consumer projects.

`src/engine-host.acceptance.test.tsx` runs the connected trigger journey (#91) against the real
Workflow Engine host, started in-process from workflow-engine source with a deferred dispatcher
and a fixed clock. Vitest aliases `workflow-engine-source` to `$WORKFLOW_ENGINE_SOURCE/src/index.ts`,
or to the sibling checkout `../workflow-engine`. Without either, the test is skipped, as in CI:

```sh
WORKFLOW_ENGINE_SOURCE=/path/to/workflow-engine bun run test src/engine-host.acceptance.test.tsx
```

`src/engine-results.acceptance.test.tsx` runs the connected results journey (#102) through the
real host and Workflow Runner, both from source, with deterministic node executors. It also
needs a workflow-runner checkout: `$WORKFLOW_RUNNER_SOURCE`, or the sibling `../workflow-runner`.

Coverage gates are intentionally modest starting thresholds: 70% lines/functions/statements and
62% branches. Raise them as focused tests land for lower-coverage UI chrome and keyboard flows.

## Clipboard and Layout

```ts
import {
  copyWorkflowEditorSelection,
  layoutWorkflowEditorDocument,
  pasteWorkflowEditorClipboardPayload,
} from "@moritzbrantner/workflow-editor";

const selection = {
  nodeIds: ["source", "transform"],
  edgeIds: [],
  primary: { type: "node", id: "transform" },
};

const clipboard = copyWorkflowEditorSelection(document, selection);
const pasted = pasteWorkflowEditorClipboardPayload(document, clipboard);
const arranged = layoutWorkflowEditorDocument(pasted.document, {
  direction: "right",
});
```

Layout is also available from the focused subpath:

```ts
import { layoutWorkflowEditorDocument } from "@moritzbrantner/workflow-editor/layout";
```

## Enhancement Roadmap

See [docs/roadmap.md](./docs/roadmap.md) for implementation-ready roadmap items and acceptance
criteria.
