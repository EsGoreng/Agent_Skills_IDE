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
  { name: ".vsp/config.yaml", role: "Project settings" },
  { name: "skills/", role: "SKILL.md packages" },
  { name: "pipelines/", role: "Workflow YAML" },
  { name: "scripts/", role: "Script node files" },
  { name: "references/", role: "Context docs" },
  { name: "workspace/executions/", role: "Logs & artifacts" },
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
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-[#252e3f] bg-[#11161f]">
      <div className="flex items-center justify-between border-b border-[#252e3f] px-3 py-2.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Projects
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenCreate}
            title="New Project"
            className="rounded p-1 text-slate-400 hover:bg-[#1b2230] hover:text-slate-100"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenExisting}
            title="Open Project Folder"
            className="rounded p-1 text-slate-400 hover:bg-[#1b2230] hover:text-slate-100"
          >
            <FolderGit2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenImport}
            title="Import Portable Project"
            className="rounded p-1 text-slate-400 hover:bg-[#1b2230] hover:text-slate-100"
          >
            <Import className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {projects.length === 0 ? (
          <div className="rounded border border-dashed border-[#252e3f] p-3 text-xs text-slate-400">
            No projects registered yet. Create a new project or import an existing folder.
          </div>
        ) : (
          <ul className="space-y-1">
            {projects.map((project) => {
              const selected = project.id === activeProjectId;
              return (
                <li key={project.id}>
                  <div
                    className={`group rounded-md border px-2.5 py-2 transition-colors ${
                      selected
                        ? "border-sky-500/40 bg-[#17202e]"
                        : "border-transparent hover:border-[#252e3f] hover:bg-[#151b26]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectProject(project.id)}
                      className="w-full text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`truncate text-xs font-medium ${
                            selected ? "text-sky-300" : "text-slate-200"
                          }`}
                        >
                          {project.name}
                        </span>
                        <span className="shrink-0 rounded bg-[#0e131b] px-1.5 py-0.5 text-[10px] text-slate-400">
                          {project.skill_count}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
                        {project.root_path}
                      </div>
                    </button>

                    {selected ? (
                      <div className="mt-2 flex items-center gap-1 border-t border-[#252e3f] pt-1.5">
                        <button
                          type="button"
                          onClick={() => onRenameProject(project)}
                          title="Rename Project"
                          className="rounded p-1 text-slate-400 hover:bg-[#212b3d] hover:text-slate-100"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenSettings(project)}
                          title="Project Settings"
                          className="rounded p-1 text-slate-400 hover:bg-[#212b3d] hover:text-slate-100"
                        >
                          <Settings className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onReindexProject(project)}
                          title="Re-index Workspace Files"
                          className="rounded p-1 text-slate-400 hover:bg-[#212b3d] hover:text-slate-100"
                        >
                          <RefreshCw className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRequestDelete(project)}
                          title="Remove Project"
                          className="ml-auto rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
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
        <div className="border-t border-[#252e3f] bg-[#0e131b] p-3">
          <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Workspace Layout
          </div>
          <ul className="space-y-1">
            {WORKSPACE_DIRS.map((dir) => (
              <li key={dir.name} className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5 font-mono text-slate-300">
                  <Folder className="h-3 w-3 text-slate-500" />
                  {dir.name}
                </span>
                <span className="text-[10px] text-slate-500">{dir.role}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </aside>
  );
}
