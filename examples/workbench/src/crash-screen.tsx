import { Component, type ReactNode } from "react";

import { Button } from "@moritzbrantner/ui";

/** Says so when the workbench cannot render, instead of leaving an empty page. */
export class CrashScreen extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <main className="studio grid min-h-dvh place-content-center gap-3 bg-background p-6 font-sans text-foreground">
        <h1 className="text-lg font-semibold">The editor stopped working</h1>
        <p className="max-w-prose text-sm text-muted-foreground">
          Your saved workflows are still in this browser. Reload the page to go on.
        </p>
        <p className="max-w-prose font-mono text-xs [overflow-wrap:anywhere]">{error.message}</p>
        <Button
          type="button"
          size="sm"
          className="justify-self-start"
          onClick={() => window.location.reload()}
        >
          Reload
        </Button>
      </main>
    );
  }
}
