// #256: a node is inserted into an existing connection, or placed as an explicit conversion for a
// refused one, through one bridge model. Both legs use the canonical connection validator, so wrong
// direction, mismatched types, several candidate ports, cycles and occupied inputs decide exactly
// as a dragged connection does; the split is one document change that compiles and persists.
import { describe, expect, it } from "vitest";

import { compileWorkflowEditorDocument } from "./compiler";
import {
  bridgeWorkflowEditorConnection,
  findWorkflowEditorConnectionBridgePorts,
  findWorkflowEditorConnectionBridges,
  validateWorkflowEditorConnection,
  type WorkflowEditorConnectionInput,
  type WorkflowEditorDocument,
  type WorkflowEditorNode,
  type WorkflowEditorNodeTemplate,
  type WorkflowEditorPortType,
} from "./core";
import { buildWorkflowEditorDocumentFile, restoreWorkflowEditorDocumentFile } from "./persistence";

const text = { kind: "string" } as const satisfies WorkflowEditorPortType;
const count = { kind: "number" } as const satisfies WorkflowEditorPortType;

function node(
  id: string,
  inputs: Array<[string, WorkflowEditorPortType]>,
  outputs: Array<[string, WorkflowEditorPortType]>,
  x = 0,
): WorkflowEditorNode {
  return {
    id,
    label: id,
    kind: `test.${id}`,
    x,
    y: 0,
    inputs: inputs.map(([portId, type]) => ({ id: portId, label: portId, type })),
    outputs: outputs.map(([portId, type]) => ({ id: portId, label: portId, type })),
  };
}

function template(
  id: string,
  inputs: Array<[string, WorkflowEditorPortType]>,
  outputs: Array<[string, WorkflowEditorPortType]>,
): WorkflowEditorNodeTemplate {
  const { x: _x, y: _y, ...rest } = node(id, inputs, outputs);
  return rest as WorkflowEditorNodeTemplate;
}

const createNode = (candidate: WorkflowEditorNodeTemplate, document: WorkflowEditorDocument) =>
  ({
    ...candidate,
    id: `${candidate.id}-${document.nodes.length + 1}`,
    x: 0,
    y: 0,
  }) as WorkflowEditorNode;

/** source(text) -> target(text), plus a counter whose number output cannot feed the target. */
function textChain(): WorkflowEditorDocument {
  return {
    nodes: [
      node("source", [], [["out", text]]),
      node("target", [["in", text]], [["out", text]], 600),
      node("counter", [], [["out", count]]),
    ],
    edges: [
      {
        id: "source-target",
        sourceNodeId: "source",
        sourcePortId: "out",
        targetNodeId: "target",
        targetPortId: "in",
        data: { note: "keep me" },
      },
    ],
  };
}

const splitConnection: WorkflowEditorConnectionInput = {
  sourceNodeId: "source",
  sourcePortId: "out",
  targetNodeId: "target",
  targetPortId: "in",
};

const refusedConnection: WorkflowEditorConnectionInput = {
  sourceNodeId: "counter",
  sourcePortId: "out",
  targetNodeId: "target",
  targetPortId: "in",
};

const templates = [
  template("trim", [["in", text]], [["out", text]]),
  template("format-number", [["value", count]], [["text", text]]),
  template(
    "join",
    [
      ["left", text],
      ["right", text],
    ],
    [["out", text]],
  ),
  template("emit", [], [["out", text]]),
  template("sink", [["in", text]], []),
  template("parse", [["in", text]], [["out", count]]),
];

