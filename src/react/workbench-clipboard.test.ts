import { afterEach, describe, expect, test } from "vitest";

import { copyWorkflowEditorSelection } from "../core";
import type { WorkflowEditorDocument } from "../core-types";
import {
  copyWorkflowWorkbenchSelection,
  pasteWorkflowWorkbenchClipboard,
} from "./workbench-clipboard";

const document: WorkflowEditorDocument = {
  nodes: [
    { id: "a", label: "Input", x: 0, y: 0 },
    { id: "b", label: "Output", x: 200, y: 0 },
  ],
  edges: [],
};

function stubSystemClipboard(readText: () => Promise<string>) {
  let written: string | null = null;
  Object.defineProperty(globalThis.navigator, "clipboard", {
    configurable: true,
    value: {
      readText,
      writeText: async (text: string) => {
        written = text;
      },
    },
  });
  return () => written;
}

afterEach(() => {
  Reflect.deleteProperty(globalThis.navigator, "clipboard");
});

describe("workflow workbench clipboard (#262)", () => {
  test("pastes from the system clipboard first", async () => {
    const fromOtherTab = JSON.stringify(
      copyWorkflowEditorSelection(document, { nodeIds: ["b"], edgeIds: [] }),
    );
    const written = stubSystemClipboard(async () => fromOtherTab);

    copyWorkflowWorkbenchSelection(document, { nodeIds: ["a"], edgeIds: [] });
    await Promise.resolve();
    expect(JSON.parse(written() ?? "null")).toMatchObject({ nodes: [{ id: "a" }] });

    const result = await pasteWorkflowWorkbenchClipboard(
      () => document,
      () => {},
    );
    expect(result?.document.nodes.at(-1)?.label).toBe("Output");
  });

  test("falls back to the in-page copy when the system clipboard is unreadable", async () => {
    stubSystemClipboard(() => Promise.reject(new Error("Read permission denied")));

    copyWorkflowWorkbenchSelection(document, { nodeIds: ["a"], edgeIds: [] });
    const result = await pasteWorkflowWorkbenchClipboard(
      () => document,
      () => {},
    );
    expect(result?.document.nodes.at(-1)?.label).toBe("Input");
  });

  test.each(["", "plain text", '{"some":"json"}'])(
    "falls back to the in-page copy when the system clipboard holds %j",
    async (text) => {
      stubSystemClipboard(async () => text);

      copyWorkflowWorkbenchSelection(document, { nodeIds: ["b"], edgeIds: [] });
      const result = await pasteWorkflowWorkbenchClipboard(
        () => document,
        () => {},
      );
      expect(result?.document.nodes.at(-1)?.label).toBe("Output");
    },
  );

  test("works without a system clipboard", async () => {
    copyWorkflowWorkbenchSelection(document, { nodeIds: ["a", "b"], edgeIds: [] });
    const result = await pasteWorkflowWorkbenchClipboard(
      () => document,
      () => {},
    );
    expect(result?.nodeIds).toHaveLength(2);
  });
});
