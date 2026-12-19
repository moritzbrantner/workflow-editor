"use client";

import * as React from "react";
import { CheckIcon, RotateCcwIcon } from "lucide-react";

import {
  Badge,
  Button,
  Checkbox,
  EditorInspector,
  EditorInspectorContent,
  EditorInspectorFooter,
  EditorInspectorHeader,
  Input,
  PropertyRow,
  PropertySection,
  SelectDropdown,
  Slider,
  Textarea,
  cn,
} from "@moritzbrantner/ui";

import { ExactNumberInput } from "./exact-number-input";

type InspectorFieldValue = string | number | boolean | string[] | null | undefined;

type InspectorFieldOption = {
  label: string;
  value: string | number | boolean;
};

type InspectorFieldDefinition = {
  id: string;
  label: string;
  type:
    | "text"
    | "number"
    | "slider"
    | "boolean"
    | "select"
    | "textarea"
    | "code"
    | "color"
    | "className"
    | "custom";
  description?: string;
  min?: number;
  max?: number;
  step?: number;
  /** Number fields: an explicit whole-number domain (fractional values are never committed). */
  integer?: boolean;
  /** Number fields: an optional value; clearing the field commits an empty draft (""). */
  clearable?: boolean;
  /** Number and slider fields: the unit shown beside the exact value. */
  unit?: string;
  placeholder?: string;
  readOnly?: boolean;
  options?: InspectorFieldOption[];
  value?: InspectorFieldValue;
  render?: (
    value: InspectorFieldValue,
    onChange: (value: InspectorFieldValue) => void,
  ) => React.ReactNode;
};

type InspectorPanelSectionData = {
  id: string;
  title: string;
  description?: string;
  defaultOpen?: boolean;
  fields: InspectorFieldDefinition[];
};

type InspectorPanelProps = Omit<React.ComponentProps<"section">, "onChange" | "title"> & {
  title?: React.ReactNode;
  description?: React.ReactNode;
  sections?: InspectorPanelSectionData[];
  fields?: InspectorFieldDefinition[];
  values?: Record<string, InspectorFieldValue>;
  defaultValues?: Record<string, InspectorFieldValue>;
  readOnly?: boolean;
  validationMessages?: Record<string, React.ReactNode>;
  onValuesChange?: (values: Record<string, InspectorFieldValue>, dirty: boolean) => void;
  onApply?: (values: Record<string, InspectorFieldValue>) => void;
  onReset?: () => void;
};

export type InspectorPanelHeaderProps = Omit<React.ComponentProps<"header">, "title"> & {
  title?: React.ReactNode;
  description?: React.ReactNode;
  dirty?: boolean;
};

export type InspectorPanelSectionProps = Omit<React.ComponentProps<"section">, "title"> & {
  title: React.ReactNode;
  description?: React.ReactNode;
  defaultOpen?: boolean;
};

export type InspectorFieldProps = React.ComponentProps<"div"> & {
  field: InspectorFieldDefinition;
  value?: InspectorFieldValue;
  readOnly?: boolean;
  validationMessage?: React.ReactNode;
  onValueChange?: (value: InspectorFieldValue) => void;
};

export type InspectorFieldGroupProps = React.ComponentProps<"div">;

export type InspectorActionsProps = React.ComponentProps<"footer"> & {
  dirty?: boolean;
  readOnly?: boolean;
  onApply?: () => void;
  onReset?: () => void;
};

