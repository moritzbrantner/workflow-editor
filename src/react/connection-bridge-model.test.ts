import { describe, expect, it, vi } from "vitest";

import {
  createWorkflowEditorNodeTemplateRegistry,
  type WorkflowEditorDocument,
  type WorkflowEditorNodeTemplate,
} from "../core";
import { getWorkflowEditorRenderedNodeSize } from "../react-snap";
import {
  createWorkflowWorkbenchConnectionBridges,
  describeMissingWorkflowConnectionConversion,
  getWorkflowConnectionBridgeDropVerdict,
  getWorkflowConnectionBridgePosition,
  getWorkflowEdgeBridgeRequest,
  isWorkflowConnectionConvertibleRejection,
  withWorkflowConnectionBridgeNodePositions,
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
        subject: { type: "template", templateId: "format-number" },
        label: "Format number",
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
        subject: { type: "template", templateId: "format-number" },
        label: "Format number",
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

// Dropping a node or template onto an edge, and the node search from an edge, use the same model.
describe("inserting into an existing edge (#256)", () => {
  const split: WorkflowEditorDocument = {
    nodes: [
      {
        id: "label",
        label: "Label",
        x: 0,
        y: 0,
        outputs: [{ id: "out", label: "Out", type: text }],
      },
      {
        id: "display",
        label: "Display",
        x: 600,
        y: 0,
        inputs: [{ id: "in", label: "In", type: text }],
      },
      {
        id: "trim",
        label: "Trim",
        x: 200,
        y: 300,
        inputs: [{ id: "text", label: "Text", type: text }],
        outputs: [{ id: "text", label: "Text", type: text }],
      },
      {
        id: "join",
        label: "Join",
        x: 400,
        y: 300,
        inputs: [
          { id: "left", label: "Left", type: text },
          { id: "right", label: "Right", type: text },
        ],
        outputs: [{ id: "text", label: "Text", type: text }],
      },
      {
        id: "parse",
        label: "Parse",
        x: 300,
        y: 500,
        inputs: [{ id: "text", label: "Text", type: text }],
        outputs: [{ id: "value", label: "Value", type: count }],
      },
    ],
    edges: [
      {
        id: "label-display",
        sourceNodeId: "label",
        sourcePortId: "out",
        targetNodeId: "display",
        targetPortId: "in",
        data: { note: "kept" },
      },
    ],
  };
  const request = getWorkflowEdgeBridgeRequest(split.edges[0]!);
  const trimText: WorkflowEditorNodeTemplate = {
    id: "trim-text",
    label: "Trim text",
    inputs: [{ id: "text", label: "Text", type: text }],
    outputs: [{ id: "text", label: "Text", type: text }],
  };
  const service = (readOnly = false) => {
    const commit = vi.fn();
    return {
      commit,
      service: createWorkflowWorkbenchConnectionBridges({
        document: split,
        readOnly,
        registry: createWorkflowEditorNodeTemplateRegistry([trimText, formatNumber]),
        commit,
      }),
    };
  };

  it("previews one legal pair of an existing node and refuses a mismatched one with its reason", () => {
    const bridges = service().service;
    const trim = bridges.match(request, { type: "node", nodeId: "trim" });
    expect(trim.choices.map((choice) => choice.id)).toEqual(["node:trim:text:text"]);
    expect(getWorkflowConnectionBridgeDropVerdict(trim, "Trim")).toEqual({
      valid: true,
      label: "Insert Trim: Text → Text",
      preview: { inputPortId: "text", outputPortId: "text" },
    });

    const parse = bridges.match(request, { type: "node", nodeId: "parse" });
    expect(parse.choices).toEqual([]);
    expect(parse.rejection?.reason).toBe("type-mismatch");
    const refusedVerdict = getWorkflowConnectionBridgeDropVerdict(parse, "Parse");
    expect(refusedVerdict.valid).toBe(false);
    expect(refusedVerdict.label).toMatch(/^Can't insert Parse: /);
    expect(refusedVerdict.preview).toBeUndefined();
  });

  it("never guesses between several port pairs", () => {
    const join = service().service.match(request, { type: "node", nodeId: "join" });
    expect(join.choices.map((choice) => [choice.inputPortId, choice.outputPortId])).toEqual([
      ["left", "text"],
      ["right", "text"],
    ]);
    const verdict = getWorkflowConnectionBridgeDropVerdict(join, "Join");
    expect(verdict).toEqual({
      valid: true,
      label: "Insert Join: choose from 2 port pairs after dropping",
    });
  });

  it("previews a dragged template without ghost ports and refuses one that cannot fit", () => {
    const bridges = service().service;
    const trim = bridges.match(request, { type: "template", templateId: "trim-text" });
    expect(getWorkflowConnectionBridgeDropVerdict(trim, "Trim text")).toEqual({
      valid: true,
      label: "Insert Trim text: Text → Text",
    });
    const format = bridges.match(request, { type: "template", templateId: "format-number" });
    expect(getWorkflowConnectionBridgeDropVerdict(format, "Format number").valid).toBe(false);
    expect(bridges.match(request, { type: "template", templateId: "missing" }).choices).toEqual([]);
  });

  it("commits a dragged node's release position and the split as one change", () => {
    const { commit, service: bridges } = service();
    const [choice] = bridges.match(request, { type: "node", nodeId: "trim" }).choices;
    expect(
      bridges.apply(request, choice!, {
        nodePositions: [
          { id: "label", x: 0, y: 0 },
          { id: "trim", x: 280, y: 10 },
        ],
      }),
    ).toBe(true);
    expect(commit).toHaveBeenCalledTimes(1);
    const [next, selection] = commit.mock.calls[0]! as [WorkflowEditorDocument, unknown];
    expect(next.nodes).toHaveLength(split.nodes.length);
    expect(next.nodes.find((node) => node.id === "trim")).toMatchObject({ x: 280, y: 10 });
    expect(
      next.edges.map(
        (edge) =>
          `${edge.sourceNodeId}.${edge.sourcePortId}->${edge.targetNodeId}.${edge.targetPortId}`,
      ),
    ).toEqual(["label.out->trim.text", "trim.text->display.in"]);
    // The replaced edge's data moves to the downstream edge.
    expect(next.edges[1]!.data).toEqual({ note: "kept" });
    expect(selection).toEqual({
      nodeIds: ["trim"],
      edgeIds: [],
      primary: { type: "node", id: "trim" },
    });
  });

  it("centres a new node on the drop point", () => {
    const { commit, service: bridges } = service();
    const [choice] = bridges.match(request, { type: "template", templateId: "trim-text" }).choices;
    expect(bridges.apply(request, choice!, { position: { x: 300, y: 40 } })).toBe(true);
    const [next] = commit.mock.calls[0]! as [WorkflowEditorDocument];
    const inserted = next.nodes.at(-1)!;
    const size = getWorkflowEditorRenderedNodeSize(inserted);
    expect(inserted.x + size.width / 2).toBeCloseTo(300, 0);
    expect(inserted.y + size.height / 2).toBeCloseTo(40, 0);
  });

  it("changes nothing when read-only or when the node no longer fits", () => {
    const readOnly = service(true);
    expect(readOnly.service.match(request, { type: "node", nodeId: "trim" }).choices).toEqual([]);
    const { commit, service: bridges } = service();
    const [choice] = bridges.match(request, { type: "node", nodeId: "trim" }).choices;
    expect(
      bridges.apply({ ...request, replacingEdgeId: "gone" }, choice!, {
        nodePositions: [{ id: "trim", x: 1, y: 1 }],
      }),
    ).toBe(false);
    expect(readOnly.service.apply(request, choice!)).toBe(false);
    expect(commit).not.toHaveBeenCalled();
    expect(readOnly.commit).not.toHaveBeenCalled();
  });

  it("moves listed nodes only when a position changes", () => {
    expect(withWorkflowConnectionBridgeNodePositions(split, [{ id: "trim", x: 200, y: 300 }])).toBe(
      split,
    );
    expect(
      withWorkflowConnectionBridgeNodePositions(split, [{ id: "trim", x: 1, y: 2 }]).nodes[2],
    ).toMatchObject({ id: "trim", x: 1, y: 2 });
  });

  it("is convertible only for type, payload mode and media type refusals", () => {
    expect(isWorkflowConnectionConvertibleRejection("type-mismatch")).toBe(true);
    expect(isWorkflowConnectionConvertibleRejection("media-type-mismatch")).toBe(true);
    expect(isWorkflowConnectionConvertibleRejection("cycle")).toBe(false);
    expect(isWorkflowConnectionConvertibleRejection("target-cardinality")).toBe(false);
  });
});
