"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Code2,
  Columns2,
  Eye,
  FilePlus2,
  FlaskConical,
  Import,
  LayoutTemplate,
  RefreshCw,
  Save,
  Search,
  Trash2,
} from "lucide-react";
import { parseSkillMarkdown, serializeSkillDocument } from "@/lib/skill-document";
import { SkillMarkdownEditor } from "@/features/skills/SkillMarkdownEditor";
import { SkillPreview } from "@/features/skills/SkillPreview";
import {
  CreateSkillModal,
  DeleteSkillModal,
  ImportSkillModal,
} from "@/features/skills/SkillModals";
import { SkillTestModal } from "@/features/skills/SkillTestModal";
import { SkillVisualEditor } from "@/features/skills/SkillVisualEditor";
import type {
  DeleteResult,
  OutputFormat,
  PermissionProfile,
  ProjectSummary,
  ProviderInfo,
  SkillDocument,
  SkillFrontmatter,
  SkillImportPreview,
  SkillSection,
  SkillSummary,
  SkillTemplate,
  SkillTestResult,
} from "@/types/vsp";

export type EditorMode = "visual" | "markdown" | "split" | "preview";

interface SkillsWorkspaceProps {
  project: ProjectSummary | null;
  skills: SkillSummary[];
  templates: SkillTemplate[];
  providers?: ProviderInfo[];
  selectedSkill: SkillDocument | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSelectSkill: (skillId: string) => void;
  onCreateSkill: (payload: {
    name: string;
    description: string;
    version: string;
    template_id: string;
    slug?: string;
  }) => Promise<void>;
  onSaveSkill: (skillId: string, rawMarkdown: string) => Promise<void>;
  onReloadSkill: (skillId: string) => Promise<void>;
  onDeleteSkill: (skillId: string, force?: boolean) => Promise<DeleteResult>;
  onPreviewImport: (sourcePath: string) => Promise<SkillImportPreview>;
  onImportSkill: (payload: {
    source_path: string;
    slug?: string;
    overwrite: boolean;
    confirmed_review: boolean;
  }) => Promise<void>;
  onTestSkill?: (
    skillId: string,
    payload: {
      provider_id: string;
      user_input: string;
      permission_profile: PermissionProfile;
      output_format: OutputFormat;
    },
  ) => Promise<SkillTestResult>;
  onInspectorModelChange?: (model: ReturnType<typeof parseSkillMarkdown> | null) => void;
}

