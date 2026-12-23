# Agent Instructions

## Editor UX authority

- Interactive workbenches apply the current shared `ui` conventions from `moritzbrantner/coding-agent-conventions`, especially `UI-008`, `UI-012`, and `UI-013`.
- Reuse `graph-editor` for generic graph gestures and selection state. Workflow-editor owns workflow-specific node/port semantics and commands, not a second marquee, pan, drag, or connection interaction.
- Keep the workflow canvas as the primary workspace. Prefer direct node/edge manipulation and contextual editing; inspectors and forms provide precision or secondary configuration rather than duplicating canvas operations.
- When an interaction defect originates in graph-editor, repair the owning graph primitive instead of layering workflow-local overlays, CSS patches, or parallel gesture state over it.

## Domain context

See `docs/agents/domain.md`.

## ComfyUI integration boundary

ComfyUI is the external reference and owner of its own media-generation graphs. Treat an entire ComfyUI workflow as one versioned, externally executed `asset-tooling` operation when composing a general typed workflow; do not duplicate ComfyUI node authoring, inference, queue or graph runtime. Learn from ComfyUI's visual editing patterns only when improving general Workflow Editor behavior. See `docs/adr/0003-comfyui-as-external-media-runtime.md`.

## Tests

- Unit tests run with Vitest, browser specs (`src/*.e2e.spec.ts`) with Playwright. `test-environment.ts` is the only reader of worker counts, test server ports and the workbench URL; specs take the URL from `readWorkbenchUrl(process.env)` and never write a port.
- Playwright starts and stops its own servers. Do not turn on `reuseExistingServer`.

## Design for reuse from the start

Build reusable solutions by default, even when the request names only one example. Before implementing, identify the underlying problem and a materially different next use case. Design the first implementation so both use the same entry point, core logic and validation. Reuse existing tools and contracts. Keep case-specific choices in data, configuration or small, replaceable strategies. Adding a related case should not require copying the workflow or rebuilding its foundations.

Exercise the shared path on both cases where feasible, document how to extend it and state any unverified limits. Avoid speculative frameworks. Only deliver a one-off, proof of concept or minimal prototype when the owner explicitly requests that scope.
