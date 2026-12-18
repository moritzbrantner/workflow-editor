import { Checkbox, SelectDropdown } from "@moritzbrantner/ui";
import {
  isWorkflowEditorInspectorFieldVisible,
  readWorkflowEditorFieldValue,
  validateWorkflowEditorFieldValue,
  writeWorkflowEditorFieldPath,
  type WorkflowEditorInspectorFieldDefinition,
} from "../core-inspector-fields";
import type { WorkflowEditorNode } from "../core-types";
import { CommitOnBlurNumberInput } from "./exact-number-input";

export function InlinePortField<T extends Record<string, unknown>>({
  field,
  node,
  readOnly,
  onCommit,
}: {
  field: WorkflowEditorInspectorFieldDefinition;
  node: WorkflowEditorNode<T>;
  readOnly: boolean;
  onCommit: (data: T) => void;
}) {
  const value = readWorkflowEditorFieldValue(field, node.data);
  const label = `${node.label} · ${field.label}`;
  const disabled = readOnly || Boolean(field.readOnly);
  const commit = (next: unknown) => {
    if (disabled || Object.is(value, next) || validateWorkflowEditorFieldValue(field, next).length)
      return;
    onCommit(writeWorkflowEditorFieldPath<T>(node.data, field.path, next));
  };
  return (
    <div
      data-slot="workflow-inline-field"
      className="flex min-w-0 items-center gap-1"
      title={[field.label, field.description].filter(Boolean).join(" — ")}
    >
      <span className="min-w-0 truncate text-xs font-medium">{field.label}</span>
      {field.kind === "boolean" ? (
        <Checkbox
          className="ml-auto"
          aria-label={label}
          disabled={disabled}
          checked={value === true}
          onCheckedChange={(next) => commit(next === true)}
        />
      ) : field.kind === "select" ? (
        <SelectDropdown
          size="sm"
          className="min-h-0 min-w-0 flex-1 px-1 py-0 text-xs data-[size=sm]:h-6"
          aria-label={label}
          disabled={disabled}
          value={String(value ?? "")}
          options={[...(field.options ?? [])]}
          onValueChange={commit}
        />
      ) : (
        <span className="ml-auto w-14 shrink-0">
          {/* Typing stays local: one Enter or blur is one history entry. */}
          <CommitOnBlurNumberInput
            className="h-6 w-full min-w-0"
            inputClassName="min-w-0 px-1 text-xs"
            aria-label={label}
            disabled={disabled}
            min={field.min}
            max={field.max}
            integer={field.integer}
            clearable={!field.required}
            value={typeof value === "number" ? value : null}
            onCommit={(next) => commit(next ?? undefined)}
          />
        </span>
      )}
    </div>
  );
}

export function inlinePortField(
  fields: readonly WorkflowEditorInspectorFieldDefinition[],
  direction: "input" | "output",
  id: string,
  data: unknown,
) {
  return fields.find(
    (field) =>
      field.inlinePort?.direction === direction &&
      field.inlinePort.id === id &&
      (field.kind === "number" || field.kind === "boolean" || field.kind === "select") &&
      isWorkflowEditorInspectorFieldVisible(field, data),
  );
}
