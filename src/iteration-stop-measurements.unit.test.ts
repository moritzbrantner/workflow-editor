// Issue #96 / TECH-004: a stop predicate composed from ordinary typed body nodes feeds the boolean
// `converged` boundary, and a named numeric measurement is compiled with its identity and type.
// The body mirrors the Pages "Bounded Approximation (Newton √2)" example:
// converged = (|next − previous| ≤ tolerance) AND (|next² − target| < epsilon), residual = |next² − target|.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, test } from "vitest";

import { compileWorkflowEditorDocument, WorkflowEditorCompileError } from "./compiler";
import {
  createWorkflowEditorIterationNode,
  updateWorkflowEditorIterationBoundaries,
  validateWorkflowEditorIterationNode,
  workflowEditorIterationMeasurements,
} from "./core";
import type {
  WorkflowEditorDocument,
  WorkflowEditorNode,
  WorkflowEditorNodeComposition,
  WorkflowEditorPortType,
} from "./core-types";
import { buildWorkflowEditorDocumentFile, restoreWorkflowEditorDocumentFile } from "./persistence";

const num: WorkflowEditorPortType = { kind: "number" };
const bool: WorkflowEditorPortType = { kind: "boolean" };

const fixture = JSON.parse(
  readFileSync(
    resolve(process.cwd(), "fixtures/compiled-v2-bounded-iteration-composed-stop.json"),
    "utf8",
  ),
);

function edge(source: string, sourcePort: string, target: string, targetPort: string) {
  return {
    id: `${source}:${sourcePort}->${target}:${targetPort}`,
    sourceNodeId: source,
    sourcePortId: sourcePort,
    targetNodeId: target,
    targetPortId: targetPort,
  };
}

function composedBody(): WorkflowEditorNodeComposition {
  return {
    nodes: [
      {
        id: "newton-step",
        label: "Newton step",
        kind: "math.sqrt.newtonStep",
        x: 0,
        y: 0,
        inputs: [
          { id: "estimate", label: "Estimate", type: num },
          { id: "target", label: "Target", type: num },
        ],
        outputs: [{ id: "next", label: "Next", type: num }],
      },
      {
        id: "within-tolerance",
        label: "Within tolerance",
        kind: "math.compare.withinTolerance",
        x: 260,
        y: 0,
        inputs: [
          { id: "previous", label: "Previous", type: num },
          { id: "next", label: "Next", type: num },
        ],
        outputs: [{ id: "converged", label: "Converged", type: bool }],
        data: { tolerance: 1e-9 },
      },
      {
        id: "square",
        label: "Square",
        kind: "math.square",
        x: 260,
        y: 200,
        inputs: [{ id: "value", label: "Value", type: num }],
        outputs: [{ id: "squared", label: "Squared", type: num }],
      },
      {
        id: "residual",
        label: "Absolute difference",
        kind: "math.absoluteDifference",
        x: 520,
        y: 200,
        inputs: [
          { id: "left", label: "Left", type: num },
          { id: "right", label: "Right", type: num },
        ],
        outputs: [{ id: "difference", label: "Difference", type: num }],
      },
      {
        id: "epsilon",
        label: "Epsilon",
        kind: "json.number",
        x: 520,
        y: 400,
        outputs: [{ id: "value", label: "Value", type: num }],
        data: { value: 1e-12, sourceName: "epsilon" },
      },
      {
        id: "below-epsilon",
        label: "Less than",
        kind: "math.compare.lessThan",
        x: 780,
        y: 260,
        inputs: [
          { id: "value", label: "Value", type: num },
          { id: "limit", label: "Limit", type: num },
        ],
        outputs: [{ id: "result", label: "Result", type: bool }],
      },
      {
        id: "both",
        label: "Both true",
        kind: "logic.and",
        x: 1040,
        y: 120,
        inputs: [
          { id: "first", label: "First", type: bool },
          { id: "second", label: "Second", type: bool },
        ],
        outputs: [{ id: "result", label: "Result", type: bool }],
      },
    ],
    edges: [
      edge("newton-step", "next", "within-tolerance", "next"),
      edge("newton-step", "next", "square", "value"),
      edge("square", "squared", "residual", "left"),
      edge("residual", "difference", "below-epsilon", "value"),
      edge("epsilon", "value", "below-epsilon", "limit"),
      edge("within-tolerance", "converged", "both", "first"),
      edge("below-epsilon", "result", "both", "second"),
    ],
    inputBoundaries: [
      { wrapperPortId: "state", nodeId: "newton-step", portId: "estimate" },
      { wrapperPortId: "state", nodeId: "within-tolerance", portId: "previous" },
      { wrapperPortId: "target", nodeId: "newton-step", portId: "target" },
      { wrapperPortId: "target", nodeId: "residual", portId: "right" },
    ],
    outputBoundaries: [
      { wrapperPortId: "next", nodeId: "newton-step", portId: "next" },
      { wrapperPortId: "converged", nodeId: "both", portId: "result" },
      { wrapperPortId: "residual", nodeId: "residual", portId: "difference" },
    ],
  };
}

