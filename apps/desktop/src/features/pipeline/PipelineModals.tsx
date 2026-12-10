"use client";

import React, { useEffect, useState } from "react";
import { Copy, Download } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import type { PipelineExportResult } from "@/types/vsp";

export function CreatePipelineModal({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (payload: {
    name: string;
    description: string;
    version: string;
    slug?: string;
  }) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [version, setVersion] = useState("0.1.0");
  const [slug, setSlug] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setName("");
      setDescription("");
      setVersion("0.1.0");
      setSlug("");
      setError(null);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Pipeline name is required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onCreate({
        name: name.trim(),
        description: description.trim(),
        version: version.trim() || "0.1.0",
        slug: slug.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create pipeline.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create New Pipeline"
      subtitle="Creates pipelines/<slug>.yaml inside the active project."
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-300">Pipeline Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Content Review Pipeline"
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
            Filename Slug <span className="text-slate-500">(optional)</span>
          </label>
          <input
            type="text"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="content-review-pipeline"
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">Description</label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe the stages and purpose of this workflow"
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
            {submitting ? "Creating..." : "Create Pipeline"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ImportPipelineModal({
  open,
  onClose,
  onImport,
}: {
  open: boolean;
  onClose: () => void;
  onImport: (payload: {
    format: "yaml" | "json";
    content: string;
    slug?: string;
    overwrite: boolean;
  }) => Promise<void>;
}) {
  const [format, setFormat] = useState<"yaml" | "json">("yaml");
  const [slug, setSlug] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [content, setContent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setFormat("yaml");
      setSlug("");
      setOverwrite(false);
      setContent("");
      setError(null);
    }
  }, [open]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setContent(text);
    if (file.name.endsWith(".json")) setFormat("json");
    else setFormat("yaml");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) {
      setError("Paste YAML/JSON content or select a file.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onImport({
        format,
        content,
        slug: slug.trim() || undefined,
        overwrite,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to import pipeline.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Import Pipeline (YAML / JSON)"
      subtitle="Imports a pipeline definition into project/pipelines/."
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Format</label>
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as "yaml" | "json")}
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            >
              <option value="yaml">YAML</option>
              <option value="json">JSON</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Slug Override</label>
            <input
              type="text"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="optional"
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Load File</label>
            <input
              type="file"
              accept=".yaml,.yml,.json"
              onChange={(e) => void handleFileUpload(e)}
              className="w-full text-[11px] text-slate-400 file:mr-2 file:rounded file:border-0 file:bg-[#171d28] file:px-2.5 file:py-1 file:text-xs file:text-slate-200"
            />
          </div>
        </div>

        <textarea
          rows={10}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Paste pipeline YAML or JSON definition here..."
          className="w-full rounded border border-[#252e3f] bg-[#0b0e14] p-3 font-mono text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
        />

        <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={overwrite}
            onChange={(e) => setOverwrite(e.target.checked)}
            className="accent-sky-500"
          />
          Overwrite existing pipeline with the same filename
        </label>

        {error ? (
          <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        ) : null}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-[#252e3f] px-3.5 py-1.5 text-xs text-slate-300 hover:bg-[#171d28]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded bg-sky-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
          >
            {submitting ? "Importing..." : "Import Pipeline"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ExportPipelineModal({
  exported,
  onClose,
  onSwitchFormat,
}: {
  exported: PipelineExportResult | null;
  onClose: () => void;
  onSwitchFormat: (fmt: "yaml" | "json") => void;
}) {
  const [copied, setCopied] = useState(false);

  if (!exported) return null;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(exported.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const blob = new Blob([exported.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = exported.filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Modal
      open={Boolean(exported)}
      onClose={onClose}
      title={`Export Pipeline: ${exported.name}`}
      subtitle={`Filename: ${exported.filename}`}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="inline-flex rounded border border-[#252e3f] bg-[#0e131b] p-0.5">
            {(["yaml", "json"] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => onSwitchFormat(fmt)}
                className={`rounded px-3 py-1 text-xs font-medium uppercase ${
                  exported.format === fmt
                    ? "bg-[#1b2434] text-sky-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {fmt}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="flex items-center gap-1.5 rounded border border-[#252e3f] bg-[#171d28] px-3 py-1.5 text-xs text-slate-200 hover:bg-[#1f2736]"
            >
              <Copy className="h-3.5 w-3.5" />
              {copied ? "Copied" : "Copy"}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="flex items-center gap-1.5 rounded bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              <Download className="h-3.5 w-3.5" />
              Download {exported.format.toUpperCase()}
            </button>
          </div>
        </div>

        <pre className="max-h-96 overflow-auto rounded border border-[#252e3f] bg-[#0b0e14] p-3 font-mono text-xs text-slate-200">
          {exported.content}
        </pre>
      </div>
    </Modal>
  );
}
