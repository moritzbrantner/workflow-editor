import { Badge, Button, Input, Textarea } from "@moritzbrantner/ui";
import { SearchField } from "@moritzbrantner/ui/data";
import { useState } from "react";
import {
  createWorkflowEditorNodeTemplateRegistry,
  type WorkflowEditorNodeTemplate,
  type WorkflowEditorTypeDefinition,
} from "../core";
import { createWorkflowEditorTypeResolver } from "../core-type-resolver";
import { workflowEditorPortTypeSource } from "../core-type-source";
import {
  WorkflowEditorComposedNodesPanel,
  WorkflowEditorCurrentNodeTypesPanel,
  WorkflowEditorCurrentNodesPanel,
} from "../react";
import type { WorkflowEditorController } from "./editor-types";
import { NativeWorkflowTypes } from "./native-types";
import { WorkflowEditorBooleanSetting, WorkflowEditorSettingsPanel } from "./settings-panels";

export function WorkflowEditorTypesPanel<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>({
  controller,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
}) {
  const [search, setSearch] = useState("");
  const [selectedName, setSelectedName] = useState<string | null>(
    controller.catalog.typeDefinitions[0]?.name ?? null,
  );
  const filtered = controller.catalog.typeDefinitions.filter((definition) =>
    definition.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const selected =
    controller.catalog.typeDefinitions.find((definition) => definition.name === selectedName) ??
    filtered[0] ??
    null;
  const updatePortTypeColors = (colors: Readonly<Record<string, string>>) => {
    controller.catalog.actions.updateBuiltInSetting("portTypeColors", colors);
  };

  return (
    <section className="grid gap-3 rounded-md border border-border bg-card p-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">Types</h2>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!controller.catalog.writable.typeDefinitions}
          onClick={controller.catalog.actions.createTypeDefinition}
        >
          Create
        </Button>
      </div>
      <NativeWorkflowTypes
        key={`${controller.activeEntry?.id}:${controller.activeDocument.typeDeclarations ?? ""}`}
        document={controller.activeDocument}
        definitions={controller.catalog.typeDefinitions}
        selectedNodeId={controller.selection.nodeIds[0]}
        readOnly={controller.readOnly}
        portTypeColors={controller.settings.editor.portTypeColors}
        onPortTypeColorsChange={
          controller.catalog.writable.settings ? updatePortTypeColors : undefined
        }
        onChange={controller.actions.updateActiveDocument}
      />
      <SearchField
        value={search}
        onValueChange={setSearch}
        placeholder="Search types"
        clearLabel="Clear type search"
        inputProps={{ "aria-label": "Search types" }}
      />
      <div className="grid gap-2">
        {filtered.map((definition) => (
          <Button
            key={definition.name}
            type="button"
            size="sm"
            variant={definition.name === selected?.name ? "secondary" : "ghost"}
            className="justify-start"
            onClick={() => setSelectedName(definition.name)}
          >
            {definition.name}
          </Button>
        ))}
      </div>
      {selected ? (
        <WorkflowEditorTypeDefinitionForm
          key={selected.name}
          controller={controller}
          definition={selected}
        />
      ) : (
        <div className="rounded-md border border-dashed p-3 text-muted-foreground">No types</div>
      )}
    </section>
  );
}