function InspectorPanel({
  title = "Inspector",
  description,
  sections,
  fields,
  values,
  defaultValues,
  readOnly = false,
  validationMessages,
  onValuesChange,
  onApply,
  onReset,
  className,
  ...props
}: InspectorPanelProps) {
  const normalizedSections = React.useMemo(
    () =>
      sections?.length
        ? sections
        : [
            {
              id: "properties",
              title: "Properties",
              defaultOpen: true,
              fields: fields ?? [],
            },
          ],
    [fields, sections],
  );
  const initialValues = React.useMemo(
    () => ({
      ...collectInspectorFieldValues(normalizedSections),
      ...defaultValues,
    }),
    [defaultValues, normalizedSections],
  );
  // Keep only local edits. Inline commits, undo and host updates must replace stale
  // values without discarding unrelated drafts in the same inspector.
  const [drafts, setDrafts] = React.useState<
    Record<string, { base: InspectorFieldValue; value: InspectorFieldValue }>
  >({});
  const currentValues = values ?? { ...initialValues };
  if (!values) {
    for (const [id, draft] of Object.entries(drafts)) {
      if (JSON.stringify(initialValues[id]) === JSON.stringify(draft.base))
        currentValues[id] = draft.value;
    }
  }
  const dirty = !areInspectorValuesEqual(currentValues, initialValues);
  React.useEffect(() => {
    setDrafts((previous) => {
      const stale = Object.keys(previous).filter(
        (id) => JSON.stringify(previous[id]!.base) !== JSON.stringify(initialValues[id]),
      );
      if (!stale.length) return previous;
      const next = { ...previous };
      for (const id of stale) delete next[id];
      return next;
    });
  }, [initialValues]);

  const commitValue = (fieldId: string, value: InspectorFieldValue) => {
    const nextValues = { ...currentValues, [fieldId]: value };
    setDrafts((previous) => ({ ...previous, [fieldId]: { base: initialValues[fieldId], value } }));
    onValuesChange?.(nextValues, !areInspectorValuesEqual(nextValues, initialValues));
  };

  const resetValues = () => {
    setDrafts({});
    onValuesChange?.(initialValues, false);
    onReset?.();
  };

  return (
    <EditorInspector
      data-read-only={readOnly ? "true" : undefined}
      className={cn("h-auto rounded-md border border-border/70", className)}
      {...props}
    >
      <InspectorPanelHeader title={title} description={description} dirty={dirty} />
      <EditorInspectorContent className="overflow-visible py-0">
        {normalizedSections.map((section) => (
          <InspectorPanelSection
            key={section.id}
            title={section.title}
            description={section.description}
            defaultOpen={section.defaultOpen ?? true}
          >
            <InspectorFieldGroup>
              {section.fields.map((field) => (
                <InspectorField
                  key={field.id}
                  field={field}
                  value={currentValues[field.id]}
                  readOnly={readOnly}
                  validationMessage={validationMessages?.[field.id]}
                  onValueChange={(value) => commitValue(field.id, value)}
                />
              ))}
            </InspectorFieldGroup>
          </InspectorPanelSection>
        ))}
      </EditorInspectorContent>
      <InspectorActions
        dirty={dirty}
        readOnly={readOnly}
        onApply={() => onApply?.(currentValues)}
        onReset={resetValues}
      />
    </EditorInspector>
  );
}

function InspectorPanelHeader({ title, description, dirty, ...props }: InspectorPanelHeaderProps) {
  return (
    <EditorInspectorHeader
      title={title}
      description={description}
      actions={dirty ? <Badge variant="secondary">Unsaved</Badge> : undefined}
      {...props}
    />
  );
}

function InspectorPanelSection({
  title,
  description,
  defaultOpen = true,
  children,
  ...props
}: InspectorPanelSectionProps) {
  return (
    <PropertySection
      title={title}
      description={description}
      collapsible
      defaultOpen={defaultOpen}
      {...props}
    >
      {children}
    </PropertySection>
  );
}

/**
 * Single-line controls share one label column, so labels and exact fields line up down the
 * inspector (#250). Multi-line and composite editors keep their label above a full-width control.
 */
const alignedInspectorFieldTypes: ReadonlySet<InspectorFieldDefinition["type"]> = new Set([
  "text",
  "number",
  "select",
  "boolean",
]);

