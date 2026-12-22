import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import { copyWorkflowEditorSelection, type WorkflowEditorDocument } from "../core";
import { useWorkflowWorkbenchController } from "./workbench-controller";
import { WorkflowWorkbench } from "./workflow-workbench";

const initialDocument: WorkflowEditorDocument = {
  nodes: ["a", "b", "c"].map((id, index) => ({ id, label: id, x: index * 300, y: 0 })),
  edges: [],
};

/** A clipboard whose reads stay open, as behind the browser's permission prompt. */
function stubPendingClipboard() {
  const text = JSON.stringify(
    copyWorkflowEditorSelection(initialDocument, { nodeIds: ["a"], edgeIds: [] }),
  );
  const reads: Array<(text: string) => void> = [];
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      readText: () => new Promise<string>((resolve) => reads.push(resolve)),
      writeText: async () => {},
    },
  });
  return {
    reads,
    allow: () => act(async () => reads.splice(0).forEach((resolve) => resolve(text))),
  };
}

function useHost() {
  const [document, setDocument] = useState(initialDocument);
  const [selectedNodeIds, setSelectedNodeIds] = useState<readonly string[]>(["b"]);
  return {
    document,
    selectedNodeIds,
    // Hosts such as WorkflowEditor close over their current state in this callback.
    onDocumentChange: (next: WorkflowEditorDocument) => setDocument(next),
    onSelectionStateChange: (next: { nodeIds: readonly string[] }) =>
      setSelectedNodeIds(next.nodeIds),
  };
}

function RenderedWorkbench() {
  const host = useHost();
  return (
    <>
      <WorkflowWorkbench {...host} />
      <output data-testid="nodes">{host.document.nodes.map((node) => node.id).join()}</output>
      <output data-testid="selected">{host.selectedNodeIds.join()}</output>
    </>
  );
}

function HeadlessWorkbench() {
  const host = useHost();
  const { actions } = useWorkflowWorkbenchController(host);
  return (
    <>
      <button onClick={() => void actions.pasteSelection()}>paste</button>
      <button onClick={() => actions.deleteSelection()}>delete</button>
      <output data-testid="nodes">{host.document.nodes.map((node) => node.id).join()}</output>
      <output data-testid="selected">{host.selectedNodeIds.join()}</output>
    </>
  );
}

const shortcuts = {
  paste: () => fireEvent.keyDown(window, { key: "v", metaKey: true }),
  remove: () => fireEvent.keyDown(window, { key: "Delete" }),
};
const buttons = {
  paste: () => fireEvent.click(screen.getByText("paste")),
  remove: () => fireEvent.click(screen.getByText("delete")),
};
const text = (id: string) => screen.getByTestId(id).textContent;

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class ResizeObserver {
      disconnect() {}
      observe() {}
      unobserve() {}
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, "clipboard");
});

describe.each([
  ["WorkflowWorkbench", RenderedWorkbench, shortcuts],
  ["useWorkflowWorkbenchController", HeadlessWorkbench, buttons],
] as const)("%s paste", (_name, Workbench, controls) => {
  test("keeps an edit made while the clipboard read was pending", async () => {
    const clipboard = stubPendingClipboard();
    render(<Workbench />);

    controls.paste();
    expect(clipboard.reads).toHaveLength(1);
    controls.remove();
    expect(text("nodes")).toBe("a,c");

    await clipboard.allow();
    expect(text("nodes")).toBe("a,c,a-copy");
    expect(text("selected")).toBe("a-copy");
  });

  test("two pastes waiting for the same prompt both arrive", async () => {
    const clipboard = stubPendingClipboard();
    render(<Workbench />);

    controls.paste();
    controls.paste();
    await clipboard.allow();
    expect(text("nodes")).toBe("a,b,c,a-copy,a-copy-2");
  });
});
