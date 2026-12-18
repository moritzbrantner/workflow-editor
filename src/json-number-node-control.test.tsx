import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import {
  WorkflowWorkbench,
  normalizeWorkflowEditorDocument,
  type WorkflowEditorDocument,
  type WorkflowWorkbenchDocumentChange,
} from "@moritzbrantner/workflow-editor";

// The on-canvas JSON number node uses the shared exact numeric control (#279, UI-008): typing stays
// a local draft, one Enter or blur is one document change (one undo step), Escape reverts, and an
// incomplete or invalid draft is never committed as 0 or NaN.

function numberDocument(value: number, minimized = false): WorkflowEditorDocument {
  return normalizeWorkflowEditorDocument({
    nodes: [
      {
        id: "count",
        label: "Count",
        kind: "json.number",
        category: "JSON",
        minimized,
        x: 0,
        y: 0,
        outputs: [{ id: "value", label: "Value", type: { kind: "number" } }],
        data: { value },
      },
    ],
    edges: [],
  }).document;
}

type Emission = { document: WorkflowEditorDocument; change?: WorkflowWorkbenchDocumentChange };
let emissions: Emission[] = [];

/** The workbench keeps its own history; the host can also replace the value externally. */
function Harness({
  value = 1,
  readOnly = false,
  minimized = false,
}: {
  value?: number;
  readOnly?: boolean;
  minimized?: boolean;
}) {
  const [document, setDocument] = useState(() => numberDocument(value, minimized));
  return (
    <>
      <WorkflowWorkbench
        document={document}
        readOnly={readOnly}
        onDocumentChange={(next, change) => {
          emissions.push({ document: next, ...(change ? { change } : {}) });
          setDocument(next);
        }}
      />
      <button type="button" onClick={() => setDocument(numberDocument(9))}>
        External change
      </button>
      <pre data-testid="document-json">{JSON.stringify(document)}</pre>
    </>
  );
}

function storedValue() {
  const document = JSON.parse(
    screen.getByTestId("document-json").textContent ?? "null",
  ) as WorkflowEditorDocument;
  return (document.nodes[0]?.data as { value?: unknown } | undefined)?.value;
}

const field = () => screen.getByLabelText("Count JSON value") as HTMLInputElement;

function type(text: string) {
  fireEvent.change(field(), { target: { value: text } });
}

function undo() {
  fireEvent.keyDown(window, { key: "z", ctrlKey: true });
}

afterEach(() => {
  cleanup();
  emissions = [];
});

describe("on-canvas JSON number node", () => {
  test("uses the shared numeric control and records one change per blur commit", () => {
    render(<Harness />);
    expect(field().getAttribute("role")).toBe("spinbutton");
    expect(field().closest("[data-slot='numeric-input']")).not.toBeNull();

    field().focus();
    type("4");
    type("42");
    expect(emissions).toHaveLength(0);
    expect(storedValue()).toBe(1);

    fireEvent.blur(field());
    expect(emissions).toHaveLength(1);
    expect(emissions[0]?.change).toBeUndefined();
    expect(storedValue()).toBe(42);
    expect(field().value).toBe("42");

    undo();
    expect(storedValue()).toBe(1);
    expect(field().value).toBe("1");
  });

  test("Enter commits and leaves the field; each committed edit is its own undo step", () => {
    render(<Harness />);
    field().focus();
    type("-2.5");
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(storedValue()).toBe(-2.5);
    expect(window.document.activeElement).not.toBe(field());

    field().focus();
    type("3");
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(storedValue()).toBe(3);
    expect(emissions).toHaveLength(2);

    undo();
    expect(storedValue()).toBe(-2.5);
    undo();
    expect(storedValue()).toBe(1);
  });

  test("Escape reverts the draft, keeps focus and records nothing", () => {
    render(<Harness />);
    field().focus();
    type("77");
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(field().value).toBe("1");
    expect(window.document.activeElement).toBe(field());

    fireEvent.blur(field());
    expect(emissions).toHaveLength(0);
    expect(storedValue()).toBe(1);
  });

  test("clearing and retyping commits only the retyped value; a cleared field reverts", () => {
    render(<Harness />);
    field().focus();
    type("");
    expect(field().value).toBe("");
    type("7");
    fireEvent.blur(field());
    expect(storedValue()).toBe(7);
    expect(emissions).toHaveLength(1);

    field().focus();
    type("");
    fireEvent.blur(field());
    expect(field().value).toBe("7");
    expect(storedValue()).toBe(7);
    expect(emissions).toHaveLength(1);
  });

  test.each([["-"], ["."], ["1e"], ["-."], ["abc"], ["1..2"]])(
    "an incomplete or invalid draft %j is kept while typing and reverts on blur",
    (text) => {
      render(<Harness value={5} />);
      field().focus();
      type(text);
      expect(field().value).toBe(text);
      fireEvent.blur(field());
      expect(field().value).toBe("5");
      expect(emissions).toHaveLength(0);
      expect(storedValue()).toBe(5);
    },
  );

  test("an incomplete decimal completes before commit; an unchanged value records nothing", () => {
    render(<Harness value={5} />);
    field().focus();
    type("0.");
    type("0.5");
    fireEvent.blur(field());
    expect(storedValue()).toBe(0.5);

    field().focus();
    type("0.50");
    fireEvent.blur(field());
    expect(emissions).toHaveLength(1);
  });

  test("an external change replaces the shown value", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "External change" }));
    expect(field().value).toBe("9");
  });

  test("is disabled when the workbench is read-only", () => {
    render(<Harness readOnly />);
    expect(field().disabled).toBe(true);
  });

  // A minimized node's width follows its value badge, so a live commit per keystroke resized it.
  test.each([[false], [true]])(
    "the node keeps its size while typing (minimized: %s)",
    async (minimized) => {
      render(<Harness minimized={minimized} />);
      const node = window.document.querySelector<HTMLElement>(
        "[data-slot='workflow-builder-node'][data-node-id='count']",
      );
      if (!node) throw new Error("the Count node is not rendered");
      const before = { width: node.style.width, height: node.style.height };
      expect(before.width).not.toBe("");

      field().focus();
      type("123456789012345");
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 40));
      });
      expect({ width: node.style.width, height: node.style.height }).toEqual(before);
    },
  );
});