function composedIteration(body = composedBody()): WorkflowEditorNode {
  return createWorkflowEditorIterationNode({
    id: "refine",
    label: "Refine square root",
    x: 320,
    y: 60,
    stateType: { kind: "typescript", source: "number" },
    maxIterations: 10,
    invariantInputs: [{ id: "target", label: "Target", type: num }],
    body,
  });
}

function composedDocument(node = composedIteration()): WorkflowEditorDocument {
  return {
    nodes: [
      {
        id: "target",
        label: "Target",
        kind: "json.number",
        x: 0,
        y: 0,
        outputs: [{ id: "value", label: "Value", type: num }],
        data: { value: 2, sourceName: "target" },
      },
      {
        id: "initial-guess",
        label: "Initial guess",
        kind: "json.number",
        x: 0,
        y: 180,
        outputs: [{ id: "value", label: "Value", type: num }],
        data: { value: 1, sourceName: "initialGuess" },
      },
      node,
      {
        id: "approximation",
        label: "Approximation",
        kind: "control.end",
        x: 700,
        y: 60,
        inputs: [{ id: "in", label: "Result", type: { kind: "typescript", source: "unknown" } }],
      },
    ],
    edges: [
      edge("initial-guess", "value", "refine", "state"),
      edge("target", "value", "refine", "target"),
      edge("refine", "result", "approximation", "in"),
    ],
  };
}

type CompiledIteration = {
  outputs?: Array<{ id: string; type: WorkflowEditorPortType }>;
  iteration: {
    stop: unknown;
    result: { statuses: string[] };
    body: {
      nodes: Array<{ id: string }>;
      outputs: { next: unknown; converged?: unknown; measurements?: unknown };
    };
  };
};

function compiledIteration(document: WorkflowEditorDocument) {
  return compileWorkflowEditorDocument(document).nodes.find(
    (node) => node.id === "refine",
  ) as unknown as CompiledIteration;
}

function compileCodes(document: WorkflowEditorDocument) {
  try {
    compileWorkflowEditorDocument(document);
  } catch (error) {
    if (error instanceof WorkflowEditorCompileError) {
      return error.diagnostics.map((diagnostic) => diagnostic.code);
    }
    throw error;
  }
  return [];
}

function withConverged(nodeId: string, portId: string) {
  const body = composedBody();
  body.outputBoundaries = body.outputBoundaries.map((boundary) =>
    boundary.wrapperPortId === "converged" ? { ...boundary, nodeId, portId } : boundary,
  );
  return composedIteration(body);
}

