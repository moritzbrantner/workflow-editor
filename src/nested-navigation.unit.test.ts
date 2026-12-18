import { describe, expect, it } from "vitest";

import {
  composeWorkflowEditorNodes,
  createWorkflowEditorIterationNode,
  createWorkflowEditorSharedTemplateRevision,
  getWorkflowEditorNestedTarget,
  resolveWorkflowEditorEmbeddedView,
  type WorkflowEditorDocument,
  type WorkflowEditorNode,
} from "./core";
import { describeWorkflowEditorDocumentPath } from "./editor/document-navigation";
import { createWorkflowEditorEntry, createWorkflowEditorLibrary } from "./persistence";
import { getWorkflowWorkbenchNestedAction } from "./react/nested-navigation";

// Nested navigation (#257): which level a node opens, how embedded subgraphs project to views,
// and how the breadcrumb trail names levels, instances and ownership.

const text = { kind: "typescript", source: "string" } as const;
const step = (id: string, label = id): WorkflowEditorNode => ({
  id,
  label,
  x: 0,
  y: 0,
  inputs: [{ id: "in", label: "In", type: text }],
  outputs: [{ id: "out", label: "Out", type: text }],
});
const link = (source: string, target: string) => ({
  id: `${source}-${target}`,
  sourceNodeId: source,
  sourcePortId: "out",
  targetNodeId: target,
  targetPortId: "in",
});

function composedNode(id: string, label: string, inner: WorkflowEditorNode[] = []) {
  const document: WorkflowEditorDocument = {
    nodes: [step("a", "Trim"), step("b", "Lowercase"), ...inner],
    edges: [link("a", "b")],
  };
  return composeWorkflowEditorNodes(document, ["a", "b", ...inner.map((node) => node.id)], {
    id,
    label,
  }).nodes.find((node) => node.id === id)!;
}

function iteration(id: string, label: string, body: WorkflowEditorNode[] = []) {
  return createWorkflowEditorIterationNode({
    id,
    label,
    x: 0,
    y: 0,
    stateType: text,
    maxIterations: 3,
    body: { nodes: body, edges: [], inputBoundaries: [], outputBoundaries: [] },
  });
}

describe("getWorkflowEditorNestedTarget", () => {
  it("names the level each kind of node opens", () => {
    expect(getWorkflowEditorNestedTarget(step("plain"))).toBeUndefined();
    expect(getWorkflowEditorNestedTarget(iteration("loop", "Loop"))).toEqual({
      kind: "iteration-body",
      nodeId: "loop",
    });
    expect(getWorkflowEditorNestedTarget(composedNode("norm", "Normalize"))).toEqual({
      kind: "composition",
      nodeId: "norm",
    });
    const reference = { ...step("ref"), workflowRef: { documentId: "child" } };
    expect(getWorkflowEditorNestedTarget(reference)).toMatchObject({
      kind: "workflow-reference",
      documentId: "child",
      missing: false,
    });
    expect(getWorkflowEditorNestedTarget(reference, { documentIds: ["other"] })).toMatchObject({
      missing: true,
    });
  });
});

describe("resolveWorkflowEditorEmbeddedView", () => {
  const body = iteration("loop", "Loop", [step("validate", "Validate")]);
  const composed = composedNode("norm", "Normalize");
  const document: WorkflowEditorDocument = {
    nodes: [body, composed],
    edges: [],
    typeDeclarations: "type Id = string;",
  };

  it("edits an iteration body in place and shows a composition read-only", () => {
    const bodyView = resolveWorkflowEditorEmbeddedView(document, ["loop"]);
    expect(bodyView).toMatchObject({ kind: "iteration-body", editable: true });
    expect(bodyView?.document.nodes.map((node) => node.id)).toEqual(["validate"]);
    expect(bodyView?.document.typeDeclarations).toBe("type Id = string;");

    const compositionView = resolveWorkflowEditorEmbeddedView(document, ["norm"]);
    expect(compositionView).toMatchObject({ kind: "composition", editable: false });
    expect(compositionView?.document.nodes.map((node) => node.label)).toEqual([
      "Trim",
      "Lowercase",
    ]);
    expect(compositionView?.document.edges).toHaveLength(1);
  });

  it("keeps anything inside a composition read-only and drops unresolved paths", () => {
    const outer = composedNode("outer", "Outer", [iteration("inner", "Inner", [step("x")])]);
    const view = resolveWorkflowEditorEmbeddedView({ nodes: [outer], edges: [] }, [
      "outer",
      "inner",
    ]);
    expect(view).toMatchObject({ kind: "iteration-body", editable: false });
    expect(view?.chain.map((node) => node.id)).toEqual(["outer", "inner"]);
    expect(resolveWorkflowEditorEmbeddedView(document, ["missing"])).toBeUndefined();
    expect(resolveWorkflowEditorEmbeddedView(document, [])).toBeUndefined();
  });

  it("shows a linked instance's catalog revision, which owns its composition", () => {
    const revision = createWorkflowEditorSharedTemplateRevision(composed, [], {
      templateId: "normalize",
    });
    const stale = {
      ...composed,
      composition: { ...composed.composition!, nodes: [] },
      templateRef: { templateId: "normalize", revision: 1 },
    };
    const view = resolveWorkflowEditorEmbeddedView({ nodes: [stale], edges: [] }, ["norm"], {
      nodeTemplates: [revision],
    });
    expect(view).toMatchObject({
      kind: "composition",
      editable: false,
      linked: { templateId: "normalize", revision: 1 },
    });
    expect(view?.document.nodes).toHaveLength(2);
  });
});