export function WorkflowEditorNodeTemplatesPanel<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>({
  controller,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
}) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(
    controller.catalog.nodeTemplates[0]?.id ?? null,
  );
  const categories = Array.from(
    new Set(controller.catalog.nodeTemplates.flatMap((template) => template.category ?? [])),
  ).filter(Boolean);
  const query = search.trim().toLowerCase();
  const filtered = controller.catalog.nodeTemplates.filter((template) => {
    const text = [
      template.id,
      template.label,
      template.kind,
      template.category,
      template.description,
    ]
      .filter((value): value is string => typeof value === "string")
      .join("\n")
      .toLowerCase();
    return (!query || text.includes(query)) && (!category || template.category === category);
  });
  const selected =
    controller.catalog.nodeTemplates.find((template) => template.id === selectedId) ??
    filtered[0] ??
    null;

  return (
    <section className="grid gap-3 rounded-md border border-border bg-card p-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">Node templates</h2>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!controller.catalog.writable.nodeTemplates}
          onClick={controller.catalog.actions.createNodeTemplate}
        >
          Create
        </Button>
      </div>
      <SearchField
        value={search}
        onValueChange={setSearch}
        placeholder="Search templates"
        clearLabel="Clear template search"
        inputProps={{ "aria-label": "Search templates" }}
      />
      <select
        aria-label="Template category"
        className="h-9 rounded-md border border-input bg-background px-2 text-sm"
        value={category}
        onChange={(event) => setCategory(event.target.value)}
      >
        <option value="">All categories</option>
        {categories.map((candidate) => (
          <option key={candidate} value={candidate}>
            {candidate}
          </option>
        ))}
      </select>
      <div className="grid gap-2">
        {filtered.map((template) => (
          <Button
            key={template.id}
            type="button"
            size="sm"
            variant={template.id === selected?.id ? "secondary" : "ghost"}
            className="justify-start"
            onClick={() => setSelectedId(template.id)}
          >
            {template.label}
            {controller.catalog.nodeTemplateRegistry.getEntry(template)?.valid === false ? (
              <Badge variant="outline" className="ml-auto text-destructive">
                Invalid
              </Badge>
            ) : null}
          </Button>
        ))}
      </div>
      {selected && controller.catalog.nodeTemplateRegistry.getEntry(selected)?.valid === false ? (
        <ul
          aria-label="Template problems"
          className="list-disc rounded-md border border-destructive/40 bg-destructive/5 py-1.5 pl-6 pr-2 text-xs text-destructive"
        >
          {controller.catalog.nodeTemplateRegistry
            .getEntry(selected)!
            .diagnostics.map((diagnostic) => (
              <li key={`${diagnostic.code}:${diagnostic.path}`}>{diagnostic.message}</li>
            ))}
        </ul>
      ) : null}
      {selected ? (
        <WorkflowEditorNodeTemplateForm
          key={selected.id}
          controller={controller}
          template={selected}
        />
      ) : (
        <div className="rounded-md border border-dashed p-3 text-muted-foreground">
          No node templates
        </div>
      )}
    </section>
  );
}

export function WorkflowEditorOverviewPanel<
  TNodeData extends Record<string, unknown> = Record<string, unknown>,
  TEdgeData extends Record<string, unknown> = Record<string, unknown>,
  TTemplateData = TNodeData,
  TAppSettings extends Record<string, unknown> = Record<string, unknown>,
>({
  controller,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
}) {
  return (
    <section className="grid gap-4 rounded-md border border-border bg-card p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{controller.activeDocument.nodes.length} nodes</Badge>
        <Badge variant="outline">{controller.activeDocument.edges.length} edges</Badge>
        <Badge variant="outline">{controller.catalog.typeDefinitions.length} types</Badge>
        <Badge variant="outline">{controller.catalog.nodeTemplates.length} templates</Badge>
      </div>
      <WorkflowEditorSettingsPanel controller={controller} />
      <WorkflowEditorTypesPanel controller={controller} />
      <WorkflowEditorNodeTemplatesPanel controller={controller} />
      {controller.workbench ? (
        <>
          <WorkflowEditorCurrentNodesPanel controller={controller.workbench} />
          <WorkflowEditorCurrentNodeTypesPanel controller={controller.workbench} />
          <WorkflowEditorComposedNodesPanel controller={controller.workbench} />
        </>
      ) : null}
    </section>
  );
}

function WorkflowEditorTypeDefinitionForm<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
  TAppSettings extends Record<string, unknown>,
>({
  controller,
  definition,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
  definition: WorkflowEditorTypeDefinition;
}) {
  const [name, setName] = useState(definition.name);
  const [extendsDraft, setExtendsDraft] = useState((definition.extends ?? []).join(", "));
  const [typeDraft, setTypeDraft] = useState(workflowEditorPortTypeSource(definition.type));
  const [error, setError] = useState("");
  const disabled = !controller.catalog.writable.typeDefinitions;

  const commit = () => {
    const next: WorkflowEditorTypeDefinition = {
      name: name.trim(),
      type: { kind: "typescript", source: typeDraft },
      ...(extendsDraft.trim()
        ? {
            extends: extendsDraft
              .split(",")
              .map((value) => value.trim())
              .filter(Boolean),
          }
        : {}),
    };
    const validation = validateWorkflowEditorTypeDefinitionDraft(
      controller.catalog.typeDefinitions,
      definition.name,
      next,
    );
    if (validation) {
      setError(validation);
      return;
    }
    setError("");
    controller.catalog.actions.updateTypeDefinition(definition.name, next);
  };

  return (
    <div className="grid gap-3 rounded-md border border-border p-3">
      <Input
        aria-label="Type name"
        value={name}
        disabled={disabled}
        onChange={(event) => setName(event.target.value)}
      />
      <Input
        aria-label="Extended types"
        value={extendsDraft}
        disabled={disabled}
        placeholder="BaseType, OtherType"
        onChange={(event) => setExtendsDraft(event.target.value)}
      />
      <Textarea
        aria-label="TypeScript type"
        className="min-h-32 font-mono text-xs"
        value={typeDraft}
        disabled={disabled}
        onChange={(event) => setTypeDraft(event.target.value)}
      />
      {error ? <div className="text-xs text-destructive">{error}</div> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={commit}>
          Save
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => controller.catalog.actions.duplicateTypeDefinition(definition.name)}
        >
          Duplicate
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => controller.catalog.actions.deleteTypeDefinition(definition.name)}
        >
          Delete
        </Button>
      </div>
    </div>
  );
}

