import { ArrowUpIcon } from "lucide-react";

import { formatEditorShortcutLabel } from "@moenarch/editor-core/hotkeys";
import {
  Badge,
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Button,
} from "@moritzbrantner/ui";

import type { WorkflowEditorDocumentPathCrumb } from "./document-navigation";

/** The keyboard path back to the parent level (#257), handled by the workbench canvas. */
const openParentShortcut = "Alt+ArrowUp";

/**
 * The hierarchy trail of composed and nested workflows (#257): "↑" returns to the parent, each
 * ancestor crumb returns directly to its level, and the current level states who owns what it
 * shows (a shared workflow document, an embedded body, a read-only composition).
 */
export function WorkflowEditorDocumentBreadcrumbs({
  crumbs,
  parentTitle,
  onOpenParent,
  onSelect,
}: {
  crumbs: readonly WorkflowEditorDocumentPathCrumb[];
  /** The parent level's title, which names the "↑" button. */
  parentTitle: string;
  onOpenParent: () => void;
  onSelect: (index: number) => void;
}) {
  if (crumbs.length < 2) return null;
  const current = crumbs.at(-1)!;
  return (
    <Breadcrumb
      aria-label="Workflow hierarchy"
      data-slot="workflow-document-breadcrumbs"
      className="flex min-w-0 max-w-full items-center gap-1 max-sm:order-first max-sm:max-w-none max-sm:shrink-0"
    >
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="shrink-0 px-2 pointer-coarse:min-h-10"
        aria-label={`Open parent workflow: ${parentTitle}`}
        aria-keyshortcuts={openParentShortcut}
        title={`Open parent workflow: ${parentTitle} (${formatEditorShortcutLabel(openParentShortcut)})`}
        onClick={onOpenParent}
      >
        <ArrowUpIcon aria-hidden="true" />
      </Button>
      <BreadcrumbList className="min-w-0 flex-nowrap gap-0.5 overflow-x-auto">
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          return [
            index > 0 ? <BreadcrumbSeparator key={`separator-${crumb.index}`} /> : null,
            <BreadcrumbItem key={`crumb-${crumb.index}`} className="min-w-0 shrink">
              {last ? (
                <BreadcrumbPage
                  className="min-h-8 min-w-0 max-w-56 truncate px-1 font-medium pointer-coarse:min-h-10"
                  title={crumb.description}
                  data-crumb-kind={crumb.kind}
                >
                  {crumb.label}
                </BreadcrumbPage>
              ) : (
                <BreadcrumbLink asChild>
                  <button
                    type="button"
                    className="min-h-8 min-w-0 max-w-40 truncate rounded-md px-1 disabled:cursor-not-allowed disabled:opacity-60 pointer-coarse:min-h-10"
                    title={crumb.description}
                    disabled={crumb.missing}
                    data-crumb-kind={crumb.kind}
                    onClick={() => onSelect(crumb.index)}
                  >
                    {crumb.label}
                  </button>
                </BreadcrumbLink>
              )}
            </BreadcrumbItem>,
          ];
        })}
      </BreadcrumbList>
      {current.badge ? (
        <Badge
          variant="outline"
          className="shrink-0 whitespace-nowrap"
          title={current.description}
          data-slot="workflow-document-ownership"
        >
          {current.badge}
        </Badge>
      ) : null}
      <span className="sr-only" data-slot="workflow-document-level-description">
        {current.description}
      </span>
    </Breadcrumb>
  );
}