describe("describeWorkflowEditorDocumentPath", () => {
  const orders: WorkflowEditorDocument = {
    nodes: [
      { ...step("billing", "Enrich billing"), workflowRef: { documentId: "enrich" } },
      { ...step("shipping", "Enrich shipping"), workflowRef: { documentId: "enrich" } },
      iteration("retry", "Retry", [step("validate")]),
      composedNode("normalize", "Normalize"),
    ],
    edges: [],
  };
  const library = createWorkflowEditorLibrary({
    activeDocumentId: "orders",
    documents: [
      createWorkflowEditorEntry({ id: "orders", name: "Order Pipeline", document: orders }),
      createWorkflowEditorEntry({
        id: "enrich",
        name: "Enrich",
        document: {
          nodes: [{ ...step("lookup", "Lookup address"), workflowRef: { documentId: "lookup" } }],
          edges: [],
        },
      }),
      createWorkflowEditorEntry({
        id: "lookup",
        name: "Enrich",
        document: { nodes: [step("geocode")], edges: [] },
      }),
    ],
  });

  it("names two reference levels with repeated names by the instance they were opened from", () => {
    const crumbs = describeWorkflowEditorDocumentPath(library, [
      { documentId: "orders" },
      { documentId: "enrich", referenceNodeId: "shipping" },
      { documentId: "lookup", referenceNodeId: "lookup" },
    ]);
    expect(crumbs.map((crumb) => crumb.label)).toEqual([
      "Order Pipeline",
      "Enrich (via Enrich shipping)",
      "Enrich (via Lookup address)",
    ]);
    expect(crumbs[1]).toMatchObject({
      kind: "workflow-reference",
      ownership: "shared-document",
      referenceCount: 2,
      via: { nodeId: "shipping", label: "Enrich shipping" },
    });
    expect(crumbs[2]).toMatchObject({ referenceCount: 1, badge: "Linked workflow" });
  });

  it("states that a shared document reaches every instance", () => {
    const crumbs = describeWorkflowEditorDocumentPath(library, [
      { documentId: "orders" },
      { documentId: "enrich", referenceNodeId: "billing" },
    ]);
    expect(crumbs[1]).toMatchObject({ label: "Enrich", badge: "Shared by 2 nodes" });
    expect(crumbs[1]!.description).toContain("all 2 nodes");
  });

  it("describes embedded bodies, read-only compositions, missing levels and read-only editors", () => {
    expect(
      describeWorkflowEditorDocumentPath(library, [
        { documentId: "orders" },
        { documentId: "orders", nodeId: "retry" },
      ])[1],
    ).toMatchObject({ kind: "iteration-body", label: "Retry body", badge: "Embedded" });
    expect(
      describeWorkflowEditorDocumentPath(library, [
        { documentId: "orders" },
        { documentId: "orders", nodeId: "normalize" },
      ])[1],
    ).toMatchObject({
      kind: "composition",
      label: "Normalize",
      editable: false,
      badge: "Read-only",
    });
    expect(
      describeWorkflowEditorDocumentPath(library, [
        { documentId: "orders" },
        { documentId: "gone", referenceNodeId: "billing" },
      ])[1],
    ).toMatchObject({ missing: true, badge: "Missing", label: "Missing workflow (gone)" });
    expect(
      describeWorkflowEditorDocumentPath(
        library,
        [{ documentId: "orders" }, { documentId: "enrich", referenceNodeId: "billing" }],
        { readOnly: true },
      )[1]!.badge,
    ).toBe("Read-only");
  });

  it("tells recursive levels apart by their level", () => {
    const self = createWorkflowEditorLibrary({
      activeDocumentId: "self",
      documents: [
        createWorkflowEditorEntry({
          id: "self",
          name: "Recursive",
          document: {
            nodes: [{ ...step("again", "Again"), workflowRef: { documentId: "self" } }],
            edges: [],
          },
        }),
      ],
    });
    const labels = describeWorkflowEditorDocumentPath(self, [
      { documentId: "self" },
      { documentId: "self", referenceNodeId: "again" },
      { documentId: "self", referenceNodeId: "again" },
    ]).map((crumb) => crumb.label);
    expect(new Set(labels).size).toBe(3);
    expect(labels).toEqual([
      "Recursive",
      "Recursive (via Again)",
      "Recursive (via Again) · level 3",
    ]);
  });
});

describe("getWorkflowWorkbenchNestedAction", () => {
  const reference = { ...step("ref", "Ref"), workflowRef: { documentId: "child" } };
  const documentReferences = [{ id: "child", name: "Child" }];

  it("opens, or explains why it cannot", () => {
    const opened: string[] = [];
    const ready = getWorkflowWorkbenchNestedAction(reference, {
      documentReferences,
      onOpenWorkflowReference: (node) => opened.push(node.id),
    });
    ready?.open?.();
    expect(opened).toEqual(["ref"]);

    const missing = getWorkflowWorkbenchNestedAction(
      { ...reference, workflowRef: { documentId: "gone" } },
      { documentReferences, onOpenWorkflowReference: () => {} },
    );
    expect(missing).toMatchObject({ status: "Missing document" });
    expect(missing?.open).toBeUndefined();
    expect(missing?.reason).toContain("create a nested workflow");

    const capped = getWorkflowWorkbenchNestedAction(reference, {
      documentReferences,
      workflowReferenceUnavailableReason: "Depth limit.",
    });
    expect(capped).toMatchObject({ status: "Unavailable", reason: "Depth limit." });

    expect(
      getWorkflowWorkbenchNestedAction(composedNode("norm", "Normalize"), {
        onOpenComposition: () => {},
      }),
    ).toMatchObject({ id: "open-composition", label: "Open composition" });
    expect(getWorkflowWorkbenchNestedAction(reference, {})).toBeUndefined();
  });
});
