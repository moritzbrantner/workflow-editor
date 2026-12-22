import { bench, describe } from "vitest";

import type { WorkflowEditorDocument } from "./core";
import {
  createLocalStorageWorkflowEditorStorage,
  createWorkflowEditorEntry,
  createWorkflowEditorLibrary,
  createWorkflowEditorVersion,
  saveWorkflowEditorLibrary,
  upsertWorkflowEditorEntry,
} from "./persistence";

// What `WorkflowEditor` does for every document change, including each frame of a node drag:
// replace the active entry, then autosave. 10 documents of 60 nodes with 5 saved versions each.
function createDocument(seed: number): WorkflowEditorDocument {
  return {
    nodes: Array.from({ length: 60 }, (_, index) => ({
      id: `n${index}`,
      label: `Node ${index}`,
      kind: "task",
      x: index * 10 + seed,
      y: 0,
      inputs: [{ id: "in", label: "In", type: { kind: "any" } }],
      outputs: [{ id: "out", label: "Out", type: { kind: "any" } }],
      data: { config: { retries: 1, url: `https://example.com/${index}` } },
    })),
    edges: Array.from({ length: 59 }, (_, index) => ({
      id: `e${index}`,
      sourceNodeId: `n${index}`,
      sourcePortId: "out",
      targetNodeId: `n${index + 1}`,
      targetPortId: "in",
    })),
  };
}

const values = new Map<string, string>();
Object.assign(globalThis, {
  window: {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  },
});

let library = createWorkflowEditorLibrary({
  documents: Array.from({ length: 10 }, (_, document) => {
    let entry = createWorkflowEditorEntry({ id: `w${document}`, document: createDocument(0) });
    for (let version = 0; version < 5; version += 1) entry = createWorkflowEditorVersion(entry);
    return entry;
  }),
});
const storage = createLocalStorageWorkflowEditorStorage();
let frame = 0;

const editActiveEntry = () => {
  frame += 1;
  library = upsertWorkflowEditorEntry(library, {
    ...library.documents[0]!,
    document: createDocument(frame),
  });
};

describe("workflow library", () => {
  bench("replace the active document", editActiveEntry);

  bench("replace the active document and autosave", async () => {
    editActiveEntry();
    await saveWorkflowEditorLibrary(storage, library);
  });
});
