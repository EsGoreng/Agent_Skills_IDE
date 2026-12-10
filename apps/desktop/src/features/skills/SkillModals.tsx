"use client";

import React, { useEffect, useId, useState } from "react";
import { AlertTriangle, FolderOpen, ShieldAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/Modal";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { isTauriRuntime, pickLocalDirectory } from "@/lib/api-client";
import {
  hasErrors,
  validateRequired,
  validateSlugOptional,
  validateVersionRequired,
  type FieldErrors,
} from "@/lib/form-validation";
import type { SkillImportPreview, SkillTemplate } from "@/types/vsp";

type CreateSkillFieldKey = "name" | "version" | "slug";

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
  const uid = useId();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [version, setVersion] = useState("0.1.0");
  const [templateId, setTemplateId] = useState("blank");
  const [slug, setSlug] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<CreateSkillFieldKey>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setName("");
      setDescription("");
      setVersion("0.1.0");
      setTemplateId(templates[0]?.id ?? "blank");
      setSlug("");
      setFieldErrors({});
      setSubmitError(null);
    }
  }, [open, templates]);

  const clearFieldError = (key: CreateSkillFieldKey) => {
    setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors: FieldErrors<CreateSkillFieldKey> = {
      name: validateRequired(name, "Skill name"),
      version: validateVersionRequired(version),
      slug: validateSlugOptional(slug),
    };
    if (hasErrors(errors)) {
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      await onCreate({
        name: name.trim(),
        description: description.trim(),
        version: version.trim(),
        template_id: templateId,
        slug: slug.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to create skill.");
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
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel htmlFor={`${uid}-tpl`}>Template</FieldLabel>
            <Select value={templateId} onValueChange={setTemplateId}>
              <SelectTrigger id={`${uid}-tpl`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {templates.map((tpl) => (
                    <SelectItem key={tpl.id} value={tpl.id}>
                      {tpl.label}: {tpl.description}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field data-invalid={Boolean(fieldErrors.name)} className="sm:col-span-2">
              <FieldLabel htmlFor={`${uid}-name`}>Skill Name</FieldLabel>
              <Input
                id={`${uid}-name`}
                value={name}
                aria-invalid={Boolean(fieldErrors.name)}
                onChange={(e) => {
                  setName(e.target.value);
                  clearFieldError("name");
                }}
                placeholder="Security Reviewer"
              />
              {fieldErrors.name ? <FieldError>{fieldErrors.name}</FieldError> : null}
            </Field>

            <Field data-invalid={Boolean(fieldErrors.version)}>
              <FieldLabel htmlFor={`${uid}-version`}>Version</FieldLabel>
              <Input
                id={`${uid}-version`}
                value={version}
                aria-invalid={Boolean(fieldErrors.version)}
                onChange={(e) => {
                  setVersion(e.target.value);
                  clearFieldError("version");
                }}
                className="font-mono text-xs"
              />
              {fieldErrors.version ? <FieldError>{fieldErrors.version}</FieldError> : null}
            </Field>
          </div>

          <Field data-invalid={Boolean(fieldErrors.slug)}>
            <FieldLabel htmlFor={`${uid}-slug`}>Folder Slug (optional)</FieldLabel>
            <Input
              id={`${uid}-slug`}
              value={slug}
              aria-invalid={Boolean(fieldErrors.slug)}
              onChange={(e) => {
                setSlug(e.target.value);
                clearFieldError("slug");
              }}
              placeholder="security-reviewer"
              className="font-mono text-xs"
            />
            {fieldErrors.slug ? <FieldError>{fieldErrors.slug}</FieldError> : null}
          </Field>

          <Field>
            <FieldLabel htmlFor={`${uid}-desc`}>Description</FieldLabel>
            <Textarea
              id={`${uid}-desc`}
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Reviews diffs for security regressions and unsafe file operations."
            />
          </Field>
        </FieldGroup>

        {submitError ? (
          <Alert variant="destructive">
            <AlertDescription>{submitError}</AlertDescription>
          </Alert>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? "Creating..." : "Create Skill"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

type ImportSkillFieldKey = "sourcePath" | "slug";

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
  const uid = useId();
  const [sourcePath, setSourcePath] = useState("");
  const [preview, setPreview] = useState<SkillImportPreview | null>(null);
  const [slug, setSlug] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<ImportSkillFieldKey>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) {
      setSourcePath("");
      setPreview(null);
      setSlug("");
      setOverwrite(false);
      setReviewed(false);
      setFieldErrors({});
      setSubmitError(null);
    }
  }, [open]);

  const handleBrowse = async () => {
    const picked = await pickLocalDirectory("Select Skill Folder Containing SKILL.md");
    if (picked) {
      setSourcePath(picked);
      setFieldErrors((prev) => ({ ...prev, sourcePath: undefined }));
    }
  };

  const handleInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    const sourceErr = validateRequired(sourcePath, "External skill folder path");
    if (sourceErr) {
      setFieldErrors((prev) => ({ ...prev, sourcePath: sourceErr }));
      return;
    }
    setLoading(true);
    setSubmitError(null);
    try {
      const result = await onPreview(sourcePath.trim());
      setPreview(result);
      setSlug(result.slug);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to inspect skill folder.");
    } finally {
      setLoading(false);
    }
  };

  const handleImport = async () => {
    if (!preview || !reviewed) return;
    const slugErr = validateSlugOptional(slug);
    if (slugErr) {
      setFieldErrors((prev) => ({ ...prev, slug: slugErr }));
      return;
    }

    setLoading(true);
    setSubmitError(null);
    try {
      await onConfirmImport({
        source_path: preview.source_path,
        slug: slug.trim() || preview.slug,
        overwrite,
        confirmed_review: true,
      });
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to import skill.");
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
      maxWidthClass="sm:max-w-2xl"
    >
      {!preview ? (
        <form onSubmit={handleInspect} noValidate className="flex flex-col gap-4">
          <Field data-invalid={Boolean(fieldErrors.sourcePath)}>
            <FieldLabel htmlFor={`${uid}-source`}>External Skill Folder</FieldLabel>
            <div className="flex gap-2">
              <Input
                id={`${uid}-source`}
                value={sourcePath}
                aria-invalid={Boolean(fieldErrors.sourcePath)}
                onChange={(e) => {
                  setSourcePath(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, sourcePath: undefined }));
                }}
                placeholder="E:\Downloads\my-skill"
                className="font-mono text-xs"
              />
              {isTauriRuntime() ? (
                <Button type="button" variant="outline" onClick={handleBrowse}>
                  <FolderOpen data-icon="inline-start" aria-hidden="true" />
                  Browse
                </Button>
              ) : null}
            </div>
            {fieldErrors.sourcePath ? <FieldError>{fieldErrors.sourcePath}</FieldError> : null}
          </Field>

          {submitError ? (
            <Alert variant="destructive">
              <AlertDescription>{submitError}</AlertDescription>
            </Alert>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? "Inspecting..." : "Inspect Before Import"}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-4">
          <Alert>
            <ShieldAlert aria-hidden="true" />
            <AlertTitle>Security Review</AlertTitle>
            <AlertDescription className="flex flex-col gap-2">
              <ul className="list-disc pl-4">
                {preview.security_warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
              {preview.extra_files.length > 0 ? (
                <div className="rounded border border-border bg-background p-2 font-mono text-xs text-foreground">
                  Extra files: {preview.extra_files.join(", ")}
                </div>
              ) : null}
            </AlertDescription>
          </Alert>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field data-invalid={Boolean(fieldErrors.slug)}>
              <FieldLabel htmlFor={`${uid}-import-slug`}>Target Slug</FieldLabel>
              <Input
                id={`${uid}-import-slug`}
                value={slug}
                aria-invalid={Boolean(fieldErrors.slug)}
                onChange={(e) => {
                  setSlug(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, slug: undefined }));
                }}
                className="font-mono text-xs"
              />
              {fieldErrors.slug ? <FieldError>{fieldErrors.slug}</FieldError> : null}
            </Field>

            <Field orientation="horizontal" className="items-end pb-1.5">
              <Checkbox
                id={`${uid}-overwrite`}
                checked={overwrite}
                onCheckedChange={(checked) => setOverwrite(checked === true)}
              />
              <FieldContent>
                <FieldLabel htmlFor={`${uid}-overwrite`} className="text-xs font-normal">
                  Overwrite if folder already exists
                </FieldLabel>
              </FieldContent>
            </Field>
          </div>

          <Field>
            <FieldLabel htmlFor={`${uid}-raw`}>Raw SKILL.md Contents</FieldLabel>
            <pre
              id={`${uid}-raw`}
              className="max-h-56 overflow-auto rounded-md border border-border bg-background p-3 font-mono text-xs text-foreground"
            >
              {preview.raw_markdown}
            </pre>
          </Field>

          <Field orientation="horizontal" className="rounded-md border border-border p-3">
            <Checkbox
              id={`${uid}-reviewed`}
              checked={reviewed}
              onCheckedChange={(checked) => setReviewed(checked === true)}
            />
            <FieldContent>
              <FieldLabel htmlFor={`${uid}-reviewed`} className="text-xs font-normal">
                I have reviewed these skill instructions and bundled files.
              </FieldLabel>
            </FieldContent>
          </Field>

          {submitError ? (
            <Alert variant="destructive">
              <AlertDescription>{submitError}</AlertDescription>
            </Alert>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPreview(null)}>
              Back
            </Button>
            <Button type="button" disabled={!reviewed || loading} onClick={handleImport}>
              {loading ? "Importing..." : "Confirm & Import Skill"}
            </Button>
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
      <div className="flex flex-col gap-4">
        {referencedPipelines.length > 0 ? (
          <Alert variant="destructive">
            <AlertTriangle aria-hidden="true" />
            <AlertTitle>Skill Still Used by Pipeline(s)</AlertTitle>
            <AlertDescription className="flex flex-col gap-1">
              <span>
                Deleting <strong>{skillName}</strong> may break nodes in:
              </span>
              <ul className="list-disc pl-4 font-mono text-xs">
                {referencedPipelines.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        ) : (
          <p className="text-xs text-muted-foreground">
            Are you sure you want to permanently delete <strong>{skillName}</strong> from disk?
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" disabled={submitting} onClick={handleConfirm}>
            {submitting
              ? "Deleting..."
              : referencedPipelines.length > 0
                ? "Delete Anyway"
                : "Delete Skill"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