function WorkflowEditorNodeTemplateForm<
  TNodeData extends Record<string, unknown>,
  TEdgeData extends Record<string, unknown>,
  TTemplateData,
  TAppSettings extends Record<string, unknown>,
>({
  controller,
  template,
}: {
  controller: WorkflowEditorController<TNodeData, TEdgeData, TTemplateData, TAppSettings>;
  template: WorkflowEditorNodeTemplate<TTemplateData>;
}) {
  const [id, setId] = useState(template.id);
  const [label, setLabel] = useState(template.label);
  const [kind, setKind] = useState(template.kind ?? "");
  const [category, setCategory] = useState(template.category ?? "");
  const [description, setDescription] = useState(template.description ?? "");
  const [tags, setTags] = useState((template.tags ?? []).join(", "));
  const [minimized, setMinimized] = useState(template.minimized === true);
  const [inputsDraft, setInputsDraft] = useState(
    formatWorkflowEditorJsonDraft(template.inputs ?? []),
  );
  const [outputsDraft, setOutputsDraft] = useState(
    formatWorkflowEditorJsonDraft(template.outputs ?? []),
  );
  const [dataDraft, setDataDraft] = useState(formatWorkflowEditorJsonDraft(template.data ?? null));
  const [compositionDraft, setCompositionDraft] = useState(
    formatWorkflowEditorJsonDraft(template.composition ?? null),
  );
  const [error, setError] = useState("");
  const disabled = !controller.catalog.writable.nodeTemplates;

  const commit = () => {
    const inputs = parseWorkflowEditorJsonDraft(inputsDraft, "inputs");
    const outputs = parseWorkflowEditorJsonDraft(outputsDraft, "outputs");
    const data = parseWorkflowEditorJsonDraft(dataDraft, "data");
    const composition = parseWorkflowEditorJsonDraft(compositionDraft, "composition");
    const invalid = [inputs, outputs, data, composition].find((result) => !result.ok);
    if (invalid && !invalid.ok) {
      setError(invalid.message);
      return;
    }
    if (!inputs.ok || !outputs.ok || !data.ok || !composition.ok) {
      return;
    }
    const next: WorkflowEditorNodeTemplate<TTemplateData> = {
      ...template,
      id: id.trim(),
      label: label.trim(),
      ...(kind.trim() ? { kind: kind.trim() } : { kind: undefined }),
      ...(category.trim() ? { category: category.trim() } : { category: undefined }),
      ...(description.trim() ? { description: description.trim() } : { description: undefined }),
      ...(tags.trim()
        ? {
            tags: tags
              .split(",")
              .map((value) => value.trim())
              .filter(Boolean),
          }
        : { tags: undefined }),
      minimized,
      inputs: inputs.value as WorkflowEditorNodeTemplate<TTemplateData>["inputs"],
      outputs: outputs.value as WorkflowEditorNodeTemplate<TTemplateData>["outputs"],
      data: data.value === null ? undefined : (data.value as TTemplateData),
      composition:
        composition.value === null
          ? undefined
          : (composition.value as WorkflowEditorNodeTemplate<TTemplateData>["composition"]),
    };
    const index = controller.catalog.nodeTemplates.indexOf(template);
    const candidates = controller.catalog.nodeTemplates.map((candidate, candidateIndex) =>
      candidateIndex === index ? next : candidate,
    );
    const registry = createWorkflowEditorNodeTemplateRegistry(candidates, {
      typeDefinitions: controller.catalog.typeDefinitions,
    });
    const validation =
      registry.getEntry(next)?.diagnostics[0]?.message ??
      registry.diagnostics.find(
        (diagnostic) =>
          diagnostic.code === "duplicate-template-id" && diagnostic.templateId === next.id,
      )?.message ??
      "";
    if (validation) {
      setError(validation);
      return;
    }
    setError("");
    controller.catalog.actions.updateNodeTemplate(template.id, next);
  };

  return (
    <div className="grid gap-3 rounded-md border border-border p-3">
      <Input
        aria-label="Template id"
        value={id}
        disabled={disabled}
        onChange={(event) => setId(event.target.value)}
      />
      <Input
        aria-label="Template label"
        value={label}
        disabled={disabled}
        onChange={(event) => setLabel(event.target.value)}
      />
      <Input
        aria-label="Template kind"
        value={kind}
        disabled={disabled}
        onChange={(event) => setKind(event.target.value)}
      />
      <Input
        aria-label="Template category"
        value={category}
        disabled={disabled}
        onChange={(event) => setCategory(event.target.value)}
      />
      <Input
        aria-label="Template description"
        value={description}
        disabled={disabled}
        onChange={(event) => setDescription(event.target.value)}
      />
      <Input
        aria-label="Template tags"
        value={tags}
        disabled={disabled}
        onChange={(event) => setTags(event.target.value)}
      />
      <WorkflowEditorBooleanSetting
        label="Template minimized"
        checked={minimized}
        disabled={disabled}
        onChange={setMinimized}
      />
      <WorkflowEditorJsonDraftArea
        label="Template inputs JSON"
        value={inputsDraft}
        disabled={disabled}
        onChange={setInputsDraft}
      />
      <WorkflowEditorJsonDraftArea
        label="Template outputs JSON"
        value={outputsDraft}
        disabled={disabled}
        onChange={setOutputsDraft}
      />
      <WorkflowEditorJsonDraftArea
        label="Template data JSON"
        value={dataDraft}
        disabled={disabled}
        onChange={setDataDraft}
      />
      <WorkflowEditorJsonDraftArea
        label="Template composition JSON"
        value={compositionDraft}
        disabled={disabled}
        onChange={setCompositionDraft}
      />
      {error ? <div className="text-xs text-destructive">{error}</div> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={commit}>
          Save
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => controller.catalog.actions.duplicateNodeTemplate(template.id)}
        >
          Duplicate
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => controller.catalog.actions.deleteNodeTemplate(template.id)}
        >
          Delete
        </Button>
        {controller.workbench ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={controller.workbench.readOnly}
            onClick={() => controller.workbench?.actions.addTemplateNode(template)}
          >
            Add to document
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function WorkflowEditorJsonDraftArea({
  disabled,
  label,
  onChange,
  value,
}: {
  disabled?: boolean;
  label: string;
  onChange: (value: string) => void;
  value: string;
}) {
  return (
    <label className="grid gap-1.5">
      <span className="text-xs font-medium">{label}</span>
      <Textarea
        aria-label={label}
        className="min-h-24 font-mono text-xs"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function formatWorkflowEditorJsonDraft(value: unknown) {
  return JSON.stringify(value, null, 2);
}

function parseWorkflowEditorJsonDraft(
  value: string,
  label: string,
): { ok: true; value: unknown } | { ok: false; message: string } {
  try {
    return { ok: true, value: JSON.parse(value) };
  } catch (error) {
    return {
      ok: false,
      message: `Invalid JSON in ${label}: ${
        error instanceof Error ? error.message : "Unable to parse value"
      }`,
    };
  }
}

function validateWorkflowEditorTypeDefinitionDraft(
  definitions: readonly WorkflowEditorTypeDefinition[],
  originalName: string,
  next: WorkflowEditorTypeDefinition,
) {
  if (!next.name) {
    return "Type name is required";
  }

  if (
    definitions.some(
      (definition) => definition.name !== originalName && definition.name === next.name,
    )
  ) {
    return `Duplicate type name: ${next.name}`;
  }

  const availableNames = new Set(definitions.map((definition) => definition.name));
  for (const extendedName of next.extends ?? []) {
    if (!availableNames.has(extendedName)) {
      return `Missing extended type: ${extendedName}`;
    }
  }

  const errors = createWorkflowEditorTypeResolver(
    definitions.map((definition) => (definition.name === originalName ? next : definition)),
  ).findResolutionErrors({ kind: "any" });
  return errors[0] ?? "";
}
