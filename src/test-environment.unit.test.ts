import { describe, expect, it } from "vitest";

import { readTestServers, readWorkbenchUrl, readWorkerCount } from "../test-environment";

describe("test environment", () => {
  it("uses the first worker variable that is set, and one worker without any", () => {
    const names = ["NARROW", "WIDE"];

    expect(readWorkerCount({}, ...names)).toBe(1);
    expect(readWorkerCount({ NARROW: "", WIDE: "3" }, ...names)).toBe(3);
    expect(readWorkerCount({ NARROW: "2", WIDE: "3" }, ...names)).toBe(2);
  });

  it("names the variable that holds an unusable value", () => {
    expect(() => readWorkerCount({ WORKERS: "0" }, "WORKERS")).toThrow(/WORKERS .*"0"/u);
    expect(() => readWorkerCount({ WORKERS: "2x" }, "WORKERS")).toThrow(/WORKERS .*"2x"/u);
    expect(() => readTestServers({ WORKFLOW_EDITOR_PLAYWRIGHT_APP_PORT: "70000" })).toThrow(
      /WORKFLOW_EDITOR_PLAYWRIGHT_APP_PORT .*"70000"/u,
    );
  });

  it("serves the two test apps on different ports", () => {
    const { app, workbench } = readTestServers({});
    expect(app.port).not.toBe(workbench.port);

    expect(() =>
      readTestServers({ WORKFLOW_EDITOR_PLAYWRIGHT_APP_PORT: String(workbench.port) }),
    ).toThrow(/different ports/u);
  });

  it("opens the local workbench unless a deployed one is named", () => {
    expect(readWorkbenchUrl({ WORKFLOW_EDITOR_PLAYWRIGHT_WORKBENCH_PORT: "5001" })).toBe(
      "http://127.0.0.1:5001/",
    );
    expect(readWorkbenchUrl({ WORKFLOW_EDITOR_WORKBENCH_URL: "https://pages.test/app/" })).toBe(
      "https://pages.test/app/",
    );
  });
});
