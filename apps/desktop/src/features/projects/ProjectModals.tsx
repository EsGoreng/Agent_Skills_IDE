"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, FolderOpen } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { isTauriRuntime, pickLocalDirectory } from "@/lib/api-client";
import type { ProjectImportResult, ProjectSettings, ProjectSummary } from "@/types/vsp";

export function CreateProjectModal({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    name: string;
    description: string;
    parent_dir: string;
    folder_name?: string;
  }) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [parentDir, setParentDir] = useState("");
  const [folderName, setFolderName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setName("");
      setDescription("");
      setParentDir("");
      setFolderName("");
      setError(null);
    }
  }, [open]);

  const handleBrowse = async () => {
    const picked = await pickLocalDirectory("Select Parent Directory for New Project");
    if (picked) setParentDir(picked);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !parentDir.trim()) {
      setError("Project name and parent directory are required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        name: name.trim(),
        description: description.trim(),
        parent_dir: parentDir.trim(),
        folder_name: folderName.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create project.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create New Project"
      subtitle="Initializes .vsp/, skills/, pipelines/, scripts/, references/, and workspace/."
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">Project Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Research Pipeline"
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">Parent Directory</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={parentDir}
              onChange={(e) => setParentDir(e.target.value)}
              placeholder="E:\\Projects\\Agents"
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
            />
            {isTauriRuntime() ? (
              <button
                type="button"
                onClick={handleBrowse}
                className="flex shrink-0 items-center gap-1.5 rounded border border-[#344158] bg-[#171d28] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#1f2736]"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Browse
              </button>
            ) : null}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">
            Folder Name <span className="text-slate-500">(optional)</span>
          </label>
          <input
            type="text"
            value={folderName}
            onChange={(e) => setFolderName(e.target.value)}
            placeholder="auto-generated from project name"
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">Description</label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe what skills and pipelines this workspace manages"
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
          />
        </div>

        {error ? (
          <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-[#252e3f] px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-[#171d28]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded bg-sky-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
          >
            {submitting ? "Creating..." : "Create Project"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function OpenOrImportProjectModal({
  mode,
  open,
  onClose,
  onOpenProject,
  onImportProject,
}: {
  mode: "open" | "import";
  open: boolean;
  onClose: () => void;
  onOpenProject: (rootPath: string) => Promise<void>;
  onImportProject: (payload: { root_path: string; name?: string }) => Promise<ProjectImportResult>;
}) {
  const [rootPath, setRootPath] = useState("");
  const [overrideName, setOverrideName] = useState("");
  const [importResult, setImportResult] = useState<ProjectImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setRootPath("");
      setOverrideName("");
      setImportResult(null);
      setError(null);
    }
  }, [open, mode]);

  const handleBrowse = async () => {
    const picked = await pickLocalDirectory(
      mode === "open" ? "Open Project Directory" : "Import Existing Project Directory",
    );
    if (picked) setRootPath(picked);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rootPath.trim()) {
      setError("Project directory path is required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (mode === "open") {
        await onOpenProject(rootPath.trim());
        onClose();
      } else {
        const res = await onImportProject({
          root_path: rootPath.trim(),
          name: overrideName.trim() || undefined,
        });
        setImportResult(res);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Operation failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === "open" ? "Open Local Project" : "Import Portable Project"}
      subtitle={
        mode === "open"
          ? "Opens a local project directory and indexes its skills and pipelines."
          : "Rebuilds SQLite metadata index from filesystem without requiring the original database."
      }
    >
      {importResult ? (
        <div className="space-y-3">
          <div className="rounded border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
            Imported <strong>{importResult.project.name}</strong> ({importResult.indexed_skills} skill(s),{" "}
            {importResult.indexed_pipelines} pipeline(s)).
          </div>

          {importResult.security_warnings.length > 0 ? (
            <div className="space-y-1.5 rounded border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Security Review Required
              </div>
              <ul className="list-disc space-y-1 pl-4">
                {importResult.security_warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
              {importResult.discovered_scripts.length > 0 ? (
                <div className="mt-2 rounded bg-[#0e131b] p-2 font-mono text-[11px] text-slate-300">
                  {importResult.discovered_scripts.map((s) => (
                    <div key={s}>{s}</div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded bg-sky-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              Continue to Workspace
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Project Folder Path
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={rootPath}
                onChange={(e) => setRootPath(e.target.value)}
                placeholder="E:\\Projects\\my-vsp-workspace"
                className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
              />
              {isTauriRuntime() ? (
                <button
                  type="button"
                  onClick={handleBrowse}
                  className="flex shrink-0 items-center gap-1.5 rounded border border-[#344158] bg-[#171d28] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#1f2736]"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  Browse
                </button>
              ) : null}
            </div>
          </div>

          {mode === "import" ? (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Display Name Override <span className="text-slate-500">(optional)</span>
              </label>
              <input
                type="text"
                value={overrideName}
                onChange={(e) => setOverrideName(e.target.value)}
                placeholder="Read from .vsp/config.yaml if omitted"
                className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
              />
            </div>
          ) : null}

          {error ? (
            <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-[#252e3f] px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-[#171d28]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded bg-sky-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              {submitting ? "Processing..." : mode === "open" ? "Open Project" : "Import Project"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export function ProjectSettingsModal({
  project,
  settings,
  open,
  onClose,
  onSave,
}: {
  project: ProjectSummary | null;
  settings: ProjectSettings | null;
  open: boolean;
  onClose: () => void;
  onSave: (projectId: string, payload: ProjectSettings) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [maxConcurrency, setMaxConcurrency] = useState(4);
  const [defaultProvider, setDefaultProvider] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && settings) {
      setName(settings.name);
      setDescription(settings.description);
      setMaxConcurrency(settings.max_concurrency);
      setDefaultProvider(settings.default_provider ?? "");
      setError(null);
    }
  }, [open, settings]);

  if (!project || !settings) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Project name cannot be empty.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(project.id, {
        ...settings,
        name: name.trim(),
        description: description.trim(),
        max_concurrency: Number(maxConcurrency) || 4,
        default_provider: defaultProvider.trim() || null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Project Settings"
      subtitle="Stored in .vsp/config.yaml inside the project workspace."
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">Workspace Path</label>
          <div className="rounded border border-[#252e3f] bg-[#0b0e14] px-3 py-2 font-mono text-xs text-slate-400">
            {project.root_path}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">Project Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">Description</label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Max Parallel Nodes
            </label>
            <input
              type="number"
              min={1}
              max={32}
              value={maxConcurrency}
              onChange={(e) => setMaxConcurrency(Number(e.target.value))}
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Default Provider (Phase 2)
            </label>
            <input
              type="text"
              value={defaultProvider}
              onChange={(e) => setDefaultProvider(e.target.value)}
              placeholder="e.g. claude"
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
            />
          </div>
        </div>

        {error ? (
          <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-[#252e3f] px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-[#171d28]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded bg-sky-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Settings"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function DeleteProjectModal({
  project,
  open,
  onClose,
  onConfirm,
}: {
  project: ProjectSummary | null;
  open: boolean;
  onClose: () => void;
  onConfirm: (projectId: string, deleteFiles: boolean) => Promise<void>;
}) {
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [confirmPath, setConfirmPath] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDeleteFiles(false);
      setConfirmPath("");
      setError(null);
    }
  }, [open]);

  if (!project) return null;

  const canSubmit = !deleteFiles || confirmPath.trim() === project.name;

  const handleConfirm = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm(project.id, deleteFiles);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove project.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Remove Project"
      subtitle="By default, removing a project only removes its registry entry and keeps all files on disk."
    >
      <div className="space-y-3.5">
        <div className="rounded border border-[#252e3f] bg-[#0e131b] p-3 text-xs text-slate-300">
          <div>
            Project: <strong className="text-slate-100">{project.name}</strong>
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">{project.root_path}</div>
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 rounded border border-rose-500/30 bg-rose-500/5 p-3 text-xs text-slate-200">
          <input
            type="checkbox"
            checked={deleteFiles}
            onChange={(e) => setDeleteFiles(e.target.checked)}
            className="mt-0.5 accent-rose-500"
          />
          <span>
            Also permanently delete all project files on disk (<code>skills/</code>,{" "}
            <code>pipelines/</code>, <code>.vsp/</code>).
          </span>
        </label>

        {deleteFiles ? (
          <div>
            <label className="mb-1 block text-xs font-medium text-rose-300">
              Type project name <code>{project.name}</code> to confirm disk deletion
            </label>
            <input
              type="text"
              value={confirmPath}
              onChange={(e) => setConfirmPath(e.target.value)}
              placeholder={project.name}
              className="w-full rounded border border-rose-500/40 bg-[#0e131b] px-3 py-2 text-sm text-slate-100 focus:border-rose-400 focus:outline-none"
            />
          </div>
        ) : null}

        {error ? (
          <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-[#252e3f] px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-[#171d28]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canSubmit || submitting}
            onClick={handleConfirm}
            className="rounded bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-40"
          >
            {submitting
              ? "Removing..."
              : deleteFiles
                ? "Delete Project & Files"
                : "Remove from Registry"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
