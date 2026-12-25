# Agent Instructions

## Editor UX authority

- Interactive workbenches apply the current shared `ui` conventions from `moritzbrantner/coding-agent-conventions`, especially `UI-008`, `UI-012`, and `UI-013`.
- Reuse `graph-editor` for generic graph gestures and selection state. Workflow-editor owns workflow-specific node/port semantics and commands, not a second marquee, pan, drag, or connection interaction.
- Keep the workflow canvas as the primary workspace. Prefer direct node/edge manipulation and contextual editing; inspectors and forms provide precision or secondary configuration rather than duplicating canvas operations.
- When an interaction defect originates in graph-editor, repair the owning graph primitive instead of layering workflow-local overlays, CSS patches, or parallel gesture state over it.

## Architecture

- `src/core.ts` is the public entry point `@moritzbrantner/workflow-editor/core` and only re-exports. Rules live in the `src/core-*.ts` module that owns them. Core modules import each other directly and never `./core`; persistence, history, compiler and React code import `./core`.
- Dependencies in the core run one way: the constructor nodes (`core-array-constructor`, `core-object-constructor`, `core-object-decomposition`) know only their own node kind, `core-node-behaviors` applies them to a document, `core-normalization` builds on that, and mutations, connections and compositions build on normalization. A function that edits a document belongs in the last group, even when it concerns one node kind.
- Every document mutation ends in `normalizeWorkflowEditorDocument`. Normalization never repairs; only `repairWorkflowEditorDocument` drops edges.
- `src/editor.tsx` is the entry point `@moritzbrantner/workflow-editor/editor` and only re-exports `src/editor/`. `library-session.ts` is the one place that owns the open library: storage, document path, history, selection and document commands. `WorkflowEditor` and `useWorkflowEditorController` both run on it, so put new document behaviour there and leave `workflow-editor.tsx` and the toolbars to render the controller. Shared types are in `editor-types.ts`.
- The public API is recorded in `etc/workflow-editor.api.md`. `bun run api:check` fails on any change to it; run `bun run api:extract` only for an intended one. Consumers install from git, so exports and `dist` paths are a contract.

## Domain context

See `docs/agents/domain.md`.

## ComfyUI integration boundary

ComfyUI is the external reference and owner of its own media-generation graphs. Treat an entire ComfyUI workflow as one versioned, externally executed `asset-tooling` operation when composing a general typed workflow; do not duplicate ComfyUI node authoring, inference, queue or graph runtime. Learn from ComfyUI's visual editing patterns only when improving general Workflow Editor behavior. See `docs/adr/0003-comfyui-as-external-media-runtime.md`.

## Tests

- Unit tests run with Vitest, browser specs (`src/*.e2e.spec.ts`) with Playwright. `test-environment.ts` is the only reader of worker counts, test server ports and the workbench URL; specs take the URL from `readWorkbenchUrl(process.env)` and never write a port.
- Pull request CI runs the full unit, coverage, browser and package checks, with several test workers. Locally run only the focused tests of what you changed, then push.
- Playwright starts and stops its own servers. Do not turn on `reuseExistingServer`.

## Design for reuse from the start

Build reusable solutions by default, even when the request names only one example. Before implementing, identify the underlying problem and a materially different next use case. Design the first implementation so both use the same entry point, core logic and validation. Reuse existing tools and contracts. Keep case-specific choices in data, configuration or small, replaceable strategies. Adding a related case should not require copying the workflow or rebuilding its foundations.

Exercise the shared path on both cases where feasible, document how to extend it and state any unverified limits. Avoid speculative frameworks. Only deliver a one-off, proof of concept or minimal prototype when the owner explicitly requests that scope.
