import { useEffect, useMemo, useRef } from "react";

import { resolveWorkflowEditorEmbeddedView } from "../core-embedded-views";
import type { WorkflowEditorEmbeddedView } from "../core-embedded-views";
import type {
  WorkflowEditorDocument,
  WorkflowEditorNode,
  WorkflowEditorNodeTemplate,
  WorkflowEditorSelectionState,
  WorkflowEditorViewport,
} from "../core-types";
import type { WorkflowEditorLibraryEntry } from "../persistence";

/**
 * One level of the hierarchy the editor shows (#94, #257). The first item is a library document.
 * Each later item opens one nested level from a node of the item before it.
 */
export type WorkflowEditorDocumentPathItem = {
  documentId: string;
  /**
   * Set on an embedded view: the node, in the view before this item, whose subgraph is shown. An
   * iteration node's body (#94) is edited in place; a composed node's composition (#257) is shown
   * read-only. The subgraph is stored inside the `documentId` document.
   */
  nodeId?: string;
  /**
   * Set on a workflow reference level (#257): the reference node, in the view before this item,
   * the `documentId` document was opened from. Returning selects that node again.
   */
  referenceNodeId?: string;
};
type WorkflowEditorNavigationPathItem = WorkflowEditorDocumentPathItem;

type NavigationLibrary = {
  documents: ReadonlyArray<
    Pick<WorkflowEditorLibraryEntry<unknown, unknown>, "id" | "name" | "document">
  >;
};

const emptySelection: WorkflowEditorSelectionState = { nodeIds: [], edgeIds: [] };

/** The embedded node ids a path ends with: the subgraph it shows, or `[]` for a whole document. */
export function workflowEditorEmbeddedPath(path: readonly WorkflowEditorNavigationPathItem[]) {
  const nodeIds: string[] = [];
  for (let index = path.length - 1; index >= 0 && path[index]!.nodeId; index -= 1) {
    nodeIds.unshift(path[index]!.nodeId!);
  }
  return nodeIds;
}

