import {
  compileWorkflowEditorDocument,
  WorkflowEditorCompileError,
  type CompiledWorkflow,
} from "@moritzbrantner/workflow-editor/compiler";
import {
  createWorkflowEditorLibraryReferenceResolver,
  type WorkflowEditorDocument,
  type WorkflowEditorLibrary,
  type WorkflowEditorNodeTemplate,
} from "@moritzbrantner/workflow-editor";

import { typeDefinitions, type ExampleNodeData, type ExampleDocument } from "./node-templates";

export type CompilationResult =
  | { ok: true; compiled: CompiledWorkflow; summary: string }
  | { ok: false; problems: string[] };

/** Compiles a document of `library`; the panel, activation and test runs all compile this way. */
export function compileExampleDocument(
  document: WorkflowEditorDocument,
  library: WorkflowEditorLibrary,
  catalog: readonly WorkflowEditorNodeTemplate<ExampleNodeData>[],
) {
  return compileWorkflowEditorDocument(document, {
    typeDefinitions,
    resolveWorkflowReference: createWorkflowEditorLibraryReferenceResolver(library),
    // Linked shared templates (#65) resolve through the catalog; composed nodes are inlined.
    nodeTemplates: catalog as readonly WorkflowEditorNodeTemplate<unknown>[],
    compositions: "expand",
  });
}

/** Compiles the authored document; Pages has no runner, so nothing is executed. */
export function compileExample(
  document: ExampleDocument,
  library: WorkflowEditorLibrary,
  catalog: readonly WorkflowEditorNodeTemplate<ExampleNodeData>[],
): CompilationResult {
  try {
    const compiled = compileExampleDocument(document as WorkflowEditorDocument, library, catalog);
    const iterations = compiled.nodes.flatMap((node) => ("iteration" in node ? [node] : []));
    const loops = iterations.map(({ iteration }) => {
      const measured = iteration.body.outputs.measurements?.map(({ id }) => id).join(", ");
      return `max ${iteration.maxIterations}, ${iteration.stop.kind === "body-output" ? "stops when converged" : "stops only at the limit"}${measured ? `, measures ${measured}` : ""}`;
    });
    const detail = loops.length
      ? `${loops.length} bounded iteration${loops.length === 1 ? "" : "s"} (${loops.join("; ")})`
      : `${compiled.nodes.length} nodes`;
    return {
      ok: true,
      compiled,
      summary: `Compiled contract v${compiled.version} · ${detail} · not executed`,
    };
  } catch (error) {
    if (error instanceof WorkflowEditorCompileError) {
      return {
        ok: false,
        problems: error.diagnostics.map(
          (diagnostic) => `${diagnostic.code} — ${diagnostic.message}`,
        ),
      };
    }
    return { ok: false, problems: [error instanceof Error ? error.message : String(error)] };
  }
}
