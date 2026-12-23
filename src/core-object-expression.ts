import type {
  WorkflowEditorObjectConstructorExpressionDiagnostic,
  WorkflowEditorObjectConstructorExpressionEntry,
} from "./core-types";

export function parseWorkflowEditorObjectConstructorExpression(
  expression: string,
): WorkflowEditorObjectConstructorExpressionEntry[] | null {
  if (validateWorkflowEditorObjectConstructorExpression(expression).length > 0) {
    return null;
  }

  const source = expression.trim();

  if (!source || source === "{}") {
    return [];
  }

  const body = source.startsWith("{") && source.endsWith("}") ? source.slice(1, -1).trim() : source;

  if (!body) {
    return [];
  }

  const entries = splitWorkflowEditorExpressionList(body);

  if (!entries) {
    return null;
  }

  return entries.flatMap((entry) => {
    if (!entry.trim()) {
      return [];
    }

    const separatorIndex = findWorkflowEditorTopLevelCharacter(entry, ":");

    if (separatorIndex === -1) {
      return [];
    }

    const rawKey = entry.slice(0, separatorIndex).trim();
    const sourceExpression = entry.slice(separatorIndex + 1).trim();
    const key = parseWorkflowEditorObjectConstructorExpressionKey(rawKey);

    if (!key || !sourceExpression) {
      return [];
    }

    return [{ key, sourceExpression }];
  });
}

export function validateWorkflowEditorObjectConstructorExpression(
  expression: string,
): WorkflowEditorObjectConstructorExpressionDiagnostic[] {
  const source = expression.trim();

  if (!source || source === "{}") {
    return [];
  }

  const startsWithObject = source.startsWith("{");
  const endsWithObject = source.endsWith("}");

  if (startsWithObject !== endsWithObject) {
    return [
      {
        code: "invalid-object-expression",
        message: "Object expressions must start and end with braces.",
      },
    ];
  }

  if (!isWorkflowEditorExpressionBalanced(source)) {
    return [
      {
        code: "unbalanced-expression",
        message: "Expression has unbalanced braces, brackets, parentheses, or quotes.",
      },
    ];
  }

  const body = startsWithObject ? source.slice(1, -1).trim() : source;

  if (!body) {
    return [];
  }

  const entries = splitWorkflowEditorExpressionList(body);

  if (!entries) {
    return [
      {
        code: "unbalanced-expression",
        message: "Expression has unbalanced braces, brackets, parentheses, or quotes.",
      },
    ];
  }

  const diagnostics: WorkflowEditorObjectConstructorExpressionDiagnostic[] = [];

  entries.forEach((entry, index) => {
    const trimmedEntry = entry.trim();

    if (!trimmedEntry) {
      return;
    }

    const separatorIndex = findWorkflowEditorTopLevelCharacter(entry, ":");

    if (separatorIndex === -1) {
      diagnostics.push({
        code: "invalid-property",
        index,
        message: "Object properties must use key: value syntax.",
      });
      return;
    }

    const rawKey = entry.slice(0, separatorIndex).trim();
    const sourceExpression = entry.slice(separatorIndex + 1).trim();
    const key = parseWorkflowEditorObjectConstructorExpressionKey(rawKey);

    if (!key) {
      diagnostics.push({
        code: "invalid-property-key",
        index,
        message: "Object property keys must be identifiers or quoted strings.",
      });
    }

    if (!sourceExpression) {
      diagnostics.push({
        code: "missing-property-value",
        index,
        message: "Object property values cannot be empty.",
      });
    }
  });

  return diagnostics;
}

function splitWorkflowEditorExpressionList(value: string) {
  const parts: string[] = [];
  let start = 0;

  for (let index = 0; index < value.length; index += 1) {
    if (value[index] !== ",") {
      continue;
    }

    if (isWorkflowEditorTopLevelCharacter(value, index)) {
      parts.push(value.slice(start, index));
      start = index + 1;
    }
  }

  if (!isWorkflowEditorExpressionBalanced(value)) {
    return null;
  }

  parts.push(value.slice(start));
  return parts;
}

function findWorkflowEditorTopLevelCharacter(value: string, character: string) {
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === character && isWorkflowEditorTopLevelCharacter(value, index)) {
      return index;
    }
  }

  return -1;
}

function isWorkflowEditorTopLevelCharacter(value: string, targetIndex: number) {
  let quote: string | null = null;
  let escaped = false;
  let depth = 0;

  for (let index = 0; index < targetIndex; index += 1) {
    const char = value[index]!;

    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === quote) {
        quote = null;
      }
      continue;
    }

    if (char === '"' || char === "'" || char === "`") {
      quote = char;
    } else if (char === "(" || char === "[" || char === "{") {
      depth += 1;
    } else if (char === ")" || char === "]" || char === "}") {
      depth -= 1;
    }
  }

  return !quote && depth === 0;
}

function isWorkflowEditorExpressionBalanced(value: string) {
  return isWorkflowEditorTopLevelCharacter(value, value.length);
}

function parseWorkflowEditorObjectConstructorExpressionKey(value: string) {
  if (!value) {
    return null;
  }

  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    try {
      return JSON.parse(value.startsWith("'") ? JSON.stringify(value.slice(1, -1)) : value);
    } catch {
      return null;
    }
  }

  return value;
}
