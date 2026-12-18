"use client";

import { useState } from "react";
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

export type CommitOnBlurNumberInputProps = Omit<
  ExactNumberInputProps,
  "value" | "onValueChange"
> & {
  /** The authoritative value; an external change replaces any draft. */
  value: number | null | undefined;
  /**
   * Receives one completed edit (Enter or blur) that changed the value: an accepted number, or
   * `null` when a `clearable` field was left empty. Never called while typing, for an unchanged
   * value, or for an incomplete, invalid or out-of-range draft, which reverts instead.
   */
  onCommit: (value: number | null) => void;
};

/**
 * An `ExactNumberInput` that keeps typing local and commits once per completed edit, for controls
 * that write straight to the document (canvas node faces, inline port fields): one Enter or blur
 * is one history entry, and node geometry derived from the value stays put while typing. Escape
 * reverts the draft to the authoritative value and keeps focus.
 */
export function CommitOnBlurNumberInput({
  value,
  onCommit,
  clearable = false,
  onKeyDown,
  onBlur,
  ...props
}: CommitOnBlurNumberInputProps) {
  const current = typeof value === "number" && Number.isFinite(value) ? value : null;
  const [draft, setDraft] = useState(current);
  const [base, setBase] = useState(current);

  if (!Object.is(base, current)) {
    setBase(current);
    setDraft(current);
  }

  return (
    <ExactNumberInput
      {...props}
      value={draft}
      onValueChange={setDraft}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented) return;
        if (event.key === "Escape") {
          // A revert only: the canvas must not also treat this Escape as clearing its selection.
          event.stopPropagation();
          setDraft(current);
        }
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
      onBlur={(event) => {
        // The field text, not just the draft: an incomplete draft (`-`, `1e`) or a refused one
        // leaves the last accepted draft behind, and must revert rather than commit it.
        const text = event.currentTarget.value.trim();
        if (text && draft !== null && Number(text) === draft) {
          if (!Object.is(draft, current)) onCommit(draft);
        } else if (!text && clearable && current !== null) {
          onCommit(null);
        }
        setDraft(current);
        onBlur?.(event);
      }}
    />
  );
}
