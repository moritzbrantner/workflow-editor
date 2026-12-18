import { describe, expect, it, vi } from "vitest";

import {
  createWorkflowEditorNodeTemplateRegistry,
  type WorkflowEditorDocument,
  type WorkflowEditorNodeTemplate,
} from "../core";
import {
  createWorkflowWorkbenchConnectionBridges,
  describeMissingWorkflowConnectionConversion,
  getWorkflowConnectionBridgePosition,
} from "./connection-bridge-model";

const text = { kind: "string" } as const;
const count = { kind: "number" } as const;

const document: WorkflowEditorDocument = {
  nodes: [
    { id: "label", label: "Label", x: 0, y: 0, outputs: [{ id: "out", label: "Out", type: text }] },
    {
      id: "count",
      label: "Count",
      x: 0,
      y: 200,
      outputs: [{ id: "out", label: "Out", type: count }],
    },
    {
      id: "report",
      label: "Report",
      x: 600,
      y: 200,
      inputs: [{ id: "in", label: "In", type: text }],
    },
  ],
  edges: [],
};

const refused = {
  connection: {
    sourceNodeId: "count",
    sourcePortId: "out",
    targetNodeId: "report",
    targetPortId: "in",
  },
};

const formatNumber: WorkflowEditorNodeTemplate = {
  id: "format-number",
  label: "Format number",
  inputs: [{ id: "value", label: "Value", type: count }],
  outputs: [{ id: "text", label: "Text", type: text }],
};
// Same shape, but invalid in the registry (a duplicate port id): never offered.
const brokenConverter: WorkflowEditorNodeTemplate = {
  id: "broken",
  label: "Broken converter",
  inputs: [
    { id: "value", label: "Value", type: count },
    { id: "value", label: "Again", type: count },
  ],
  outputs: [{ id: "text", label: "Text", type: text }],
};

function bridges(readOnly = false) {
  const commit = vi.fn();
  const registry = createWorkflowEditorNodeTemplateRegistry([formatNumber, brokenConverter]);
  return {
    commit,
    service: createWorkflowWorkbenchConnectionBridges({ document, readOnly, registry, commit }),
  };
}

describe("workbench connection bridges (#256)", () => {
  it("offers only valid catalog templates, labelled with their ports and types", () => {
    expect(bridges().service.find(refused)).toEqual([
      {
        id: "format-number:value:text",
        templateId: "format-number",
        templateLabel: "Format number",
        inputPortId: "value",
        inputLabel: "Value",
        inputType: "number",
        outputPortId: "text",
        outputLabel: "Text",
        outputType: "string",
      },
    ]);
  });

  it("commits one change with the inserted node selected, centred between the ends", () => {
    const { commit, service } = bridges();
    const [choice] = service.find(refused);

    expect(service.apply(refused, choice!)).toBe(true);
    expect(commit).toHaveBeenCalledTimes(1);
    const [next, selection] = commit.mock.calls[0]!;
    const inserted = (next as WorkflowEditorDocument).nodes.at(-1)!;
    expect(selection).toEqual({
      nodeIds: [inserted.id],
      edgeIds: [],
      primary: { type: "node", id: inserted.id },
    });
    expect((next as WorkflowEditorDocument).edges).toHaveLength(2);

    const middle = getWorkflowConnectionBridgePosition(document, refused.connection)!;
    expect(inserted.x).toBeLessThan(middle.x);
    expect(inserted.x).toBeGreaterThan(0);
  });

  it("offers and applies nothing when read-only", () => {
    const { commit, service } = bridges(true);
    expect(service.find(refused)).toEqual([]);
    expect(
      service.apply(refused, {
        id: "format-number:value:text",
        templateId: "format-number",
        templateLabel: "Format number",
        inputPortId: "value",
        inputLabel: "Value",
        outputPortId: "text",
        outputLabel: "Text",
      }),
    ).toBe(false);
    expect(commit).not.toHaveBeenCalled();
  });

  it("names both types when nothing converts", () => {
    expect(describeMissingWorkflowConnectionConversion(document, refused.connection)).toBe(
      "No registered conversion can connect number to string here.",
    );
  });
});
