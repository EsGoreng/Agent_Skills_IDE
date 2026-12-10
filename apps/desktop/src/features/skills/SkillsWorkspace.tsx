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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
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
      <div className="flex h-full flex-1 items-center justify-center p-8">
        <Empty className="max-w-md border border-border bg-card">
          <EmptyHeader>
            <EmptyTitle>No Active Project</EmptyTitle>
            <EmptyDescription>
              Create a new project, open an existing local workspace, or import a portable project
              folder to manage <code>SKILL.md</code> files.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      {/* Skill list rail */}
      <div className="flex w-72 shrink-0 flex-col border-r border-border bg-sidebar">
        <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
          <span className="text-xs font-medium text-muted-foreground">
            Skills ({skills.length})
          </span>
          <div className="flex items-center gap-1.5">
            <Button type="button" variant="secondary" size="xs" onClick={() => setCreateOpen(true)}>
              <FilePlus2 data-icon="inline-start" aria-hidden="true" />
              New
            </Button>
            <Button type="button" variant="outline" size="xs" onClick={() => setImportOpen(true)}>
              <Import data-icon="inline-start" aria-hidden="true" />
              Import
            </Button>
          </div>
        </div>

        <div className="border-b border-border p-2.5">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="text"
              aria-label="Search skills"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search name, description, content..."
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {skills.length === 0 ? (
            <Empty className="border border-dashed border-border p-4">
              <EmptyHeader>
                <EmptyTitle className="text-xs">No matching skills</EmptyTitle>
                <EmptyDescription className="text-xs">
                  {searchQuery
                    ? "No skills match your search query."
                    : "No skills in this project yet. Click New to create one from a template."}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="flex flex-col gap-1">
              {skills.map((skill) => {
                const active = selectedSkill?.id === skill.id;
                return (
                  <li key={skill.id}>
                    <button
                      type="button"
                      onClick={() => onSelectSkill(skill.id)}
                      aria-current={active ? "true" : undefined}
                      className={cn(
                        "flex w-full flex-col gap-1 rounded-md border px-2.5 py-2 text-left transition-colors",
                        active
                          ? "border-primary/60 bg-secondary text-foreground"
                          : "border-transparent text-foreground hover:border-border hover:bg-muted/60",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            "truncate text-xs font-medium",
                            active ? "text-primary" : "text-foreground",
                          )}
                        >
                          {skill.name}
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          {skill.valid ? (
                            <CheckCircle2
                              className="size-3.5 text-emerald-400"
                              aria-label="Valid skill"
                            />
                          ) : (
                            <AlertCircle
                              className="size-3.5 text-amber-400"
                              aria-label="Validation warning"
                            />
                          )}
                        </span>
                      </div>
                      <p className="line-clamp-2 text-xs text-muted-foreground">
                        {skill.description || "No description"}
                      </p>
                      <div className="flex items-center justify-between font-mono text-xs text-muted-foreground">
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
      <div className="flex min-w-0 flex-1 flex-col bg-background">
        {selectedSkill && parsedModel ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-2">
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-md border border-border bg-background p-0.5">
                  {(
                    [
                      { id: "visual", label: "Visual", icon: LayoutTemplate },
                      { id: "markdown", label: "Markdown", icon: Code2 },
                      { id: "split", label: "Split", icon: Columns2 },
                      { id: "preview", label: "Preview", icon: Eye },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => (
                    <Button
                      key={id}
                      type="button"
                      variant={editorMode === id ? "secondary" : "ghost"}
                      size="xs"
                      onClick={() => setEditorMode(id)}
                      className={editorMode === id ? "text-primary" : "text-muted-foreground"}
                    >
                      <Icon data-icon="inline-start" aria-hidden="true" />
                      {label}
                    </Button>
                  ))}
                </div>

                {isDirty ? <Badge variant="outline">Unsaved changes</Badge> : null}
                {saveMessage ? (
                  <span role="status" className="text-xs text-emerald-400">
                    {saveMessage}
                  </span>
                ) : null}
                {saveError ? (
                  <span role="alert" className="text-xs text-destructive">
                    {saveError}
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={!onTestSkill || providers.length === 0}
                  onClick={() => setTestOpen(true)}
                >
                  <FlaskConical data-icon="inline-start" aria-hidden="true" />
                  Test Skill
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  aria-label="Reload skill from disk"
                  onClick={() => void onReloadSkill(selectedSkill.id)}
                >
                  <RefreshCw aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  size="xs"
                  onClick={() => void handleSave()}
                  disabled={!isDirty || saving}
                >
                  <Save data-icon="inline-start" aria-hidden="true" />
                  {saving ? "Saving..." : "Save"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  aria-label="Delete skill"
                  onClick={() => void handleRequestDelete()}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            </div>

            {!parsedModel.validation.valid ? (
              <div className="border-b border-destructive/40 bg-destructive/10 px-4 py-1.5 text-xs text-destructive">
                <strong>Validation Error:</strong>{" "}
                {parsedModel.validation.errors.map((e) => e.message).join(" · ")}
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
                <div className="grid h-full grid-cols-2 divide-x divide-border">
                  <SkillMarkdownEditor value={draftRaw} onChange={setDraftRaw} />
                  <SkillPreview model={parsedModel} />
                </div>
              ) : null}
            </div>
          </>
        ) : (
          <div className="flex h-full items-center justify-center p-8">
            <Empty className="max-w-sm">
              <EmptyHeader>
                <EmptyTitle>Select or Create a Skill</EmptyTitle>
                <EmptyDescription>
                  Choose a <code>SKILL.md</code> package from the list or create one from a starter
                  template to edit instructions visually or in raw Markdown.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent className="flex-row justify-center">
                <Button type="button" onClick={() => setCreateOpen(true)}>
                  New Skill
                </Button>
                <Button type="button" variant="outline" onClick={() => setImportOpen(true)}>
                  Import Folder
                </Button>
              </EmptyContent>
            </Empty>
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
