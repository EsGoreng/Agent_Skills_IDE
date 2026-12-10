"use client";

import React from "react";
import {
  Folder,
  FolderGit2,
  FolderPlus,
  Import,
  Pencil,
  RefreshCw,
  Settings,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { cn } from "@/lib/utils";
import type { ProjectSummary } from "@/types/vsp";

interface ProjectSidebarProps {
  projects: ProjectSummary[];
  activeProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  onOpenCreate: () => void;
  onOpenExisting: () => void;
  onOpenImport: () => void;
  onRenameProject: (project: ProjectSummary) => void;
  onOpenSettings: (project: ProjectSummary) => void;
  onReindexProject: (project: ProjectSummary) => void;
  onRequestDelete: (project: ProjectSummary) => void;
}

const WORKSPACE_DIRS = [
  { name: ".vsp/config.yaml", role: "Settings" },
  { name: "skills/", role: "Skills" },
  { name: "pipelines/", role: "Pipelines" },
  { name: "scripts/", role: "Scripts" },
  { name: "references/", role: "References" },
  { name: "workspace/executions/", role: "Runs" },
];

export function ProjectSidebar({
  projects,
  activeProjectId,
  onSelectProject,
  onOpenCreate,
  onOpenExisting,
  onOpenImport,
  onRenameProject,
  onOpenSettings,
  onReindexProject,
  onRequestDelete,
}: ProjectSidebarProps) {
  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-border bg-sidebar">
      <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
        <span className="text-xs font-medium text-muted-foreground">Projects</span>
        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="New project"
            onClick={onOpenCreate}
          >
            <FolderPlus aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Open project folder"
            onClick={onOpenExisting}
          >
            <FolderGit2 aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Import portable project"
            onClick={onOpenImport}
          >
            <Import aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {projects.length === 0 ? (
          <Empty className="border border-dashed border-border p-4">
            <EmptyHeader>
              <EmptyTitle className="text-xs">No projects</EmptyTitle>
              <EmptyDescription className="text-xs">
                Create a project or import an existing workspace folder.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col gap-1">
            {projects.map((project) => {
              const selected = project.id === activeProjectId;
              return (
                <li key={project.id}>
                  <div
                    className={cn(
                      "rounded-md border px-2.5 py-2 transition-colors",
                      selected
                        ? "border-primary/60 bg-secondary"
                        : "border-transparent hover:border-border hover:bg-muted/60",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectProject(project.id)}
                      aria-current={selected ? "true" : undefined}
                      className="flex w-full flex-col gap-0.5 text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            "truncate text-xs font-medium",
                            selected ? "text-primary" : "text-foreground",
                          )}
                        >
                          {project.name}
                        </span>
                        <Badge variant="secondary" className="h-4 px-1.5 text-[11px]">
                          {project.skill_count}
                        </Badge>
                      </div>
                      <span className="truncate font-mono text-xs text-muted-foreground">
                        {project.root_path}
                      </span>
                    </button>

                    {selected ? (
                      <div className="mt-2 flex items-center gap-1 border-t border-border pt-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Rename ${project.name}`}
                          onClick={() => onRenameProject(project)}
                        >
                          <Pencil aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Settings for ${project.name}`}
                          onClick={() => onOpenSettings(project)}
                        >
                          <Settings aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Re-index ${project.name}`}
                          onClick={() => onReindexProject(project)}
                        >
                          <RefreshCw aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Remove ${project.name}`}
                          onClick={() => onRequestDelete(project)}
                          className="ml-auto text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 aria-hidden="true" />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {activeProject ? (
        <div className="border-t border-border bg-background/70 p-3">
          <div className="mb-2 text-xs font-medium text-muted-foreground">Workspace Layout</div>
          <ul className="flex flex-col gap-1">
            {WORKSPACE_DIRS.map((dir) => (
              <li key={dir.name} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-mono text-foreground">
                  <Folder className="size-3 text-muted-foreground" aria-hidden="true" />
                  {dir.name}
                </span>
                <span className="text-muted-foreground">{dir.role}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </aside>
  );
}