/** A stable key for a level, including the instance it was opened through. */
export function workflowEditorDocumentPathKey(path: readonly WorkflowEditorNavigationPathItem[]) {
  return path
    .map(
      (item) =>
        `${item.documentId}${item.nodeId ? `#${item.nodeId}` : ""}${
          item.referenceNodeId ? `@${item.referenceNodeId}` : ""
        }`,
    )
    .join("\u001f");
}

/** One breadcrumb of the hierarchy (#257). */
export type WorkflowEditorDocumentPathCrumb = {
  index: number;
  kind: "document" | "workflow-reference" | "iteration-body" | "composition";
  /** The name shown in the trail; repeated names name the node they were opened from. */
  label: string;
  /** The level's own name before disambiguation. */
  name: string;
  /** The node, in the level before, this level was opened from. */
  via?: { nodeId: string; label: string };
  /**
   * Who owns what the level shows: a library `document`, a `shared-document` reached through a
   * workflow reference (edits reach every node that references it), an `embedded` subgraph of
   * one node, or a `linked-template` composition owned by the host catalog.
   */
  ownership: "document" | "shared-document" | "embedded" | "linked-template";
  /** Whether the level accepts edits at all (an editor-wide read-only mode comes on top). */
  editable: boolean;
  /** The document or node this level addresses no longer exists. */
  missing: boolean;
  /** For a workflow reference level: the nodes across the library that reference the document. */
  referenceCount?: number;
  /** A short status for the current level, such as "Shared by 2 nodes" or "Read-only". */
  badge?: string;
  /** One sentence on what editing this level changes, for tooltips and assistive technology. */
  description: string;
};

function countReferences(library: NavigationLibrary, documentId: string) {
  let count = 0;
  const visit = (nodes: ReadonlyArray<WorkflowEditorNode<unknown>>) => {
    for (const node of nodes) {
      if (node.workflowRef?.documentId === documentId) count += 1;
      if (node.composition) visit(node.composition.nodes);
    }
  };
  for (const entry of library.documents) {
    visit(entry.document.nodes as ReadonlyArray<WorkflowEditorNode<unknown>>);
  }
  return count;
}

/**
 * Describes every level of `path` for breadcrumbs: names, the instance each level was opened
 * from, ownership and missing levels. Repeated names add the node they were opened through, then
 * the level number, so every crumb is distinguishable.
 */
export function describeWorkflowEditorDocumentPath(
  library: {
    documents: ReadonlyArray<
      Pick<WorkflowEditorLibraryEntry<unknown, unknown>, "id" | "name" | "document">
    >;
  },
  path: readonly WorkflowEditorDocumentPathItem[],
  options: {
    nodeTemplates?: readonly WorkflowEditorNodeTemplate<unknown>[];
    readOnly?: boolean;
  } = {},
): WorkflowEditorDocumentPathCrumb[] {
  const crumbs: WorkflowEditorDocumentPathCrumb[] = [];
  let entry: NavigationLibrary["documents"][number] | undefined;
  let embedded: string[] = [];
  let levelDocument: WorkflowEditorDocument<unknown, unknown> | undefined;

  path.forEach((item, index) => {
    const parentDocument = levelDocument;
    if (index > 0 && item.nodeId && entry && item.documentId === entry.id) {
      embedded = [...embedded, item.nodeId];
      const view: WorkflowEditorEmbeddedView<unknown, unknown> | undefined =
        resolveWorkflowEditorEmbeddedView(
          entry.document,
          embedded,
          options.nodeTemplates ? { nodeTemplates: options.nodeTemplates } : {},
        );
      levelDocument = view?.document;
      const node = view?.node ?? parentDocument?.nodes.find((n) => n.id === item.nodeId);
      const nodeLabel = node?.label ?? item.nodeId;
      const ownerName = entry.name;
      const kind = view?.kind ?? "composition";
      const name = kind === "iteration-body" ? `${nodeLabel} body` : nodeLabel;
      const ownership = view?.linked ? "linked-template" : "embedded";
      crumbs.push({
        index,
        kind,
        label: name,
        name,
        via: { nodeId: item.nodeId, label: nodeLabel },
        ownership,
        editable: !!view?.editable,
        missing: !view,
        description: !view
          ? `“${nodeLabel}” no longer exists in “${ownerName}”.`
          : view.linked
            ? `Composition of shared template “${view.linked.templateId}” revision ${view.linked.revision}. Read-only: the catalog owns it; detach the node to a local copy to edit it.`
            : kind === "composition"
              ? `Composition of “${nodeLabel}”, embedded in “${ownerName}”. Read-only here: restore the composition in its parent to edit its nodes.`
              : view.editable
                ? `Body of “${nodeLabel}”, embedded in “${ownerName}”. Edits apply only to this node.`
                : `Body of “${nodeLabel}” inside a composition. Read-only here.`,
      });
      return;
    }

    embedded = [];
    entry = library.documents.find((candidate) => candidate.id === item.documentId);
    levelDocument = entry?.document as WorkflowEditorDocument<unknown, unknown> | undefined;
    const name = entry?.name ?? `Missing workflow (${item.documentId})`;
    if (index === 0) {
      crumbs.push({
        index,
        kind: "document",
        label: name,
        name,
        ownership: "document",
        editable: !!entry,
        missing: !entry,
        description: entry
          ? `Workflow document “${name}”.`
          : `The workflow document “${item.documentId}” is not in the library.`,
      });
      return;
    }
    const viaNode = item.referenceNodeId
      ? parentDocument?.nodes.find((node) => node.id === item.referenceNodeId)
      : undefined;
    const via = item.referenceNodeId
      ? { nodeId: item.referenceNodeId, label: viaNode?.label ?? item.referenceNodeId }
      : undefined;
    const referenceCount = countReferences(library, item.documentId);
    const reach =
      referenceCount > 1
        ? `Edits change the workflow document for all ${referenceCount} nodes that reference it.`
        : "Edits change the referenced workflow document.";
    crumbs.push({
      index,
      kind: "workflow-reference",
      label: name,
      name,
      ...(via ? { via } : {}),
      ownership: "shared-document",
      editable: !!entry,
      missing: !entry,
      referenceCount,
      description: entry
        ? `Linked workflow “${name}”${via ? `, opened from “${via.label}”` : ""}. ${reach}`
        : `The referenced workflow “${item.documentId}” is not in the library.`,
    });
  });

  // Repeated names name the node they were opened from, then their level.
  const counts = new Map<string, number>();
  for (const crumb of crumbs) counts.set(crumb.name, (counts.get(crumb.name) ?? 0) + 1);
  const seen = new Set<string>();
  for (const crumb of crumbs) {
    if ((counts.get(crumb.name) ?? 0) > 1 && crumb.via && crumb.via.label !== crumb.name) {
      crumb.label = `${crumb.name} (via ${crumb.via.label})`;
    }
    if (seen.has(crumb.label)) crumb.label = `${crumb.label} · level ${crumb.index + 1}`;
    seen.add(crumb.label);
  }

  const current = crumbs.at(-1);
  if (current) {
    current.badge = current.missing
      ? "Missing"
      : options.readOnly
        ? "Read-only"
        : current.ownership === "linked-template"
          ? "Shared template · read-only"
          : current.kind === "composition" || !current.editable
            ? "Read-only"
            : current.ownership === "shared-document"
              ? (current.referenceCount ?? 0) > 1
                ? `Shared by ${current.referenceCount} nodes`
                : "Linked workflow"
              : current.ownership === "embedded"
                ? "Embedded"
                : undefined;
    if (!current.badge) delete current.badge;
  }
  return crumbs;
}

/** The view an editor shows for a path: the whole document, or an embedded subgraph of it. */
export function useWorkflowEditorEmbeddedView<TNodeData, TEdgeData>({
  rootDocument,
  documentPath,
  nodeTemplates,
  setDocumentPath,
}: {
  rootDocument: WorkflowEditorDocument<TNodeData, TEdgeData>;
  documentPath: readonly WorkflowEditorNavigationPathItem[];
  nodeTemplates?: readonly WorkflowEditorNodeTemplate<unknown>[];
  setDocumentPath: (
    update: (current: WorkflowEditorNavigationPathItem[]) => WorkflowEditorNavigationPathItem[],
  ) => void;
}) {
  const embeddedPath = workflowEditorEmbeddedPath(documentPath);
  const embeddedKey = embeddedPath.join("/");
  // Published shared revisions are immutable, so their ids identify the catalog's compositions;
  // a host passing a new template array each render does not produce a new view.
  const templatesRef = useRef(nodeTemplates);
  templatesRef.current = nodeTemplates;
  const sharedKey = (nodeTemplates ?? [])
    .filter((template) => template.shared)
    .map((template) => template.id)
    .join("\u001f");
  const view = useMemo(
    () =>
      embeddedKey
        ? resolveWorkflowEditorEmbeddedView<TNodeData, TEdgeData>(
            rootDocument,
            embeddedKey.split("/"),
            templatesRef.current ? { nodeTemplates: templatesRef.current } : {},
          )
        : undefined,
    [rootDocument, embeddedKey, sharedKey],
  );
  // A view whose node was removed (for example by undo) falls back to its document.
  useEffect(() => {
    if (embeddedKey && !view) {
      setDocumentPath((current) => {
        const next = [...current];
        while (next.length > 1 && next.at(-1)?.nodeId) next.pop();
        return next;
      });
    }
    // setDocumentPath is a state setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embeddedKey, view]);
  return { embeddedPath, view, activeDocument: view?.document ?? rootDocument };
}

type NavigationMemory = {
  selection?: WorkflowEditorSelectionState;
  viewport?: WorkflowEditorViewport;
};

/**
 * Moves between hierarchy levels and remembers each level's selection and viewport for the
 * session (#257): returning to a level restores the instance it was left through and the view it
 * showed. `activate` makes a path current with the selection to show there.
 */
export function useWorkflowEditorDocumentNavigation<TLibrary>({
  documentPath,
  selection,
  activate,
}: {
  documentPath: readonly WorkflowEditorNavigationPathItem[];
  selection: WorkflowEditorSelectionState;
  activate: (
    path: WorkflowEditorNavigationPathItem[],
    selection: WorkflowEditorSelectionState,
    library?: TLibrary,
  ) => void;
}) {
  const memoryRef = useRef(new Map<string, NavigationMemory>());
  const arrivalRef = useRef<{ key: string; selection: WorkflowEditorSelectionState } | null>(null);
  const key = workflowEditorDocumentPathKey(documentPath);
  const remember = (pathKey: string, patch: NavigationMemory) => {
    memoryRef.current.set(pathKey, { ...memoryRef.current.get(pathKey), ...patch });
  };

  const go = (
    nextPath: WorkflowEditorNavigationPathItem[],
    options: { fromNodeId?: string; library?: TLibrary } = {},
  ) => {
    if (nextPath.length === 0) return;
    remember(key, {
      selection: options.fromNodeId
        ? selectionWithPrimaryNode(selection, options.fromNodeId)
        : selection,
    });
    const nextKey = workflowEditorDocumentPathKey(nextPath);
    const arrival = memoryRef.current.get(nextKey)?.selection ?? emptySelection;
    arrivalRef.current = { key: nextKey, selection: arrival };
    activate(nextPath, arrival, options.library);
  };

  return {
    /** The current level's key. */
    key,
    /** Opens a nested level below the current one from `fromNodeId`. */
    open: (item: WorkflowEditorNavigationPathItem, fromNodeId: string, library?: TLibrary) =>
      go([...documentPath, item], { fromNodeId, ...(library ? { library } : {}) }),
    /** Makes `path` current (a tab's chain, for example), remembering the level it leaves. */
    goTo: (path: WorkflowEditorNavigationPathItem[]) => go(path),
    /** Returns to the ancestor at `index` (0 is the top-level document). */
    goToIndex: (index: number) => {
      if (index >= 0 && index < documentPath.length - 1) go(documentPath.slice(0, index + 1));
    },
    /** Returns to the parent level. */
    openParent: () => {
      if (documentPath.length > 1) go(documentPath.slice(0, -1));
    },
    /** Records the current level's viewport, as the canvas reports it. */
    rememberViewport: (viewport: WorkflowEditorViewport) => remember(key, { viewport }),
    /** The viewport last shown at the current level this session, if any. */
    rememberedViewport: () => memoryRef.current.get(key)?.viewport,
    /** The selection to restore on arriving at the current level, if navigation chose one. */
    arrivalSelection: () =>
      arrivalRef.current?.key === key ? arrivalRef.current.selection : undefined,
  };
}

/**
 * The document the canvas shows at the current level. A level whose viewport is not stored in a
 * document (an embedded view, or any level of a read-only editor) returns to the view it last
 * showed this session; a document level keeps its own stored viewport.
 */
export function useWorkflowEditorLevelDocument<
  TDocument extends { viewport?: WorkflowEditorViewport },
>(
  navigation: { key: string; rememberedViewport: () => WorkflowEditorViewport | undefined },
  document: TDocument,
  restoreViewport: boolean,
): TDocument {
  return useMemo(() => {
    const viewport = restoreViewport ? navigation.rememberedViewport() : undefined;
    return viewport ? { ...document, viewport } : document;
    // The remembered viewport is read when the level or its document changes, not on every pan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [document, navigation.key, restoreViewport]);
}

function selectionWithPrimaryNode(
  selection: WorkflowEditorSelectionState,
  nodeId: string,
): WorkflowEditorSelectionState {
  return selection.nodeIds.includes(nodeId)
    ? { ...selection, primary: { type: "node", id: nodeId } }
    : { nodeIds: [nodeId], edgeIds: [], primary: { type: "node", id: nodeId } };
}