export function SkillsWorkspace({
  project,
  skills,
  templates,
  providers = [],
  selectedSkill,
  searchQuery,
  onSearchChange,
  onSelectSkill,
  onCreateSkill,
  onSaveSkill,
  onReloadSkill,
  onDeleteSkill,
  onPreviewImport,
  onImportSkill,
  onTestSkill,
  onInspectorModelChange,
}: SkillsWorkspaceProps) {
  const [editorMode, setEditorMode] = useState<EditorMode>("visual");
  const [draftRaw, setDraftRaw] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteRefs, setDeleteRefs] = useState<string[]>([]);
  const [testOpen, setTestOpen] = useState(false);

  useEffect(() => {
    if (selectedSkill) {
      setDraftRaw(selectedSkill.raw_markdown);
      setSaveMessage(null);
      setSaveError(null);
    } else {
      setDraftRaw("");
    }
  }, [selectedSkill]);

  const parsedModel = useMemo(() => {
    if (!selectedSkill) return null;
    return parseSkillMarkdown(draftRaw, selectedSkill.name);
  }, [draftRaw, selectedSkill]);

  useEffect(() => {
    onInspectorModelChange?.(parsedModel);
  }, [parsedModel, onInspectorModelChange]);

  const isDirty = Boolean(selectedSkill && draftRaw !== selectedSkill.raw_markdown);

  const handleSave = useCallback(async () => {
    if (!selectedSkill || !isDirty) return;
    setSaving(true);
    setSaveError(null);
    setSaveMessage(null);
    try {
      await onSaveSkill(selectedSkill.id, draftRaw);
      setSaveMessage("Saved");
      setTimeout(() => setSaveMessage(null), 2000);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to save skill.");
    } finally {
      setSaving(false);
    }
  }, [selectedSkill, isDirty, onSaveSkill, draftRaw]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSave]);

  const handleStructuredChange = (next: {
    frontmatter: SkillFrontmatter;
    preamble: string;
    sections: SkillSection[];
  }) => {
    const serialized = serializeSkillDocument(next);
    setDraftRaw(serialized);
  };

  const handleRequestDelete = async () => {
    if (!selectedSkill) return;
    const probe = await onDeleteSkill(selectedSkill.id, false);
    if (probe.deleted) {
      return;
    }
    setDeleteRefs(probe.referenced_by_pipelines);
    setDeleteOpen(true);
  };

  if (!project) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center">
        <div className="max-w-md space-y-2 rounded-lg border border-[#252e3f] bg-[#11161f] p-6">
          <h3 className="text-sm font-semibold text-slate-100">No Active Project</h3>
          <p className="text-xs leading-relaxed text-slate-400">
            Create a new project, open an existing local workspace, or import a portable project
            folder to manage <code>SKILL.md</code> files.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      {/* Skill list rail */}
      <div className="flex w-72 shrink-0 flex-col border-r border-[#252e3f] bg-[#0e131b]">
        <div className="flex items-center justify-between border-b border-[#252e3f] px-3 py-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Skills ({skills.length})
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              title="New Skill from Template"
              className="flex items-center gap-1 rounded bg-sky-500/15 px-2 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              New
            </button>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              title="Import Skill Folder"
              className="flex items-center gap-1 rounded border border-[#252e3f] bg-[#151b26] px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-[#1b2230]"
            >
              <Import className="h-3.5 w-3.5" />
              Import
            </button>
          </div>
        </div>

        <div className="border-b border-[#252e3f] p-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search name, description, content..."
              className="w-full rounded border border-[#252e3f] bg-[#0b0e14] py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {skills.length === 0 ? (
            <div className="rounded border border-dashed border-[#252e3f] p-3 text-xs text-slate-400">
              {searchQuery
                ? "No skills match your search query."
                : "No skills in this project yet. Click New to create one from a template."}
            </div>
          ) : (
            <ul className="space-y-1">
              {skills.map((skill) => {
                const active = selectedSkill?.id === skill.id;
                return (
                  <li key={skill.id}>
                    <button
                      type="button"
                      onClick={() => onSelectSkill(skill.id)}
                      className={`w-full rounded-md border px-2.5 py-2 text-left transition-colors ${
                        active
                          ? "border-sky-500/40 bg-[#17202e]"
                          : "border-transparent hover:border-[#252e3f] hover:bg-[#141a24]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`truncate text-xs font-medium ${
                            active ? "text-sky-300" : "text-slate-200"
                          }`}
                        >
                          {skill.name}
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          {skill.valid ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <AlertCircle className="h-3.5 w-3.5 text-amber-400" />
                          )}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-400">
                        {skill.description || "No description"}
                      </p>
                      <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-slate-500">
                        <span>{skill.slug}</span>
                        <span>v{skill.version}</span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Center editor pane */}
      <div className="flex min-w-0 flex-1 flex-col bg-[#0b0e14]">
        {selectedSkill && parsedModel ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#252e3f] bg-[#11161f] px-4 py-2">
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-md border border-[#252e3f] bg-[#0b0e14] p-0.5">
                  {(
                    [
                      { id: "visual", label: "Visual", icon: LayoutTemplate },
                      { id: "markdown", label: "Markdown", icon: Code2 },
                      { id: "split", label: "Split", icon: Columns2 },
                      { id: "preview", label: "Preview", icon: Eye },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setEditorMode(id)}
                      className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                        editorMode === id
                          ? "bg-[#1b2434] text-sky-300"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </button>
                  ))}
                </div>

                {isDirty ? (
                  <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-300">
                    Unsaved changes
                  </span>
                ) : null}
                {saveMessage ? (
                  <span className="text-[11px] text-emerald-400">{saveMessage}</span>
                ) : null}
                {saveError ? (
                  <span className="text-[11px] text-rose-400">{saveError}</span>
                ) : null}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!onTestSkill || providers.length === 0}
                  onClick={() => setTestOpen(true)}
                  title="Test skill in isolation using a configured CLI provider"
                  className="flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:border-[#252e3f] disabled:bg-[#151b26] disabled:text-slate-500"
                >
                  <FlaskConical className="h-3.5 w-3.5" />
                  Test Skill
                </button>
                <button
                  type="button"
                  onClick={() => void onReloadSkill(selectedSkill.id)}
                  title="Reload from disk"
                  className="rounded border border-[#252e3f] bg-[#151b26] p-1.5 text-slate-300 hover:bg-[#1c2433]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  disabled={!isDirty || saving}
                  className="flex items-center gap-1.5 rounded bg-sky-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? "Saving..." : "Save"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleRequestDelete()}
                  title="Delete Skill"
                  className="rounded border border-[#252e3f] bg-[#151b26] p-1.5 text-slate-400 hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {!parsedModel.validation.valid ? (
              <div className="border-b border-rose-500/30 bg-rose-500/10 px-4 py-1.5 text-xs text-rose-200">
                <strong>Validation Error:</strong>{" "}
                {parsedModel.validation.errors.map((e) => e.message).join(" • ")}
              </div>
            ) : null}

            <div className="min-h-0 flex-1 overflow-hidden">
              {editorMode === "visual" ? (
                <SkillVisualEditor
                  model={parsedModel}
                  onChangeStructured={handleStructuredChange}
                  onSwitchToMarkdown={() => setEditorMode("markdown")}
                />
              ) : null}
              {editorMode === "markdown" ? (
                <SkillMarkdownEditor value={draftRaw} onChange={setDraftRaw} />
              ) : null}
              {editorMode === "preview" ? <SkillPreview model={parsedModel} /> : null}
              {editorMode === "split" ? (
                <div className="grid h-full grid-cols-2 divide-x divide-[#252e3f]">
                  <SkillMarkdownEditor value={draftRaw} onChange={setDraftRaw} />
                  <SkillPreview model={parsedModel} />
                </div>
              ) : null}
            </div>
          </>
        ) : (
          <div className="flex h-full items-center justify-center p-8 text-center">
            <div className="max-w-sm space-y-3">
              <p className="text-sm font-medium text-slate-200">Select or Create a Skill</p>
              <p className="text-xs leading-relaxed text-slate-400">
                Choose a <code>SKILL.md</code> package from the list or create one from a starter
                template to edit instructions visually or in raw Markdown.
              </p>
              <div className="flex justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="rounded bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                >
                  New Skill
                </button>
                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  className="rounded border border-[#252e3f] bg-[#151b26] px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1c2433]"
                >
                  Import Folder
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <CreateSkillModal
        open={createOpen}
        templates={templates}
        onClose={() => setCreateOpen(false)}
        onCreate={onCreateSkill}
      />

      <ImportSkillModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onPreview={onPreviewImport}
        onConfirmImport={onImportSkill}
      />

      {selectedSkill ? (
        <DeleteSkillModal
          open={deleteOpen}
          skillName={selectedSkill.name}
          referencedPipelines={deleteRefs}
          onClose={() => setDeleteOpen(false)}
          onConfirm={async () => {
            await onDeleteSkill(selectedSkill.id, true);
          }}
        />
      ) : null}

      {onTestSkill ? (
        <SkillTestModal
          open={testOpen}
          skill={selectedSkill}
          providers={providers}
          onClose={() => setTestOpen(false)}
          onRunTest={async (payload) => {
            if (!selectedSkill) throw new Error("No skill selected.");
            return onTestSkill(selectedSkill.id, payload);
          }}
        />
      ) : null}
    </div>
  );
}
