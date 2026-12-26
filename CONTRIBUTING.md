# Contributing

## Setup

Use the latest stable Bun.

```sh
bun install --frozen-lockfile
```

Local development may resolve sibling package source through Vite/Vitest aliases (see
`docs/source-development.md`). Owner packages without a registry release are pinned to **built
dist commits** (#291): `@moenarch/editor-core`, `@moritzbrantner/graph-editor` and
`@moritzbrantner/ui` pin a commit on their `dist/<package>` branch
(`github:moritzbrantner/<repo>#<sha>`), as `input-bindings` and `settings` already do. A dist commit
contains `dist/` and runs no install script, so these packages are not in `trustedDependencies`
and need no `overrides`; graph-editor's own ui and editor-core pins are dist commits as well, so
every copy bun installs is built. Other dependencies use installable semver ranges.

### Bumping dist pins

Renovate opens no digest updates for dist-pinned packages: a digest update would follow the
unbuilt default branch. Bump them by hand:

1. Read the dist branch tips:

   ```sh
   gh api repos/moritzbrantner/graph-editor/branches/dist/graph-editor --jq .commit.sha
   gh api repos/moritzbrantner/ui/branches/dist/ui --jq .commit.sha
   gh api repos/moritzbrantner/editor-core/branches/dist/editor-core --jq .commit.sha
   ```

2. Pin `@moritzbrantner/ui` and `@moenarch/editor-core` to the commits that graph-editor's dist
   manifest pins
   (`gh api "repos/moritzbrantner/graph-editor/contents/package.json?ref=<sha>" --jq .content | base64 -d`).
   If they differ, bun installs a second, nested copy for graph-editor.
3. Run `bun install`, check that `bun.lock` has one entry per package (no nested
   `@moritzbrantner/graph-editor/...` keys), then `bun install --frozen-lockfile` and the checks.

## Common Commands

```sh
bun run dev
bun run format:check
bun run lint
bun run check-types
bun run check-types:tests
bun run test
bun run coverage:check
bun run test:playwright
bun run storybook:build
bun run example:build
bun run build
bun run api:check
bun run types:public
bun run smoke:package
bun run smoke:packed-consumer
bun run pack:check
bun run verify:git-install
```

Run the full local gate with:

```sh
bun run verify
```

Tests and benchmarks default to one worker to keep memory use predictable. Override with:

```sh
WORKFLOW_EDITOR_WORKERS=2 bun run test
WORKFLOW_EDITOR_TEST_WORKERS=2 bun run test
WORKFLOW_EDITOR_PLAYWRIGHT_WORKERS=2 bun run test:playwright
```

### Browser tests

`bun run test:playwright` starts its own two servers and stops them afterwards. It never uses a
server that is already running, because that may belong to another checkout or repository. If a port
is taken, the run fails and names it; pick another with these variables:

| Variable                                    | Default             | Sets                                                                 |
| ------------------------------------------- | ------------------- | -------------------------------------------------------------------- |
| `WORKFLOW_EDITOR_PLAYWRIGHT_APP_PORT`       | `4184`              | port of the component test app, `src/react.e2e-app`                  |
| `WORKFLOW_EDITOR_PLAYWRIGHT_WORKBENCH_PORT` | `4185`              | port of the example workbench, `examples/workbench`                  |
| `WORKFLOW_EDITOR_WORKBENCH_URL`             | the local workbench | workbench the `*.e2e.spec.ts` files open, such as the deployed Pages |

`test-environment.ts` reads these and the worker variables, and rejects unusable values.

### Number of tests

CI fails when fewer unit or browser tests ran and passed than on `main`, or when more were skipped,
so that a filter, a moved file or a `skip` cannot drop tests unnoticed. New tests count by
themselves. A change that removes tests on purpose adds a file `.ratchet/<any-name>.json`, which
allows that one step and stays as its record:

```json
{ "metric": "tests.browser", "by": 12, "reason": "The legacy canvas and its tests are gone." }
```

For tests that are switched off, the metric is `skipped.browser` or `skipped.unit`, and `by` is how
many more are skipped.

## Changelog and Releases

The package is not published to npm; consumers pin a commit from `main` as a git dependency, and
the `prepare` script builds `dist` during that install. Its own owner dependencies are dist
commits, so that install runs no build for them. Record user-visible package changes in
`CHANGELOG.md` under `Unreleased`.

## Generated Files

Do not commit generated build or test output:

- `dist/`
- `coverage/`
- `playwright-report/`
- `test-results/`
- `storybook-static/`
- `*.tgz`

The API report in `etc/workflow-editor.api.md` is intentionally committed and must be updated when
public declarations change.

Restricted local containers may provide a compatible Chromium executable with
`WORKFLOW_EDITOR_CHROMIUM_EXECUTABLE_PATH`. If the container cannot create Chromium's
process sockets, set `WORKFLOW_EDITOR_CHROMIUM_SINGLE_PROCESS=1`. CI continues to use
the Playwright-managed browser and normal multi-process launch.
