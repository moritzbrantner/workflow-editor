import { useEffect, useRef, type ReactNode } from "react";

import { formatEditorShortcutLabel } from "@moenarch/editor-core/hotkeys";
import { Button, cn } from "@moritzbrantner/ui";
import { XIcon } from "lucide-react";

const repositoryUrl = "https://github.com/moritzbrantner/workflow-editor";
const introStorageKey = "moritzbrantner.workflow-editor.examples.intro-dismissed.v1";

const linkClassName = "font-semibold text-primary underline underline-offset-2";

const introButtonClassName =
  "h-11 shrink-0 font-semibold outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:h-8";

export function loadIntroDismissed() {
  try {
    return window.localStorage.getItem(introStorageKey) === "1";
  } catch {
    return false;
  }
}

export function saveIntroDismissed() {
  try {
    window.localStorage.setItem(introStorageKey, "1");
  } catch {
    // The line stays closed for this visit.
  }
}

/** One line for a first visit: what this page is and what to try. Closing it is remembered. */
export function IntroLine({
  onOpenGuide,
  onDismiss,
}: {
  onOpenGuide: () => void;
  onDismiss: () => void;
}) {
  return (
    <section
      aria-label="About this page"
      // A wide window has room for it inside the document bar, so the canvas keeps its share (#250).
      // Open workflow tabs need that room; a visitor with tabs has found the way around.
      className="flex min-w-0 items-center gap-2 bg-secondary pl-3 text-xs text-secondary-foreground xl:absolute xl:top-2 xl:right-64 xl:z-10 xl:max-w-[calc(100%-36rem)] xl:rounded-md xl:in-has-data-[slot=workflow-document-tabs]:hidden"
    >
      <p className="min-w-0 flex-1 sm:hidden">
        Example app of a node graph editor for React. The guide shows what to try.
      </p>
      <p className="min-w-0 flex-1 truncate max-sm:hidden">
        Example app of the{" "}
        <a className={linkClassName} href={repositoryUrl}>
          workflow-editor
        </a>{" "}
        package for React. Add a node, connect two ports, then press Compile workflow.
      </p>
      <button type="button" className={cn(introButtonClassName, "px-2")} onClick={onOpenGuide}>
        Open guide
      </button>
      <button
        type="button"
        className={cn(introButtonClassName, "grid w-11 place-items-center sm:w-8")}
        aria-label="Close this line"
        onClick={onDismiss}
      >
        <XIcon aria-hidden="true" className="size-4" />
      </button>
    </section>
  );
}

function Facts({ rows }: { rows: ReadonlyArray<readonly [term: string, text: ReactNode]> }) {
  return (
    <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-[10rem_minmax(0,1fr)]">
      {rows.map(([term, text]) => (
        <div key={term} className="contents">
          <dt className="font-medium">{term}</dt>
          <dd className="text-muted-foreground max-sm:mb-1">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

const canvasRows = [
  ["Move the view", "Drag the empty canvas. The wheel moves sideways, Shift+wheel up and down."],
  [
    "Zoom",
    `${formatEditorShortcutLabel("Ctrl")} + wheel, a trackpad pinch, or the − and + buttons above the canvas.`,
  ],
  [
    "See everything",
    `Press the button with two arrows above the canvas (Fit view), or ${formatEditorShortcutLabel("Mod+0")}.`,
  ],
  ["Select", "Click a node. Shift+click adds another. Shift+drag on the canvas draws a box."],
  ["Add a node", "Click or drag one from the list, or double-click the empty canvas."],
  [
    "Connect",
    `Drag from a port on the right of one node to a port on the left of another. On the keyboard, focus a port and press ${formatEditorShortcutLabel("Shift+F10")} for a list of targets.`,
  ],
  [
    "Delete",
    `Select a node or a connection and press ${formatEditorShortcutLabel("Delete")}. Undo is ${formatEditorShortcutLabel("Mod+Z")}.`,
  ],
] as const;

const commandRows = [
  [
    "Compile workflow",
    "Checks the workflow and shows the description a workflow runner would receive, or the problems it found.",
  ],
  [
    "Test",
    "Opens the test section in the panel on the right. A test needs a connected workflow runner, and the public page has none.",
  ],
  ["Types", "Shows the TypeScript types of the ports and their colors. You can edit the types."],
  [
    "Saved",
    "Your edits are stored in this browser as you make them and are still here after a reload.",
  ],
] as const;

export function GuidePanel({ onClose }: { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);

  // Take focus on open and give it back to the control that opened the guide.
  useEffect(() => {
    const opener = document.activeElement;
    closeRef.current?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  return (
    <section
      aria-label="Guide"
      // Above the mobile workbench sheets and dock, like the preferences panel.
      className="fixed top-14 right-3 z-[20100] grid max-h-[calc(100dvh-4.5rem)] w-[min(40rem,calc(100vw-1.5rem))] grid-cols-[minmax(0,1fr)] content-start gap-4 overflow-auto rounded-md border border-border bg-popover p-4 text-sm text-popover-foreground shadow-lg"
      onKeyDown={(event) => {
        // Keys pressed in the guide never edit the canvas behind it.
        event.stopPropagation();
        if (event.key === "Escape") onClose();
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-base font-semibold">Guide</h2>
        <Button
          ref={closeRef}
          type="button"
          size="sm"
          variant="outline"
          aria-label="Close guide"
          onClick={onClose}
        >
          Close
        </Button>
      </div>
      <p>
        This is the example app of <strong>@moritzbrantner/workflow-editor</strong>, a package for
        adding a workflow editor to a React app. You draw and check a workflow here. The public page
        has no workflow runner, so nothing is run. Your edits stay in this browser.
      </p>
      <section aria-labelledby="guide-try" className="grid gap-2">
        <h3 id="guide-try" className="font-semibold">
          Try this first
        </h3>
        <ol className="grid list-decimal gap-1.5 pl-5 text-muted-foreground">
          <li>
            Drag from <strong>Rows</strong> on the Sales CSV node to <strong>Records</strong> on
            Validate records. The editor refuses, because the amounts are still text at that point.
          </li>
          <li>
            Select a node to see and edit its settings in the panel on the right. On a phone, use{" "}
            <strong>Info</strong>.
          </li>
          <li>
            Press <strong>Compile workflow</strong> to check the result. On a phone it is under{" "}
            <strong>Actions</strong>.
          </li>
          <li>
            Click the workflow name at the top left to open another example. The same menu has{" "}
            <strong>Reset examples</strong>, which undoes all your changes.
          </li>
        </ol>
      </section>
      <section aria-labelledby="guide-canvas" className="grid gap-2">
        <h3 id="guide-canvas" className="font-semibold">
          Canvas
        </h3>
        <Facts rows={canvasRows} />
      </section>
      <section aria-labelledby="guide-commands" className="grid gap-2">
        <h3 id="guide-commands" className="font-semibold">
          What the commands do
        </h3>
        <Facts rows={commandRows} />
      </section>
      <p className="flex flex-wrap gap-x-4 gap-y-2">
        <a className={linkClassName} href={repositoryUrl}>
          Source code
        </a>
        <a className={linkClassName} href={`${repositoryUrl}#readme`}>
          How to use the package
        </a>
        <a className={linkClassName} href={`${repositoryUrl}/blob/main/docs/node-editing.md`}>
          All editing gestures
        </a>
        <a className={linkClassName} href={`${repositoryUrl}/blob/main/docs/reference-examples.md`}>
          About the examples
        </a>
      </p>
    </section>
  );
}
