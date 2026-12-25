import { Button } from "@moritzbrantner/ui";

import { type CompilationResult } from "./compile-example";

export function CompilationPanel({
  result,
  onClose,
}: {
  result: CompilationResult;
  onClose: () => void;
}) {
  return (
    <section
      aria-label={result.ok ? "Compiled contract" : "Compilation failed"}
      // Above the mobile workbench sheets and dock, like the preferences panel.
      className="fixed top-14 right-3 z-[20100] grid max-h-[70vh] w-[min(30rem,calc(100vw-1.5rem))] gap-2 overflow-auto rounded-md border border-border bg-popover p-3 text-sm text-popover-foreground shadow-lg"
    >
      <div className="flex items-start justify-between gap-2">
        {result.ok ? (
          <strong className="[overflow-wrap:anywhere]">{result.summary}</strong>
        ) : (
          <strong>Compilation failed</strong>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label="Close compiled contract"
          onClick={onClose}
        >
          Close
        </Button>
      </div>
      <p className="text-muted-foreground">
        {result.ok
          ? "The workflow is valid. This is the description a workflow runner would receive."
          : "Fix these problems, then compile again."}
      </p>
      {result.ok ? (
        <pre className="max-h-[50vh] overflow-auto rounded-md bg-muted p-2 font-mono text-xs">
          {JSON.stringify(result.compiled, null, 2)}
        </pre>
      ) : (
        <ul role="alert" className="grid list-disc gap-1 pl-5 text-destructive">
          {result.problems.map((problem, index) => (
            <li key={`${index}:${problem}`} className="[overflow-wrap:anywhere]">
              {problem}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
