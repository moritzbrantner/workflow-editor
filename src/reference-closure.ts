import { isWorkflowEditorReferenceDepth } from "./core-workflow-references";

type Reference<Target, Site> = {
  key: string;
  target: Target;
  maxDepth?: number;
  site: Site;
};

/**
 * Visit each reachable definition once in reference order, including targets behind bounds.
 * Then check only edges without a valid bound. A bounded route to a shared target must never
 * mark that target safe for a second, unbounded route. Keep the closing site for diagnostics.
 */
export function walkReferenceClosure<Target, Site>(
  rootKey: string,
  root: Target,
  references: (key: string, target: Target) => Generator<Reference<Target, Site>>,
) {
  type Edge = { key: string; site: Site };
  const graph = new Map<string, Edge[]>();
  function enter(key: string, target: Target) {
    const edges: Edge[] = [];
    graph.set(key, edges);
    return { edges, sites: references(key, target) };
  }

  const pending = [enter(rootKey, root)];
  while (pending.length) {
    const current = pending[pending.length - 1]!;
    const next = current.sites.next();
    if (next.done) {
      pending.pop();
      continue;
    }
    const { key, target, maxDepth, site } = next.value;
    if (!isWorkflowEditorReferenceDepth(maxDepth)) current.edges.push({ key, site });
    if (!graph.has(key)) pending.push(enter(key, target));
  }

  // Removing bounded edges can disconnect the graph. Start again at each unseen component.
  const cycles: { cycle: string[]; site: Site }[] = [];
  const visited = new Set<string>();
  const active = new Map<string, number>();
  const path: { key: string; edges: Iterator<Edge> }[] = [];
  function descend(key: string) {
    visited.add(key);
    active.set(key, path.length);
    path.push({ key, edges: graph.get(key)!.values() });
  }
  for (const key of graph.keys()) {
    if (visited.has(key)) continue;
    descend(key);
    while (path.length) {
      const current = path[path.length - 1]!;
      const next = current.edges.next();
      if (next.done) {
        active.delete(current.key);
        path.pop();
        continue;
      }
      const edge = next.value;
      const start = active.get(edge.key);
      if (start !== undefined) {
        const cycle = path.slice(start).map((step) => step.key);
        cycle.push(edge.key);
        cycles.push({ cycle, site: edge.site });
      } else if (!visited.has(edge.key)) {
        descend(edge.key);
      }
    }
  }
  return cycles;
}
