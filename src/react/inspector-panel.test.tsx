import { act, useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import {
  InspectorPanel,
  type InspectorFieldDefinition,
  type InspectorFieldValue,
} from "./inspector-panel";

beforeAll(() => {
  // The Radix slider measures its thumb.
  vi.stubGlobal(
    "ResizeObserver",
    class ResizeObserver {
      disconnect() {}
      observe() {}
      unobserve() {}
    },
  );
});
afterEach(cleanup);

// #249 (UI-008): number and slider fields edit through the shared exact NumericInput, so an empty,
// incomplete, invalid or out-of-range draft never reaches the inspector values, and Apply (the
// one document/history commit) never receives a spurious 0 or NaN.

function renderPanel(field: Partial<InspectorFieldDefinition>, readOnly = false) {
  const onValuesChange = vi.fn<(values: Record<string, InspectorFieldValue>) => void>();
  const onApply = vi.fn<(values: Record<string, InspectorFieldValue>) => void>();
  render(
    <InspectorPanel
      readOnly={readOnly}
      fields={[{ id: "amount", label: "Amount", type: "number", ...field }]}
      onValuesChange={(values) => onValuesChange(values)}
      onApply={onApply}
    />,
  );
  const committed = () => onValuesChange.mock.calls.map(([values]) => values.amount);
  return { onApply, committed };
}

function exactField(name = "Amount") {
  return screen.getByRole("spinbutton", { name }) as HTMLInputElement;
}

function type(input: HTMLInputElement, text: string) {
  // An input event, as typing produces; React also derives onChange from it.
  fireEvent.input(input, { target: { value: text } });
}

function expectNoSpuriousValues(values: InspectorFieldValue[]) {
  for (const value of values) {
    expect(typeof value === "number" ? Number.isFinite(value) : value).toBeTruthy();
  }
}

describe("InspectorPanel exact numeric fields (#249)", () => {
  test("clearing and retyping keeps the value until a new number is complete", () => {
    const { committed, onApply } = renderPanel({ value: 5 });
    const input = exactField();

    fireEvent.focus(input);
    type(input, "");
    expect(input.value).toBe("");
    expect(committed()).toEqual([]);
    type(input, "1");
    type(input, "12");
    fireEvent.blur(input);

    expect(committed()).toEqual([1, 12]);
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply).toHaveBeenCalledWith({ amount: 12 });
  });

  test("clearing a required field and leaving it reverts instead of committing 0", () => {
    const { committed } = renderPanel({ value: 5 });
    const input = exactField();

    fireEvent.focus(input);
    type(input, "");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("5");
    type(input, "");
    fireEvent.blur(input);

    expect(input.value).toBe("5");
    expect(committed()).toEqual([]);
  });

  test("an optional field commits a clear as an empty draft; retyping commits the new value", () => {
    const { committed, onApply } = renderPanel({ value: 5, clearable: true });
    const input = exactField();

    fireEvent.focus(input);
    type(input, "");
    expect(committed()).toEqual([""]);
    expect(input.value).toBe("");
    type(input, "-");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("");
    type(input, "3");
    fireEvent.blur(input);

    expect(committed()).toEqual(["", 3]);
    fireEvent.focus(input);
    type(input, "");
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply).toHaveBeenCalledWith({ amount: "" });
  });

  test("incomplete sign, decimal and exponent drafts are kept as text but never committed", () => {
    const { committed } = renderPanel({ value: 5 });
    const input = exactField();

    fireEvent.focus(input);
    for (const draft of ["-", "+", ".", "-.", "1e", "1e-"]) {
      type(input, draft);
      expect(input.value).toBe(draft);
    }
    expect(committed()).toEqual([]);

    type(input, "-");
    type(input, "-2");
    type(input, "-2.");
    type(input, "-2.5");
    fireEvent.blur(input);

    expect(committed()).toEqual([-2, -2.5]);
    expect(input.value).toBe("-2.5");
  });

  test("invalid and non-finite drafts are never committed and revert on blur", () => {
    const { committed } = renderPanel({ value: 5 });
    const input = exactField();

    fireEvent.focus(input);
    for (const draft of ["abc", "1,5", "NaN", "Infinity", "1e999", "--1"]) {
      type(input, draft);
      fireEvent.keyDown(input, { key: "Enter" });
      expect(input.value).toBe("5");
    }
    type(input, "abc");
    fireEvent.blur(input);

    expect(input.value).toBe("5");
    expect(committed()).toEqual([]);
  });

  test("out-of-range drafts are not committed while typing; Enter commits the nearest bound", () => {
    const { committed } = renderPanel({ value: 5, min: 0, max: 10 });
    const input = exactField();

    fireEvent.focus(input);
    type(input, "20");
    expect(committed()).toEqual([]);
    fireEvent.keyDown(input, { key: "Enter" });
    type(input, "-4");
    fireEvent.blur(input);

    expect(committed()).toEqual([10, 0]);
    expect(input.getAttribute("aria-valuemin")).toBe("0");
    expect(input.getAttribute("aria-valuemax")).toBe("10");
  });

  test("Escape reverts an uncommitted draft to the authoritative value", () => {
    const { committed } = renderPanel({ value: 5, min: 0, max: 10 });
    const input = exactField();

    fireEvent.focus(input);
    for (const draft of ["", "-", "abc", "20"]) {
      type(input, draft);
      fireEvent.keyDown(input, { key: "Escape" });
      expect(input.value).toBe("5");
    }
    fireEvent.blur(input);

    expect(committed()).toEqual([]);
  });

  test("negative and fractional values commit exactly, without step quantization", () => {
    const { committed, onApply } = renderPanel({ value: 5, step: 10 });
    const input = exactField();

    fireEvent.focus(input);
    type(input, "-3.75");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("-3.75");
    type(input, "0.125");
    fireEvent.blur(input);

    expect(committed()).toEqual([-3.75, 0.125]);
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply).toHaveBeenCalledWith({ amount: 0.125 });
  });

  test("whole-number fields refuse fractional values instead of committing them", () => {
    const { committed } = renderPanel({ value: 2, min: 1, step: 1, integer: true });
    const input = exactField();

    fireEvent.focus(input);
    type(input, "3");
    type(input, "3.");
    type(input, "3.5");
    fireEvent.blur(input);
    expect(input.value).toBe("3");
    fireEvent.keyDown(input, { key: "ArrowUp", altKey: true });

    expect(committed()).toEqual([3, 4]);
  });

  test("read-only inspectors and read-only fields disable the exact field", () => {
    const { committed } = renderPanel({ value: 5 }, true);
    const input = exactField();

    expect(input.disabled).toBe(true);
    type(input, "9");
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input.value).toBe("5");
    cleanup();

    renderPanel({ value: 5, readOnly: true });
    expect(exactField().disabled).toBe(true);
    expect(committed()).toEqual([]);
  });

  test("keeps the field's description and validation metadata", () => {
    render(
      <InspectorPanel
        fields={[{ id: "amount", label: "Amount", type: "number", value: 5, description: "Units" }]}
        validationMessages={{ amount: "Too many." }}
      />,
    );
    const input = exactField();

    expect(input.id).toBe("inspector-amount");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe(
      "inspector-amount-description inspector-amount-validation",
    );
    expect(input.getAttribute("aria-valuenow")).toBe("5");
  });

  test("an external value change replaces the field value and discards a stale draft", () => {
    let setExternal: (value: number) => void = () => {};
    function Host() {
      const [amount, setAmount] = useState<InspectorFieldValue>(5);
      setExternal = setAmount;
      return (
        <InspectorPanel
          fields={[{ id: "amount", label: "Amount", type: "number" }]}
          values={{ amount }}
          onValuesChange={(values) => setAmount(values.amount)}
        />
      );
    }
    render(<Host />);
    const input = exactField();

    fireEvent.focus(input);
    type(input, "-");
    expect(input.value).toBe("-");
    act(() => setExternal(42));

    expect(input.value).toBe("42");
    type(input, "42.5");
    act(() => setExternal(7));
    expect(input.value).toBe("7");
  });
});

