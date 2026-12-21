import { expect, it } from "vitest";
import { walkReferenceClosure } from "./reference-closure";

it("walks deep libraries once and retains the closing site", () => {
  const count = 20_000;
  let visits = 0;
  const cycles = walkReferenceClosure("0", 0, function* (_, index) {
    visits++;
    const target = index + 1 === count ? index - 1 : index + 1;
    yield { key: String(target), target, site: index };
  });
  expect(visits).toBe(count);
  expect(cycles).toEqual([{ cycle: ["19998", "19999", "19998"], site: 19999 }]);
});

it("agrees with transitive closure on every three-document graph with absent, open or bounded references", () => {
  // All three documents are reachable via bounded references from a fourth root.
  for (let mask = 0; mask < 3 ** 9; mask++) {
    const edges = Array.from({ length: 9 }, (_, i) => Math.floor(mask / 3 ** i) % 3);
    const reach = edges.map((edge) => edge === 1);
    for (let via = 0; via < 3; via++) {
      for (let i = 0; i < 9; i++) {
        reach[i] ||= reach[i - (i % 3) + via]! && reach[3 * via + (i % 3)]!;
      }
    }
    const cycles = walkReferenceClosure("root", -1, function* (_, from) {
      for (let to = 0; to < 3; to++) {
        const site = 3 * from + to;
        const edge = from === -1 ? 2 : edges[site];
        if (edge) yield { key: String(to), target: to, site, maxDepth: edge === 2 ? 1 : undefined };
      }
    });
    const recursive = reach[0] || reach[4] || reach[8];
    if (recursive !== cycles.length > 0) throw new Error(`Cycle check disagrees for graph ${mask}`);
  }
});