function InspectorFieldGroup({ className, ...props }: InspectorFieldGroupProps) {
  return (
    <div
      data-slot="inspector-field-group"
      // Any other child spans both columns, as in a single-column stack.
      className={cn(
        "grid grid-cols-[minmax(0,6rem)_minmax(0,1fr)] gap-x-3 gap-y-2.5 *:col-span-full",
        className,
      )}
      {...props}
    />
  );
}

function InspectorField({
  field,
  value,
  readOnly,
  validationMessage,
  onValueChange,
  className,
  ...props
}: InspectorFieldProps) {
  const disabled = readOnly || field.readOnly;
  const id = `inspector-${field.id}`;
  const descriptionId = field.description ? `${id}-description` : undefined;
  const validationId = validationMessage ? `${id}-validation` : undefined;
  const describedBy = [descriptionId, validationId].filter(Boolean).join(" ") || undefined;
  const aligned = alignedInspectorFieldTypes.has(field.type);

  return (
    <PropertyRow
      data-field-id={field.id}
      data-field-layout={aligned ? "aligned" : "stacked"}
      label={field.label}
      // Custom controls name themselves; the label still points at a control using the field id.
      htmlFor={id}
      description={field.description}
      descriptionId={descriptionId}
      validationMessage={validationMessage}
      validationId={validationId}
      orientation="vertical"
      className={cn(
        "col-span-full",
        // The label sits on the control's text baseline in the shared label column.
        aligned && "grid grid-cols-subgrid items-baseline gap-y-1",
        className,
      )}
      {...props}
    >
      <InspectorFieldEditor
        field={field}
        value={value}
        disabled={disabled}
        describedBy={describedBy}
        invalid={Boolean(validationMessage)}
        onValueChange={onValueChange}
      />
    </PropertyRow>
  );
}

