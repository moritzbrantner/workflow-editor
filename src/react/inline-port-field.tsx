import { Checkbox, SelectDropdown, cn } from "@moritzbrantner/ui";
import {
  isWorkflowEditorInspectorFieldVisible,
  readWorkflowEditorFieldValue,
  validateWorkflowEditorFieldValue,
  writeWorkflowEditorFieldPath,
  type WorkflowEditorInspectorFieldDefinition,
} from "../core-inspector-fields";
import type { WorkflowEditorNode } from "../core-types";
import { CommitOnBlurNumberInput } from "./exact-number-input";

/**
 * A host-designated primary field in its port row (#259). It reads and writes the same value,
 * constraints and validation as the inspector field, and each commit is one document change.
 */
export function InlinePortField<T extends Record<string, unknown>>({
  field,
  node,
  port,
  readOnly,
  onCommit,
}: {
  field: WorkflowEditorInspectorFieldDefinition;
  node: WorkflowEditorNode<T>;
  /** The row's port; the field covers its label and type, so the hint names them. */
  port?: { label: string; typeLabel?: string; direction: "input" | "output" };
  readOnly: boolean;
  onCommit: (data: T) => void;
}) {
  const value = readWorkflowEditorFieldValue(field, node.data);
  const label = `${node.label} · ${field.label}`;
  const disabled = readOnly || Boolean(field.readOnly);
  // A stored value the field refuses (an import, a host write or a changed template) stays as it
  // is and is flagged here as in the inspector; the next valid edit replaces it.
  const diagnostic = validateWorkflowEditorFieldValue(field, value)[0];
  const invalid = diagnostic ? true : undefined;
  const commit = (next: unknown) => {
    if (disabled || Object.is(value, next) || validateWorkflowEditorFieldValue(field, next).length)
      return;
    onCommit(writeWorkflowEditorFieldPath<T>(node.data, field.path, next));
  };
  return (
    <div
      data-slot="workflow-inline-field"
      data-invalid={invalid}
      className="flex min-w-0 items-center gap-1"
      title={[
        field.label,
        port
          ? `${port.label} ${port.direction}${port.typeLabel ? ` (${port.typeLabel})` : ""}`
          : undefined,
        field.description,
        diagnostic,
      ]
        .filter(Boolean)
        .join(" — ")}
    >
      <span className={cn("min-w-0 truncate text-xs font-medium", invalid && "text-destructive")}>
        {field.label}
      </span>
      {field.kind === "boolean" ? (
        <Checkbox
          className="ml-auto"
          aria-label={label}
          aria-invalid={invalid}
          disabled={disabled}
          checked={value === true}
          onCheckedChange={(next) => commit(next === true)}
        />
      ) : field.kind === "select" ? (
        <SelectDropdown
          size="sm"
          className="min-h-0 min-w-0 flex-1 px-1 py-0 text-xs data-[size=sm]:h-6"
          aria-label={label}
          aria-invalid={invalid}
          disabled={disabled}
          value={String(value ?? "")}
          options={[...(field.options ?? [])]}
          onValueChange={commit}
        />
      ) : (
        <span className={cn("ml-auto shrink-0", field.unit ? "w-[4.25rem]" : "w-14")}>
          {/* Typing stays local: one Enter or blur is one history entry. */}
          <CommitOnBlurNumberInput
            className="h-6 w-full min-w-0"
            inputClassName="min-w-0 px-1 text-xs"
            aria-label={label}
            aria-invalid={invalid}
            disabled={disabled}
            min={field.min}
            max={field.max}
            step={field.step}
            unit={field.unit}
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