describe("InspectorPanel slider fields (#249)", () => {
  function renderSlider(value: number) {
    const onValuesChange = vi.fn<(values: Record<string, InspectorFieldValue>) => void>();
    render(
      <InspectorPanel
        fields={[
          { id: "amount", label: "Amount", type: "slider", min: 0, max: 100, step: 5, value },
        ]}
        onValuesChange={(values) => onValuesChange(values)}
      />,
    );
    return {
      slider: screen.getByRole("slider", { name: "Amount handle" }),
      input: exactField("Amount value"),
      committed: () => onValuesChange.mock.calls.map(([values]) => values.amount),
    };
  }

  test("an exact value reaches the slider without being quantized to its step", () => {
    const { slider, input, committed } = renderSlider(20);

    fireEvent.focus(input);
    type(input, "");
    type(input, "37.25");
    fireEvent.blur(input);

    expect(committed()).toEqual([37.25]);
    expect(input.value).toBe("37.25");
    expect(slider.getAttribute("aria-valuenow")).toBe("37.25");
  });

  test("the slider's coarse value reaches the exact field as the same accepted value", () => {
    const { slider, input, committed } = renderSlider(20);

    fireEvent.keyDown(slider, { key: "ArrowRight" });

    expect(committed()).toEqual([25]);
    expect(input.value).toBe("25");
    expect(slider.getAttribute("aria-valuenow")).toBe("25");
  });

  test("an incomplete exact draft leaves the slider at the accepted value", () => {
    const { slider, input, committed } = renderSlider(20);

    fireEvent.focus(input);
    type(input, "");
    type(input, "-");
    type(input, "500");

    expect(committed()).toEqual([]);
    expect(slider.getAttribute("aria-valuenow")).toBe("20");
    expectNoSpuriousValues(committed());
  });
});
