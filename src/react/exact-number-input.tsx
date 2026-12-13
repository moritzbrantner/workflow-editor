"use client";

import { NumericInput, type NumericInputProps } from "@moritzbrantner/ui";

export type ExactNumberInputProps = Omit<
  NumericInputProps,
  "value" | "defaultValue" | "onValueChange"
> & {
  /** The authoritative value; `null`/`undefined` (or a non-finite number) shows an empty field. */
  value: number | null | undefined;
  /**
   * Receives accepted values only: never an incomplete, invalid, out-of-range or non-finite draft,
   * and `null` only for an explicit clear of a `clearable` field.
   */
  onValueChange: (value: number | null) => void;
  /** An explicit whole-number domain: fractional values are refused, never committed. */
  integer?: boolean;
  /**
   * An optional value: clearing the field is a complete edit that commits `null`. Otherwise an
   * empty draft is incomplete and reverts to the authoritative value on Enter, blur or Escape.
   */
  clearable?: boolean;
};

/**
 * Thin adapter over the shared `NumericInput` (UI-008), which owns parsing, drafts, Enter/blur
 * commits, Escape revert, stepping and bounds. It only adds what the shared control cannot express
 * yet (moritzbrantner/ui#154): whole-number domains and clearing an optional value.
 */
export function ExactNumberInput({
  value,
  onValueChange,
  integer = false,
  clearable = false,
  step,
  smallStep,
  disabled,
  readOnly,
  onInput,
  ...props
}: ExactNumberInputProps) {
  const currentValue = typeof value === "number" && Number.isFinite(value) ? value : null;

  return (
    <NumericInput
      {...props}
      value={currentValue}
      step={step}
      // The shared default fine step is a tenth of `step`, which a whole-number domain refuses.
      smallStep={smallStep ?? (integer ? (step ?? 1) : undefined)}
      disabled={disabled}
      readOnly={readOnly}
      onValueChange={(nextValue) => {
        if (integer && !Number.isInteger(nextValue)) return;
        onValueChange(nextValue);
      }}
      // `NumericInput` owns `onChange` and keeps an empty draft uncommitted; the input event
      // still reaches this handler, so an optional field can commit its clear.
      onInput={(event) => {
        onInput?.(event);
        if (
          clearable &&
          !disabled &&
          !readOnly &&
          currentValue !== null &&
          event.currentTarget.value.trim() === ""
        ) {
          onValueChange(null);
        }
      }}
    />
  );
}