function InspectorFieldEditor({
  field,
  value,
  disabled,
  describedBy,
  invalid,
  onValueChange,
}: {
  field: InspectorFieldDefinition;
  value?: InspectorFieldValue;
  disabled?: boolean;
  describedBy?: string;
  invalid?: boolean;
  onValueChange?: (value: InspectorFieldValue) => void;
}) {
  const id = `inspector-${field.id}`;
  const described = {
    "aria-describedby": describedBy,
    "aria-invalid": invalid ? true : undefined,
  } as const;

  if (field.type === "custom") {
    return <>{field.render?.(value, (nextValue) => !disabled && onValueChange?.(nextValue))}</>;
  }

  if (field.type === "boolean") {
    return (
      <label className="flex h-8 items-center gap-2 rounded-md border px-2 text-sm">
        <Checkbox
          id={id}
          {...described}
          checked={Boolean(value)}
          disabled={disabled}
          onCheckedChange={(checked) => onValueChange?.(checked === true)}
        />
        Enabled
      </label>
    );
  }

  if (field.type === "select") {
    return (
      <SelectDropdown
        id={id}
        aria-label={field.label}
        {...described}
        value={String(value ?? "")}
        disabled={disabled}
        onValueChange={(nextValue) => onValueChange?.(nextValue)}
        options={(field.options ?? []).map((option) => ({
          label: option.label,
          value: String(option.value),
        }))}
      />
    );
  }

  if (field.type === "slider") {
    const numericValue = readInspectorNumber(value);
    const min = field.min ?? 0;
    const max = field.max ?? 100;

    // The slider is the coarse control and the exact field owns drafts: both show one accepted
    // value, and a typed value is never quantized to the slider step (UI-008).
    return (
      <div className="flex items-center gap-3">
        <Slider
          id={`${id}-slider`}
          aria-label={field.label}
          {...described}
          value={[numericValue ?? min]}
          min={min}
          max={max}
          step={field.step ?? 1}
          disabled={disabled}
          onValueChange={(values) => {
            const nextValue = values[0];
            if (nextValue !== undefined && Number.isFinite(nextValue)) onValueChange?.(nextValue);
          }}
        />
        <ExactNumberInput
          id={id}
          aria-label={`${field.label} value`}
          {...described}
          value={numericValue}
          min={min}
          max={max}
          step={field.step}
          unit={field.unit}
          integer={field.integer}
          clearable={field.clearable}
          disabled={disabled}
          className="w-24 shrink-0"
          onValueChange={(nextValue) => onValueChange?.(nextValue ?? "")}
        />
      </div>
    );
  }

  if (field.type === "number") {
    return (
      <ExactNumberInput
        id={id}
        aria-label={field.label}
        {...described}
        value={readInspectorNumber(value)}
        min={field.min}
        max={field.max}
        step={field.step}
        unit={field.unit}
        integer={field.integer}
        clearable={field.clearable}
        disabled={disabled}
        placeholder={field.placeholder}
        onValueChange={(nextValue) => onValueChange?.(nextValue ?? "")}
      />
    );
  }

  if (field.type === "color") {
    return (
      <div className="flex items-center gap-2">
        <Input
          id={id}
          aria-label={field.label}
          {...described}
          type="color"
          value={String(value || "#000000")}
          disabled={disabled}
          className="h-8 w-12 shrink-0 p-1"
          onChange={(event) => onValueChange?.(event.currentTarget.value)}
        />
        <Input
          aria-label={`${field.label} color value`}
          value={String(value ?? "")}
          disabled={disabled}
          placeholder={field.placeholder ?? "#000000"}
          className="font-mono text-xs"
          onChange={(event) => onValueChange?.(event.currentTarget.value)}
        />
      </div>
    );
  }

  if (field.type === "textarea" || field.type === "code") {
    return (
      <Textarea
        id={id}
        aria-label={field.label}
        {...described}
        value={String(value ?? "")}
        disabled={disabled}
        placeholder={field.placeholder}
        className={cn(field.type === "code" && "font-mono text-xs")}
        onChange={(event) => onValueChange?.(event.currentTarget.value)}
      />
    );
  }

  if (field.type === "className") {
    return (
      <Textarea
        id={id}
        aria-label={field.label}
        {...described}
        value={String(value ?? "")}
        disabled={disabled}
        placeholder={field.placeholder ?? "rounded-md border-border/60"}
        className="min-h-20 font-mono text-xs"
        onChange={(event) => onValueChange?.(event.currentTarget.value)}
      />
    );
  }

  return (
    <Input
      id={id}
      aria-label={field.label}
      {...described}
      value={String(value ?? "")}
      disabled={disabled}
      placeholder={field.placeholder}
      onChange={(event) => onValueChange?.(event.currentTarget.value)}
    />
  );
}

function InspectorActions({
  dirty,
  readOnly,
  onApply,
  onReset,
  className,
  ...props
}: InspectorActionsProps) {
  return (
    <EditorInspectorFooter className={cn("sticky bottom-0 z-10 bg-card", className)} {...props}>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={readOnly || !dirty}
        onClick={onReset}
      >
        <RotateCcwIcon />
        Reset
      </Button>
      <Button type="button" size="sm" disabled={readOnly || !dirty} onClick={onApply}>
        <CheckIcon />
        Apply
      </Button>
    </EditorInspectorFooter>
  );
}

/** A finite number from a field value; empty drafts and anything else read as no value. */
function readInspectorNumber(value: InspectorFieldValue) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function collectInspectorFieldValues(sections: InspectorPanelSectionData[]) {
  return sections.reduce<Record<string, InspectorFieldValue>>((values, section) => {
    for (const field of section.fields) {
      values[field.id] = field.value;
    }
    return values;
  }, {});
}

function areInspectorValuesEqual(
  left: Record<string, InspectorFieldValue>,
  right: Record<string, InspectorFieldValue>,
) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export {
  InspectorActions,
  InspectorField,
  InspectorFieldGroup,
  InspectorPanel,
  InspectorPanelHeader,
  InspectorPanelSection,
};
export type {
  InspectorFieldDefinition,
  InspectorFieldOption,
  InspectorFieldValue,
  InspectorPanelProps,
  InspectorPanelSectionData,
};
