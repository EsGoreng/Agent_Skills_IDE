"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, FolderOpen, ShieldAlert } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { isTauriRuntime, pickLocalDirectory } from "@/lib/api-client";
import type { SkillImportPreview, SkillTemplate } from "@/types/vsp";

export function CreateSkillModal({
  open,
  templates,
  onClose,
  onCreate,
}: {
  open: boolean;
  templates: SkillTemplate[];
  onClose: () => void;
  onCreate: (payload: {
    name: string;
    description: string;
    version: string;
    template_id: string;
    slug?: string;
  }) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [version, setVersion] = useState("0.1.0");
  const [templateId, setTemplateId] = useState("blank");
  const [slug, setSlug] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setName("");
      setDescription("");
      setVersion("0.1.0");
      setTemplateId(templates[0]?.id ?? "blank");
      setSlug("");
      setError(null);
    }
  }, [open, templates]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Skill name is required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onCreate({
        name: name.trim(),
        description: description.trim(),
        version: version.trim() || "0.1.0",
        template_id: templateId,
        slug: slug.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create skill.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create New Skill"
      subtitle="Creates skills/<slug>/SKILL.md inside the active project."
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">Template</label>
          <select
            value={templateId}
            onChange={(e) => setTemplateId(e.target.value)}
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
          >
            {templates.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.label} — {tpl.description}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-300">Skill Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Security Reviewer"
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Version</label>
            <input
              type="text"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 font-mono text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">
            Folder Slug <span className="text-slate-500">(optional)</span>
          </label>
          <input
            type="text"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="security-reviewer"
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">Description</label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Reviews diffs for security regressions and unsafe file operations."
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
            {submitting ? "Creating..." : "Create Skill"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ImportSkillModal({
  open,
  onClose,
  onPreview,
  onConfirmImport,
}: {
  open: boolean;
  onClose: () => void;
  onPreview: (sourcePath: string) => Promise<SkillImportPreview>;
  onConfirmImport: (payload: {
    source_path: string;
    slug?: string;
    overwrite: boolean;
    confirmed_review: boolean;
  }) => Promise<void>;
}) {
  const [sourcePath, setSourcePath] = useState("");
  const [preview, setPreview] = useState<SkillImportPreview | null>(null);
  const [slug, setSlug] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) {
      setSourcePath("");
      setPreview(null);
      setSlug("");
      setOverwrite(false);
      setReviewed(false);
      setError(null);
    }
  }, [open]);

  const handleBrowse = async () => {
    const picked = await pickLocalDirectory("Select Skill Folder Containing SKILL.md");
    if (picked) setSourcePath(picked);
  };

  const handleInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourcePath.trim()) {
      setError("Source folder path is required.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await onPreview(sourcePath.trim());
      setPreview(result);
      setSlug(result.slug);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to inspect skill folder.");
    } finally {
      setLoading(false);
    }
  };

  const handleImport = async () => {
    if (!preview || !reviewed) return;
    setLoading(true);
    setError(null);
    try {
      await onConfirmImport({
        source_path: preview.source_path,
        slug: slug.trim() || preview.slug,
        overwrite,
        confirmed_review: true,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to import skill.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Import External Skill"
      subtitle="Review external SKILL.md instructions and bundled files before importing."
      maxWidthClass="max-w-2xl"
    >
      {!preview ? (
        <form onSubmit={handleInspect} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              External Skill Folder
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={sourcePath}
                onChange={(e) => setSourcePath(e.target.value)}
                placeholder="E:\\Downloads\\my-skill"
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
              disabled={loading}
              className="rounded bg-sky-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              {loading ? "Inspecting..." : "Inspect Before Import"}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          <div className="rounded border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
            <div className="flex items-center gap-1.5 font-semibold">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              Security Review
            </div>
            <ul className="mt-1.5 list-disc space-y-1 pl-4">
              {preview.security_warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
            {preview.extra_files.length > 0 ? (
              <div className="mt-2 rounded bg-[#0b0e14] p-2 font-mono text-[11px] text-slate-300">
                Extra files: {preview.extra_files.join(", ")}
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Target Slug</label>
              <input
                type="text"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
              />
            </div>
            <div className="flex items-end pb-1">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={overwrite}
                  onChange={(e) => setOverwrite(e.target.checked)}
                  className="accent-sky-500"
                />
                Overwrite if folder already exists
              </label>
            </div>
          </div>

          <div>
            <div className="mb-1 text-xs font-medium text-slate-300">Raw SKILL.md Contents</div>
            <pre className="max-h-56 overflow-auto rounded border border-[#252e3f] bg-[#0b0e14] p-3 font-mono text-[11px] text-slate-200">
              {preview.raw_markdown}
            </pre>
          </div>

          <label className="flex cursor-pointer items-center gap-2 rounded border border-[#252e3f] bg-[#0e131b] p-3 text-xs text-slate-200">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(e) => setReviewed(e.target.checked)}
              className="accent-sky-500"
            />
            I have reviewed these skill instructions and bundled files.
          </label>

          {error ? (
            <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          ) : null}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="rounded border border-[#252e3f] px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-[#171d28]"
            >
              Back
            </button>
            <button
              type="button"
              disabled={!reviewed || loading}
              onClick={handleImport}
              className="rounded bg-sky-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40"
            >
              {loading ? "Importing..." : "Confirm & Import Skill"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function DeleteSkillModal({
  open,
  skillName,
  referencedPipelines,
  onClose,
  onConfirm,
}: {
  open: boolean;
  skillName: string;
  referencedPipelines: string[];
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [submitting, setSubmitting] = useState(false);

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Delete Skill"
      subtitle={`Deletes skills/${skillName} and removes it from the project index.`}
    >
      <div className="space-y-3.5">
        {referencedPipelines.length > 0 ? (
          <div className="rounded border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Skill Still Used by Pipeline(s)
            </div>
            <p className="mt-1">
              Deleting <strong>{skillName}</strong> may break nodes in:
            </p>
            <ul className="mt-1 list-disc pl-4 font-mono text-[11px]">
              {referencedPipelines.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-xs text-slate-300">
            Are you sure you want to permanently delete <strong>{skillName}</strong> from disk?
          </p>
        )}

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
            disabled={submitting}
            onClick={handleConfirm}
            className="rounded bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
          >
            {submitting
              ? "Deleting..."
              : referencedPipelines.length > 0
                ? "Delete Anyway"
                : "Delete Skill"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