describe("composed stop predicate and typed measurement (TECH-004)", () => {
  test("validates the composed predicate and the residual measurement", () => {
    const node = composedIteration();
    expect(validateWorkflowEditorIterationNode(node)).toEqual([]);
    expect(workflowEditorIterationMeasurements(node)).toEqual([
      { id: "residual", nodeId: "residual", portId: "difference", type: num },
    ]);
    // createWorkflowEditorIterationNode already types the result with the measurement.
    expect(node.outputs?.find((port) => port.id === "result")?.type).toEqual({
      kind: "typescript",
      source:
        '{ status: "converged"; value: number; iterations: number; maxIterations: number; measurements: { residual: number } } | { status: "limit-exhausted"; value: number; iterations: number; maxIterations: number; measurements: { residual: number } }',
    });
  });

  test("compiles the pinned composed-stop fixture deterministically", () => {
    const document = composedDocument();
    const before = JSON.stringify(document);
    const compiled = compileWorkflowEditorDocument(document);
    expect(compiled).toEqual(fixture);
    expect(compileWorkflowEditorDocument(document)).toEqual(compiled);
    expect(JSON.stringify(document)).toBe(before);

    const refine = compiledIteration(document);
    // The predicate is ordinary body nodes; the contract only names the boolean output.
    expect(refine.iteration.stop).toEqual({ kind: "body-output", outputId: "converged" });
    expect(refine.iteration.body.outputs).toEqual({
      next: { nodeId: "newton-step", portId: "next" },
      converged: { nodeId: "both", portId: "result" },
      measurements: [{ id: "residual", nodeId: "residual", portId: "difference", type: num }],
    });
    expect(refine.iteration.body.nodes.map((node) => node.id).sort()).toEqual([
      "below-epsilon",
      "both",
      "epsilon",
      "newton-step",
      "residual",
      "square",
      "within-tolerance",
    ]);
  });

  test("keeps limit exhaustion distinguishable when only the limit stops the loop", () => {
    const body = composedBody();
    body.outputBoundaries = body.outputBoundaries.filter(
      (boundary) => boundary.wrapperPortId !== "converged",
    );
    const refine = compiledIteration(composedDocument(composedIteration(body)));
    expect(refine.iteration.stop).toEqual({ kind: "limit-only" });
    expect(refine.iteration.result.statuses).toEqual(["converged", "limit-exhausted"]);
    expect(refine.iteration.body.outputs).not.toHaveProperty("converged");
    expect(refine.iteration.body.outputs.measurements).toEqual([
      { id: "residual", nodeId: "residual", portId: "difference", type: num },
    ]);
  });

  test("round-trips predicate and measurement through export, import and compile", () => {
    const document = composedDocument();
    const file = buildWorkflowEditorDocumentFile(document, {
      documentName: "Bounded Approximation (Newton √2)",
    });
    const restored = restoreWorkflowEditorDocumentFile(JSON.parse(JSON.stringify(file))).document;
    const node = restored.nodes.find((candidate) => candidate.id === "refine")!;
    const { nodes: _nodes, ...wiring } = composedBody();
    expect(node.composition).toMatchObject(wiring);
    expect(node.composition?.nodes.map((bodyNode) => bodyNode.id)).toEqual(
      composedBody().nodes.map((bodyNode) => bodyNode.id),
    );
    expect(node.outputs).toEqual(composedIteration().outputs);
    expect(compileWorkflowEditorDocument(restored)).toEqual(fixture);
  });

  test("updating the boundaries keeps the result type in step with the measurements", () => {
    const document = composedDocument();
    const removed = updateWorkflowEditorIterationBoundaries(document, ["refine"], {
      outputBoundaries: composedBody().outputBoundaries.filter(
        (boundary) => boundary.wrapperPortId !== "residual",
      ),
    });
    const result = removed.nodes
      .find((node) => node.id === "refine")!
      .outputs?.find((port) => port.id === "result");
    expect(result?.type).toEqual({
      kind: "typescript",
      source:
        '{ status: "converged"; value: number; iterations: number; maxIterations: number } | { status: "limit-exhausted"; value: number; iterations: number; maxIterations: number }',
    });
  });
});

describe("stop and measurement diagnostics", () => {
  test("rejects a numeric value wired as the converged stop condition", () => {
    const node = withConverged("residual", "difference");
    expect(validateWorkflowEditorIterationNode(node).map((d) => d.code)).toEqual([
      "iteration-stop-type",
    ]);
    expect(compileCodes(composedDocument(node))).toContain("iteration-stop-type");
  });

  test("accepts any composed boolean, such as the residual comparison alone", () => {
    expect(validateWorkflowEditorIterationNode(withConverged("below-epsilon", "result"))).toEqual(
      [],
    );
  });

  test("rejects a measurement whose type does not resolve", () => {
    const body = composedBody();
    body.nodes = body.nodes.map((node) =>
      node.id === "residual"
        ? {
            ...node,
            outputs: [
              {
                id: "difference",
                label: "Difference",
                type: { kind: "typescript", source: "UndeclaredMetric" },
              },
            ],
          }
        : node,
    );
    const diagnostics = validateWorkflowEditorIterationNode(composedIteration(body));
    expect(diagnostics.map((d) => d.code)).toContain("iteration-measurement-type");
    expect(diagnostics.find((d) => d.code === "iteration-measurement-type")).toMatchObject({
      nodeId: "refine",
      portId: "residual",
      path: "nodes.refine.composition.outputBoundaries",
    });
  });

  test("rejects a streamed measurement", () => {
    const body = composedBody();
    body.nodes.push({
      id: "trace",
      label: "Trace",
      kind: "math.trace",
      x: 0,
      y: 400,
      outputs: [
        {
          id: "samples",
          label: "Samples",
          type: { kind: "typescript", source: "Uint8Array" },
          payload: { mode: "streamed" },
        },
      ],
    });
    body.outputBoundaries.push({ wrapperPortId: "trace", nodeId: "trace", portId: "samples" });
    const node = composedIteration(body);
    expect(validateWorkflowEditorIterationNode(node).map((d) => d.code)).toEqual([
      "iteration-measurement-type",
    ]);
    expect(compileCodes(composedDocument(node))).toContain("iteration-measurement-type");
  });

  test("rejects a measurement name that is not an identifier", () => {
    const body = composedBody();
    body.outputBoundaries.push({
      wrapperPortId: "residual value",
      nodeId: "residual",
      portId: "difference",
    });
    expect(
      validateWorkflowEditorIterationNode(composedIteration(body)).map((d) => d.code),
    ).toContain("iteration-boundary-invalid");
  });
});
