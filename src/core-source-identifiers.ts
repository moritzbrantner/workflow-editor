import { safeWorkflowEditorId } from "./core-ids";

export function normalizeObjectPropertyKey(value: unknown) {
  const text = String(value ?? "").trim();
  const words = text.match(/[A-Z]?[a-z]+|[A-Z]+(?![a-z])|[0-9]+/g) ?? [];

  if (words.length === 0) {
    return "property";
  }

  const [first = "property", ...rest] = words;
  const normalized = `${first.toLowerCase()}${rest
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}`)
    .join("")}`;

  return /^[A-Za-z_$]/.test(normalized) ? normalized : `property${normalized}`;
}

const workflowEditorReservedSourceIdentifiers = new Set([
  "any",
  "as",
  "async",
  "await",
  "boolean",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "debugger",
  "declare",
  "default",
  "delete",
  "do",
  "else",
  "enum",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "from",
  "function",
  "get",
  "if",
  "implements",
  "import",
  "in",
  "infer",
  "instanceof",
  "interface",
  "is",
  "keyof",
  "let",
  "module",
  "namespace",
  "never",
  "new",
  "null",
  "number",
  "object",
  "of",
  "package",
  "private",
  "protected",
  "public",
  "readonly",
  "require",
  "return",
  "set",
  "static",
  "string",
  "super",
  "switch",
  "symbol",
  "this",
  "throw",
  "true",
  "try",
  "type",
  "typeof",
  "undefined",
  "unknown",
  "var",
  "void",
  "while",
  "with",
  "yield",
]);

export function normalizeWorkflowEditorSourceIdentifier(value: unknown, fallback: string) {
  const text = String(value ?? "").trim();
  const fallbackIdentifier = normalizeObjectPropertyKey(fallback || "jsonValue");

  if (isWorkflowEditorSafeSourceIdentifier(text)) {
    return text;
  }

  const candidate = text ? normalizeObjectPropertyKey(text) : fallbackIdentifier;

  if (isWorkflowEditorSafeSourceIdentifier(candidate)) {
    return candidate;
  }

  if (isWorkflowEditorSafeSourceIdentifier(fallbackIdentifier)) {
    return fallbackIdentifier;
  }

  return `${fallbackIdentifier}Value`;
}

function isWorkflowEditorSafeSourceIdentifier(value: string) {
  return (
    /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(value) && !workflowEditorReservedSourceIdentifiers.has(value)
  );
}

export function createUniqueWorkflowEditorSourceIdentifier(
  value: unknown,
  fallback: string,
  usedSourceNames: ReadonlySet<string>,
) {
  const base = normalizeWorkflowEditorSourceIdentifier(value, fallback);
  let candidate = base;
  let index = 2;

  while (usedSourceNames.has(candidate)) {
    candidate = `${base}${index}`;
    index += 1;
  }

  return candidate;
}

export function createUniqueObjectPropertyKey(
  value: unknown,
  usedPropertyKeys: ReadonlySet<string>,
) {
  const base = normalizeObjectPropertyKey(value);
  let candidate = base;
  let index = 2;

  while (usedPropertyKeys.has(candidate)) {
    candidate = `${base}${index}`;
    index += 1;
  }

  return candidate;
}

export function workflowEditorPortIdBase(portId: string | undefined, fallback: string) {
  const explicitPortId = portId?.trim();
  return explicitPortId || safeWorkflowEditorId(fallback || "port");
}

export function formatWorkflowEditorObjectPropertyKey(key: string) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
}

export function formatWorkflowEditorObjectPropertyAccess(key: string) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
}

export function isGenericWorkflowEditorPortKey(key: string) {
  return ["in", "input", "out", "output", "value"].includes(key);
}
