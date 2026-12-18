import { webcrypto } from "node:crypto";

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import {
  WorkflowWorkbench,
  type WorkflowEditorDocument,
  type WorkflowExecutionSnapshot,
} from "@moritzbrantner/workflow-editor";
import {
  createEdgeValuesFixtureArtifactAccess,
  createEdgeValuesFixtureSnapshot,
  edgeValuesFixtureDocument,
  edgeValuesFixtureMeshBytes,
} from "./edge-run-values.fixtures";

// Selecting a Connection after a connected run shows the value that flowed through it (#258),
// against the deterministic test host fixture: run results in Workflow Engine's shape, turned into
// snapshots by the connected host's seam. The editor executes nothing and changes no document.

let downloads: Blob[] = [];

function blobBytes(blob: Blob) {
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

beforeAll(() => {
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal(
    "ResizeObserver",
    class ResizeObserver {
      disconnect() {}
      observe() {}
      unobserve() {}
    },
  );
  URL.createObjectURL = vi.fn((blob: Blob) => {
    downloads.push(blob);
    return `blob:fixture/${downloads.length}`;
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  downloads = [];
});

const access = createEdgeValuesFixtureArtifactAccess();
const onDocumentChange = vi.fn();

function workbench(
  edgeId: string,
  execution: WorkflowExecutionSnapshot | null,
  document: WorkflowEditorDocument = edgeValuesFixtureDocument,
) {
  return (
    <WorkflowWorkbench
      document={document}
      execution={execution}
      artifactAccess={access}
      selectedEdgeId={edgeId}
      onDocumentChange={onDocumentChange}
    />
  );
}

const valueSection = () => screen.getAllByRole("region", { name: "Connection value" })[0]!;
const showInspector = () => {
  const show = screen.queryAllByRole("button", { name: "Show Inspector" });
  if (show.length) fireEvent.click(show[0]!);
};

describe("connection values from a connected run (#258)", () => {
  test("is truthful without a run", () => {
    render(workbench("e-count", null));
    showInspector();
    const section = valueSection();
    expect(section.dataset.availability).toBe("no-run");
    expect(section.textContent).toContain(
      "No run value. A connected workflow host shows the value that flowed through this connection after a run; this editor does not execute workflows.",
    );
  });

  test("shows typed values, fan-in, bounded previews, withheld values and file lineage", async () => {
    const succeeded = createEdgeValuesFixtureSnapshot("succeeded");
    const { rerender } = render(workbench("e-count", succeeded));
    showInspector();
    let section = valueSection();
    expect(section.dataset).toMatchObject({
      runId: "run-succeeded",
      availability: "value",
      valueKind: "value",
      typeCheck: "match",
      evidence: "real",
      stale: "false",
    });
    for (const text of [
      "Value in past run run-succeeded",
      "Connection values reported by the connected host.",
      "Load sales · Count: number",
      "Summary · Totals: number[]",
      "One of 2 connections into this input",
      "Succeeded",
    ]) {
      expect(section.textContent).toContain(text);
    }
    expect(section.querySelector("pre")?.textContent).toBe("2");

    rerender(workbench("e-heights", succeeded));
    section = valueSection();
    expect(section.dataset.availability).toBe("truncated");
    expect(section.textContent).toContain("characters of JSON; only its start is shown.");
    expect(section.querySelector("pre")!.textContent!.length).toBeLessThan(4_100);

    rerender(workbench("e-token", succeeded));
    section = valueSection();
    expect(section.dataset.availability).toBe("redacted");
    expect(section.textContent).toContain("The host withheld this value.");
    expect(section.textContent).not.toContain("wh-secret");

    rerender(workbench("e-mesh-out", succeeded));
    section = valueSection();
    expect(section.dataset.valueKind).toBe("artifact");
    for (const text of ["mesh.glb", "model/gltf-binary", "24 B", "Terrain · mesh · attempt 2"]) {
      expect(section.textContent).toContain(text);
    }
    const lineage = within(section).getByRole("group", { name: "Lineage" });
    expect(lineage.textContent).toContain(
      "Produced by Terrain · Mesh · attempt 2 in run run-succeeded",
    );
    expect(
      within(lineage)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["→ Inspect mesh · Mesh(Succeeded)", "→ Results · Mesh(Succeeded)this connection"]);
    fireEvent.click(within(section).getByRole("button", { name: "Download mesh.glb" }));
    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(await blobBytes(downloads[0]!)).toEqual(edgeValuesFixtureMeshBytes);
    expect(onDocumentChange).not.toHaveBeenCalled();
  });

  test("labels simulated runs, failures and live runs without values", () => {
    const { rerender } = render(
      workbench("e-mesh-out", createEdgeValuesFixtureSnapshot("simulated")),
    );
    showInspector();
    expect(valueSection().dataset.evidence).toBe("simulated");
    expect(valueSection().textContent).toContain(
      "Simulated connection values from an isolated test with mocked operations.",
    );
    expect(valueSection().textContent).toContain(
      "Simulated artifact from a mock operation, not a file produced by real execution.",
    );

    const failed = createEdgeValuesFixtureSnapshot("failed");
    rerender(workbench("e-receipt", failed));
    expect(within(valueSection()).getByRole("alert").textContent).toBe(
      "Publish failed: The warehouse refused the batch.",
    );
    rerender(workbench("e-mesh-out", failed));
    expect(valueSection().textContent).toContain(
      "The host retained no artifact for these bytes, so they cannot be downloaded.",
    );
    expect(within(valueSection()).queryByRole("button", { name: /^Download/u })).toBeNull();

    rerender(workbench("e-seed", createEdgeValuesFixtureSnapshot("running")));
    expect(valueSection().dataset.availability).toBe("unavailable");
    expect(valueSection().textContent).toContain(
      "Connection values appear when the host reports this run's results.",
    );
  });

  test("marks values stale once the design changes after the run", () => {
    const succeeded = createEdgeValuesFixtureSnapshot("succeeded");
    const { rerender } = render(workbench("e-records", succeeded));
    showInspector();
    expect(valueSection().dataset.stale).toBe("false");
    const edited: WorkflowEditorDocument = {
      ...edgeValuesFixtureDocument,
      nodes: edgeValuesFixtureDocument.nodes.map((node) =>
        node.id === "load" ? { ...node, data: { region: "north" } } : node,
      ),
    };
    rerender(workbench("e-records", succeeded, edited));
    expect(valueSection().dataset.stale).toBe("true");
    expect(valueSection().textContent).toContain(
      "Stale: Load sales changed since this run. This value is from run run-succeeded, not from the current design.",
    );
    // An unrelated branch stays current.
    rerender(workbench("e-mesh-out", succeeded, edited));
    expect(valueSection().dataset.stale).toBe("false");
    // A new run of the edited design is current again.
    rerender(workbench("e-records", { ...succeeded, runId: "run-after-edit" }, edited));
    expect(valueSection().dataset.stale).toBe("false");
    expect(onDocumentChange).not.toHaveBeenCalled();
  });
});
