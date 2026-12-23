import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig, devices } from "@playwright/test";

import { readTestServers, readWorkerCount } from "./test-environment";

delete process.env.FORCE_COLOR;
delete process.env.NO_COLOR;

const rootDir = fileURLToPath(new URL("./", import.meta.url));
const workerCount = readWorkerCount(
  process.env,
  "WORKFLOW_EDITOR_PLAYWRIGHT_WORKERS",
  "WORKFLOW_EDITOR_TEST_WORKERS",
  "WORKFLOW_EDITOR_WORKERS",
);
const servers = readTestServers(process.env);
const isCi = Boolean(process.env.CI);

export default defineConfig({
  testDir: "src",
  testMatch: "**/*.e2e.spec.ts",
  fullyParallel: true,
  retries: isCi ? 2 : 0,
  workers: workerCount,
  reporter: [["list"]],
  use: {
    baseURL: servers.app.url,
    trace: "on-first-retry",
    launchOptions: {
      ...(process.env.WORKFLOW_EDITOR_CHROMIUM_EXECUTABLE_PATH
        ? { executablePath: process.env.WORKFLOW_EDITOR_CHROMIUM_EXECUTABLE_PATH }
        : {}),
      ...(process.env.WORKFLOW_EDITOR_CHROMIUM_SINGLE_PROCESS === "1"
        ? { args: ["--single-process", "--no-zygote", "--disable-gpu"] }
        : {}),
    },
  },
  webServer: [
    startServer(servers.app, "src/react.e2e-app"),
    startServer(servers.workbench, "--config examples/workbench/vite.config.ts"),
  ],
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "mobile-chrome",
      use: { ...devices["Pixel 5"] },
    },
  ],
  resolveSnapshotPath: (testInfo, snapshotPath) =>
    path.join(testInfo.snapshotDir, path.basename(snapshotPath)),
});

/**
 * Every run starts its own server and stops it. A port that is already taken fails the run:
 * whatever answers there may be another checkout or another repository.
 */
function startServer(
  { host, port, url }: { host: string; port: number; url: string },
  app: string,
) {
  return {
    command: `bunx vite --host ${host} --port ${port} --strictPort ${app}`,
    cwd: rootDir,
    url,
    reuseExistingServer: false,
    timeout: 120_000,
  };
}
