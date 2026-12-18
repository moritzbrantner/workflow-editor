// #255: the node search creates templates at the cursor and, from a port, wires the first
// compatible port of the new node through the canonical connection validation.
import { describe, expect, test } from "vitest";

import type { WorkflowEditorDocument, WorkflowEditorNodeTemplate } from "../core";
import { getWorkflowEditorRenderedNodeSize } from "../react-snap";
import {
  createWorkflowNodeSearchDocument,
  filterWorkflowNodeSearchCandidates,
  getWorkflowNodeSearchCandidates,
  workflowNodeSearchPortGap,
} from "./node-search-model";

const stringType = { kind: "string" } as const;
const numberType = { kind: "number" } as const;

const templates: WorkflowEditorNodeTemplate[] = [
  {
    id: "text-source",
    label: "Text source",
    category: "Sources",
    outputs: [{ id: "out", label: "Out", type: stringType }],
  },
  {
    id: "number-sink",
    label: "Number sink",
    category: "Sinks",
    inputs: [{ id: "in", label: "In", type: numberType }],
  },
  {
    id: "text-sink",
    label: "Text sink",
    category: "Sinks",
    description: "Stores a label",
    inputs: [{ id: "in", label: "In", type: stringType }],
  },
  {
    id: "pair",
    label: "Pair",
    category: "Transform",
    inputs: [
      { id: "count", label: "Count", type: numberType },
      { id: "name", label: "Name", type: stringType },
    ],
    outputs: [{ id: "out", label: "Out", type: stringType }],
  },
  // Invalid: duplicate id. The registry rejects it, so the search never offers it.
  { id: "text-sink", label: "Broken sink", inputs: [] },
];

const document: WorkflowEditorDocument = {
  nodes: [
    {
      id: "source",
      label: "Source",
      x: 0,
      y: 0,
      outputs: [{ id: "out", label: "Out", type: stringType }],
    },
    {
      id: "sink",
      label: "Sink",
      x: 600,
      y: 0,
      inputs: [{ id: "in", label: "In", type: stringType }],
    },
  ],
  edges: [],
};

const fromOutput = { direction: "output", nodeId: "source", portId: "out" } as const;
const fromInput = { direction: "input", nodeId: "sink", portId: "in" } as const;

describe("node search candidates", () => {
  test("offers every valid palette template without an origin", () => {
    const candidates = getWorkflowNodeSearchCandidates({
      document,
      templates,
      position: { x: 0, y: 0 },
    });
    expect(candidates.map((candidate) => candidate.template.label)).toEqual([
      "Text source",
      "Number sink",
      "Text sink",
      "Pair",
    ]);
    expect(candidates.every((candidate) => !candidate.disabledReason)).toBe(true);
  });

  test("from an output, names the first compatible input and disables incompatible ones", () => {
    const candidates = getWorkflowNodeSearchCandidates({
      document,
      templates,
      origin: fromOutput,
      position: { x: 200, y: 40 },
    });
    expect(
      candidates.map((candidate) => [
        candidate.template.id,
        candidate.port?.id ?? null,
        candidate.disabledReason ?? null,
      ]),
    ).toEqual([
      ["text-sink", "in", null],
      // The string output skips the number input and connects the string one.
      ["pair", "name", null],
      ["number-sink", null, "No input accepts string"],
    ]);
  });

  test("from an input, offers producers of its type", () => {
    const candidates = getWorkflowNodeSearchCandidates({
      document,
      templates,
      origin: fromInput,
      position: { x: 500, y: 40 },
    });
    expect(
      candidates
        .filter((candidate) => !candidate.disabledReason)
        .map((candidate) => [candidate.template.id, candidate.port?.id]),
    ).toEqual([
      ["text-source", "out"],
      ["pair", "out"],
    ]);
  });

  test("from a connection, offers one entry per legal port pair of the shared bridge model", () => {
    const connection = {
      connection: {
        sourceNodeId: "source",
        sourcePortId: "out",
        targetNodeId: "sink",
        targetPortId: "in",
      },
      replacingEdgeId: "source-sink",
    };
    const candidates = getWorkflowNodeSearchCandidates({
      document: {
        ...document,
        edges: [{ id: "source-sink", ...connection.connection }],
      },
      templates: [
        ...templates,
        {
          id: "join",
          label: "Join",
          inputs: [
            { id: "left", label: "Left", type: stringType },
            { id: "right", label: "Right", type: stringType },
          ],
          outputs: [{ id: "out", label: "Out", type: stringType }],
        },
      ],
      connection,
      position: { x: 300, y: 40 },
    });
    expect(
      candidates.map((candidate) => [
        candidate.template.id,
        candidate.bridge
          ? `${candidate.bridge.inputPortId}->${candidate.bridge.outputPortId}`
          : null,
        candidate.disabledReason ? "disabled" : null,
      ]),
    ).toEqual([
      // Pair connects only through its string input; Join is listed once per input.
      ["pair", "name->out", null],
      ["join", "left->out", null],
      ["join", "right->out", null],
    ]);
    // Templates without both an input and an output cannot sit inside a connection.
    expect(filterWorkflowNodeSearchCandidates(candidates, "right")).toHaveLength(1);
  });

  test("filters with the palette search text and ranks label prefixes first", () => {
    const candidates = getWorkflowNodeSearchCandidates({
      document,
      templates,
      position: { x: 0, y: 0 },
    });
    expect(
      filterWorkflowNodeSearchCandidates(candidates, "sink").map(
        (candidate) => candidate.template.id,
      ),
    ).toEqual(["number-sink", "text-sink"]);
    expect(
      filterWorkflowNodeSearchCandidates(candidates, "text").map(
        (candidate) => candidate.template.id,
      ),
    ).toEqual(["text-source", "text-sink"]);
    expect(
      filterWorkflowNodeSearchCandidates(candidates, "label").map(
        (candidate) => candidate.template.id,
      ),
    ).toEqual(["text-sink"]);
    expect(filterWorkflowNodeSearchCandidates(candidates, "nothing")).toEqual([]);
  });

  test("keeps disabled candidates after enabled ones while filtering", () => {
    const candidates = getWorkflowNodeSearchCandidates({
      document,
      templates,
      origin: fromOutput,
      position: { x: 0, y: 0 },
    });
    expect(
      filterWorkflowNodeSearchCandidates(candidates, "n").map((candidate) => candidate.template.id),
    ).toEqual(["text-sink", "pair", "number-sink"]);
  });
});

