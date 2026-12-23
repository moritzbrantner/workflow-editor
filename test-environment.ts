/**
 * What the machine may set for the test runs, read in one place by `vitest.config.ts`,
 * `playwright.config.ts` and the browser specs. Documented in CONTRIBUTING.md.
 */
type Environment = Readonly<Record<string, string | undefined>>;

const host = "127.0.0.1";
// Not Vite's 4173 or the next few ports: sibling editors serve their own test apps there.
const defaultAppPort = 4184;
const defaultWorkbenchPort = 4185;

/** The first variable of `names` that is set wins; without one the tests use one worker. */
export function readWorkerCount(env: Environment, ...names: readonly string[]) {
  const name = names.find((candidate) => env[candidate]);
  return name ? readInteger(env, name, 1, Number.MAX_SAFE_INTEGER) : 1;
}

/** The two apps the browser tests start: the component test app and the example workbench. */
export function readTestServers(env: Environment) {
  const appPort = readPort(env, "WORKFLOW_EDITOR_PLAYWRIGHT_APP_PORT", defaultAppPort);
  const workbenchPort = readPort(
    env,
    "WORKFLOW_EDITOR_PLAYWRIGHT_WORKBENCH_PORT",
    defaultWorkbenchPort,
  );
  if (appPort === workbenchPort) {
    throw new Error(
      `The test app and the workbench both use port ${appPort}. Set WORKFLOW_EDITOR_PLAYWRIGHT_APP_PORT and WORKFLOW_EDITOR_PLAYWRIGHT_WORKBENCH_PORT to different ports.`,
    );
  }
  return {
    app: { host, port: appPort, url: `http://${host}:${appPort}/` },
    workbench: { host, port: workbenchPort, url: `http://${host}:${workbenchPort}/` },
  };
}

/** The workbench the browser specs open: the local one, or a deployed one to check instead. */
export function readWorkbenchUrl(env: Environment) {
  return env.WORKFLOW_EDITOR_WORKBENCH_URL || readTestServers(env).workbench.url;
}

function readPort(env: Environment, name: string, fallback: number) {
  return env[name] ? readInteger(env, name, 1, 65_535) : fallback;
}

function readInteger(env: Environment, name: string, minimum: number, maximum: number) {
  const value = env[name] ?? "";
  const parsed = /^\d+$/u.test(value) ? Number(value) : Number.NaN;
  if (!(parsed >= minimum && parsed <= maximum)) {
    const range =
      maximum === Number.MAX_SAFE_INTEGER ? `${minimum} or more` : `${minimum}–${maximum}`;
    throw new Error(`${name} must be a whole number, ${range}; it is "${value}".`);
  }
  return parsed;
}