describe("inserting a node into an existing connection", () => {
  it("offers each legal input/output pair and leaves out wrong-direction and mismatched templates", () => {
    const bridges = findWorkflowEditorConnectionBridges(textChain(), splitConnection, templates, {
      createNode,
      replacingEdgeId: "source-target",
    });

    // Several candidate ports (join) are listed as separate explicit choices, never guessed.
    expect(
      bridges.map(({ template: { id }, inputPortId, outputPortId }) => [
        id,
        inputPortId,
        outputPortId,
      ]),
    ).toEqual([
      ["trim", "in", "out"],
      ["join", "left", "out"],
      ["join", "right", "out"],
    ]);
  });

  it("replaces the edge with two edges in one change that compiles and persists", () => {
    const document = textChain();
    const inserted = createNode(templates[0]!, document);
    const result = bridgeWorkflowEditorConnection(
      document,
      splitConnection,
      { node: inserted, inputPortId: "in", outputPortId: "out" },
      { replacingEdgeId: "source-target" },
    )!;

    expect(result).not.toBeNull();
    expect(result.nodeId).toBe(inserted.id);
    const edges = result.document.edges.map((edge) => ({
      id: edge.id,
      from: `${edge.sourceNodeId}.${edge.sourcePortId}`,
      to: `${edge.targetNodeId}.${edge.targetPortId}`,
      data: edge.data,
    }));
    expect(edges).toEqual([
      { id: result.edgeIds[0], from: "source.out", to: `${inserted.id}.in`, data: undefined },
      {
        id: result.edgeIds[1],
        from: `${inserted.id}.out`,
        to: "target.in",
        data: { note: "keep me" },
      },
    ]);
    // The caller's document is never mutated.
    expect(document.edges.map((edge) => edge.id)).toEqual(["source-target"]);

    const compiled = compileWorkflowEditorDocument(result.document);
    expect(compiled.edges.map((edge) => [edge.sourceNodeId, edge.targetNodeId])).toEqual(
      expect.arrayContaining([
        ["source", inserted.id],
        [inserted.id, "target"],
      ]),
    );

    const file = buildWorkflowEditorDocumentFile(result.document, {
      exportedAt: "2026-12-18T00:00:00.000Z",
    });
    const restored = restoreWorkflowEditorDocumentFile(JSON.parse(JSON.stringify(file))).document;
    expect(
      restored.edges.map((edge) => [
        edge.sourceNodeId,
        edge.sourcePortId,
        edge.targetNodeId,
        edge.targetPortId,
      ]),
    ).toEqual([
      ["source", "out", inserted.id, "in"],
      [inserted.id, "out", "target", "in"],
    ]);
  });

  it("refuses an existing node that would close a cycle", () => {
    // target -> loop.extra exists, so source -> loop.in -> loop.out -> target would be a cycle.
    const document = textChain();
    document.nodes.push(
      node(
        "loop",
        [
          ["in", text],
          ["extra", text],
        ],
        [["out", text]],
        900,
      ),
    );
    document.edges.push({
      id: "target-loop",
      sourceNodeId: "target",
      sourcePortId: "out",
      targetNodeId: "loop",
      targetPortId: "extra",
    });
    const loop = document.nodes.find((candidate) => candidate.id === "loop")!;

    const cycle = findWorkflowEditorConnectionBridgePorts(document, splitConnection, loop, {
      replacingEdgeId: "source-target",
    });
    expect(cycle.ports).toEqual([]);
    expect(cycle.rejection?.reason).toBe("cycle");
    expect(
      bridgeWorkflowEditorConnection(
        document,
        splitConnection,
        { node: loop, inputPortId: "in", outputPortId: "out" },
        { replacingEdgeId: "source-target" },
      ),
    ).toBeNull();
  });

  it("refuses an existing node whose input is occupied, with the validator's reason", () => {
    const document = textChain();
    document.nodes.push(node("busy", [["in", text]], [["out", text]], 300));
    document.nodes.push(node("other", [], [["out", text]]));
    document.edges.push({
      id: "other-busy",
      sourceNodeId: "other",
      sourcePortId: "out",
      targetNodeId: "busy",
      targetPortId: "in",
    });
    const busy = document.nodes.find((candidate) => candidate.id === "busy")!;

    const match = findWorkflowEditorConnectionBridgePorts(document, splitConnection, busy, {
      replacingEdgeId: "source-target",
    });
    expect(match.ports).toEqual([]);
    expect(match.rejection).toEqual(
      validateWorkflowEditorConnection(
        { ...document, edges: document.edges.filter((edge) => edge.id !== "source-target") },
        { ...splitConnection, targetNodeId: "busy" },
      ),
    );
    expect(match.rejection?.reason).toBe("target-cardinality");
  });

  it("inserts an existing free node and keeps its identity and position", () => {
    const document = textChain();
    document.nodes.push(node("free", [["in", text]], [["out", text]], 300));
    const free = document.nodes.find((candidate) => candidate.id === "free")!;
    const result = bridgeWorkflowEditorConnection(
      document,
      splitConnection,
      { node: free, inputPortId: "in", outputPortId: "out" },
      { replacingEdgeId: "source-target" },
    )!;

    expect(result.document.nodes.filter((candidate) => candidate.id === "free")).toEqual([free]);
    expect(result.document.edges).toHaveLength(2);
  });

  it("leaves the document untouched when the edge to replace is gone", () => {
    const document = textChain();
    expect(
      bridgeWorkflowEditorConnection(
        document,
        splitConnection,
        { node: createNode(templates[0]!, document), inputPortId: "in", outputPortId: "out" },
        { replacingEdgeId: "missing" },
      ),
    ).toBeNull();
  });
});

describe("explicit conversions for a refused connection", () => {
  it("offers only registered templates that bridge the types, through the canonical validator", () => {
    const document = textChain();
    expect(validateWorkflowEditorConnection(document, refusedConnection).reason).toBe(
      "type-mismatch",
    );

    // The target input is occupied by source, so without replacing that edge nothing qualifies.
    expect(
      findWorkflowEditorConnectionBridges(document, refusedConnection, templates, { createNode }),
    ).toEqual([]);

    const freeTarget = { ...document, edges: [] };
    const bridges = findWorkflowEditorConnectionBridges(freeTarget, refusedConnection, templates, {
      createNode,
    });
    expect(bridges.map(({ template: { id } }) => id)).toEqual(["format-number"]);

    const converter = createNode(bridges[0]!.template, freeTarget);
    const result = bridgeWorkflowEditorConnection(freeTarget, refusedConnection, {
      node: converter,
      inputPortId: "value",
      outputPortId: "text",
    })!;
    expect(result.document.nodes.map((candidate) => candidate.id)).toContain(converter.id);
    expect(result.document.edges).toHaveLength(2);
  });

  it("offers nothing when no registered template converts, so the caller can say so", () => {
    const freeTarget = { ...textChain(), edges: [] };
    expect(
      findWorkflowEditorConnectionBridges(
        freeTarget,
        refusedConnection,
        templates.filter((candidate) => candidate.id !== "format-number"),
        { createNode },
      ),
    ).toEqual([]);
  });

  it("never bridges in the wrong direction", () => {
    const freeTarget = { ...textChain(), edges: [] };
    // parse turns text into a number: the reverse of what counter -> target needs.
    const parse = createNode(templates[5]!, freeTarget);
    expect(
      findWorkflowEditorConnectionBridgePorts(freeTarget, refusedConnection, parse).ports,
    ).toEqual([]);
    expect(
      bridgeWorkflowEditorConnection(freeTarget, refusedConnection, {
        node: parse,
        inputPortId: "in",
        outputPortId: "out",
      }),
    ).toBeNull();
  });
});