test("lists a template once per compatible port so the port is chosen explicitly", () => {
  const branch: WorkflowEditorNodeTemplate = {
    id: "branch",
    label: "Branch",
    outputs: [
      { id: "yes", label: "Yes", type: stringType },
      { id: "count", label: "Count", type: numberType },
      { id: "no", label: "No", type: stringType },
    ],
  };
  const candidates = getWorkflowNodeSearchCandidates({
    document,
    templates: [branch],
    origin: fromInput,
    position: { x: 0, y: 0 },
  });
  expect(candidates.map((candidate) => candidate.port?.id)).toEqual(["yes", "no"]);

  const created = createWorkflowNodeSearchDocument(
    document,
    branch,
    { x: 0, y: 0 },
    {
      origin: fromInput,
      portId: "no",
    },
  );
  expect(created!.document.edges).toEqual([
    expect.objectContaining({ sourcePortId: "no", targetNodeId: "sink", targetPortId: "in" }),
  ]);
});

describe("node search document", () => {
  test("centres a plain node on the graph point", () => {
    const created = createWorkflowNodeSearchDocument(document, templates[2]!, { x: 300, y: 200 });
    const node = created?.document.nodes.find((candidate) => candidate.id === created.nodeId);
    expect(created?.document.edges).toEqual([]);
    expect(node?.label).toBe("Text sink");
    expect(node!.x).toBeLessThan(300);
    expect(node!.y).toBeLessThan(200);
  });

  test("adds and connects in one document beside the origin output", () => {
    const created = createWorkflowNodeSearchDocument(
      document,
      templates[3]!,
      { x: 220, y: 40 },
      {
        origin: fromOutput,
      },
    );
    expect(created).not.toBeNull();
    const node = created!.document.nodes.find((candidate) => candidate.id === created!.nodeId);
    expect(node?.x).toBe(220 + workflowNodeSearchPortGap);
    expect(created!.document.edges).toEqual([
      expect.objectContaining({
        sourceNodeId: "source",
        sourcePortId: "out",
        targetNodeId: created!.nodeId,
        targetPortId: "name",
      }),
    ]);
  });

  test("places a producer left of the origin input", () => {
    const created = createWorkflowNodeSearchDocument(
      document,
      templates[0]!,
      { x: 580, y: 40 },
      {
        origin: fromInput,
      },
    );
    const node = created!.document.nodes.find((candidate) => candidate.id === created!.nodeId);
    expect(node!.x).toBeLessThan(580 - workflowNodeSearchPortGap);
    expect(created!.document.edges).toEqual([
      expect.objectContaining({ sourceNodeId: created!.nodeId, targetNodeId: "sink" }),
    ]);
  });

  test("an origin gap of 0 starts the node at the graph point, as for a released wire", () => {
    const output = createWorkflowNodeSearchDocument(
      document,
      templates[3]!,
      { x: 220, y: 40 },
      {
        origin: { ...fromOutput, gap: 0 },
      },
    );
    expect(output!.document.nodes.find((node) => node.id === output!.nodeId)!.x).toBe(220);

    const input = createWorkflowNodeSearchDocument(
      document,
      templates[0]!,
      { x: 580, y: 40 },
      {
        origin: { ...fromInput, gap: 0 },
      },
    );
    const producer = input!.document.nodes.find((node) => node.id === input!.nodeId)!;
    expect(producer.x + getWorkflowEditorRenderedNodeSize(producer).width).toBe(580);
  });

  test("refuses an incompatible template without adding a node", () => {
    expect(
      createWorkflowNodeSearchDocument(
        document,
        templates[1]!,
        { x: 0, y: 0 },
        {
          origin: fromOutput,
        },
      ),
    ).toBeNull();
    expect(
      createWorkflowNodeSearchDocument(
        document,
        templates[3]!,
        { x: 0, y: 0 },
        {
          origin: fromOutput,
          portId: "count",
        },
      ),
    ).toBeNull();
  });
});
