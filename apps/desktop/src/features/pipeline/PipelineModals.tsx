"use client";

import React, { useEffect, useId, useState } from "react";
import { Copy, Download } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  hasErrors,
  validateRequired,
  validateSlugOptional,
  validateVersionRequired,
  type FieldErrors,
} from "@/lib/form-validation";
import type { PipelineExportResult } from "@/types/vsp";

type CreatePipelineFieldKey = "name" | "version" | "slug";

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
  const uid = useId();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [version, setVersion] = useState("0.1.0");
  const [slug, setSlug] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<CreatePipelineFieldKey>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setName("");
      setDescription("");
      setVersion("0.1.0");
      setSlug("");
      setFieldErrors({});
      setSubmitError(null);
    }
  }, [open]);

  const clearFieldError = (key: CreatePipelineFieldKey) => {
    setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors: FieldErrors<CreatePipelineFieldKey> = {
      name: validateRequired(name, "Pipeline name"),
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
        slug: slug.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to create pipeline.");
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
      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="flex flex-col gap-4">
        <FieldGroup className="gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field data-invalid={Boolean(fieldErrors.name)} className="sm:col-span-2">
              <FieldLabel htmlFor={`${uid}-name`}>Pipeline Name</FieldLabel>
              <Input
                id={`${uid}-name`}
                value={name}
                aria-invalid={Boolean(fieldErrors.name)}
                onChange={(e) => {
                  setName(e.target.value);
                  clearFieldError("name");
                }}
                placeholder="Content Review Pipeline"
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
            <FieldLabel htmlFor={`${uid}-slug`}>Filename Slug (optional)</FieldLabel>
            <Input
              id={`${uid}-slug`}
              value={slug}
              aria-invalid={Boolean(fieldErrors.slug)}
              onChange={(e) => {
                setSlug(e.target.value);
                clearFieldError("slug");
              }}
              placeholder="content-review-pipeline"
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
              placeholder="Describe the stages and purpose of this workflow"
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
            {submitting ? "Creating..." : "Create Pipeline"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

type ImportPipelineFieldKey = "content" | "slug";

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
  const uid = useId();
  const [format, setFormat] = useState<"yaml" | "json">("yaml");
  const [slug, setSlug] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [content, setContent] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<ImportPipelineFieldKey>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setFormat("yaml");
      setSlug("");
      setOverwrite(false);
      setContent("");
      setFieldErrors({});
      setSubmitError(null);
    }
  }, [open]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setContent(text);
    setFieldErrors((prev) => ({ ...prev, content: undefined }));
    if (file.name.endsWith(".json")) setFormat("json");
    else setFormat("yaml");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors: FieldErrors<ImportPipelineFieldKey> = {
      content: validateRequired(content, "Pipeline YAML or JSON content"),
      slug: validateSlugOptional(slug),
    };
    if (hasErrors(errors)) {
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      await onImport({
        format,
        content,
        slug: slug.trim() || undefined,
        overwrite,
      });
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to import pipeline.");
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
      maxWidthClass="sm:max-w-2xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="flex flex-col gap-4">
        <FieldGroup className="gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor={`${uid}-fmt`}>Format</FieldLabel>
              <Select
                value={format}
                onValueChange={(value) => setFormat(value as "yaml" | "json")}
              >
                <SelectTrigger id={`${uid}-fmt`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="yaml">YAML</SelectItem>
                    <SelectItem value="json">JSON</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>

            <Field data-invalid={Boolean(fieldErrors.slug)}>
              <FieldLabel htmlFor={`${uid}-slug`}>Slug Override</FieldLabel>
              <Input
                id={`${uid}-slug`}
                value={slug}
                aria-invalid={Boolean(fieldErrors.slug)}
                onChange={(e) => {
                  setSlug(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, slug: undefined }));
                }}
                placeholder="optional"
                className="font-mono text-xs"
              />
              {fieldErrors.slug ? <FieldError>{fieldErrors.slug}</FieldError> : null}
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-file`}>Load File</FieldLabel>
              <Input
                id={`${uid}-file`}
                type="file"
                accept=".yaml,.yml,.json"
                onChange={(e) => void handleFileUpload(e)}
                className="text-xs"
              />
            </Field>
          </div>

          <Field data-invalid={Boolean(fieldErrors.content)}>
            <FieldLabel htmlFor={`${uid}-content`}>Definition Content</FieldLabel>
            <Textarea
              id={`${uid}-content`}
              rows={10}
              value={content}
              aria-invalid={Boolean(fieldErrors.content)}
              onChange={(e) => {
                setContent(e.target.value);
                setFieldErrors((prev) => ({ ...prev, content: undefined }));
              }}
              placeholder="Paste pipeline YAML or JSON definition here..."
              className="font-mono text-xs"
            />
            {fieldErrors.content ? <FieldError>{fieldErrors.content}</FieldError> : null}
          </Field>

          <Field orientation="horizontal">
            <Checkbox
              id={`${uid}-overwrite`}
              checked={overwrite}
              onCheckedChange={(checked) => setOverwrite(checked === true)}
            />
            <FieldContent>
              <FieldLabel htmlFor={`${uid}-overwrite`} className="text-xs font-normal">
                Overwrite existing pipeline with the same filename
              </FieldLabel>
            </FieldContent>
          </Field>
        </FieldGroup>

        {submitError ? (
          <Alert variant="destructive">
            <AlertDescription>{submitError}</AlertDescription>
          </Alert>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? "Importing..." : "Import Pipeline"}
          </Button>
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
      maxWidthClass="sm:max-w-2xl"
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <Tabs
            value={exported.format}
            onValueChange={(value) => onSwitchFormat(value as "yaml" | "json")}
          >
            <TabsList>
              <TabsTrigger value="yaml">YAML</TabsTrigger>
              <TabsTrigger value="json">JSON</TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => void handleCopy()}>
              <Copy data-icon="inline-start" aria-hidden="true" />
              {copied ? "Copied" : "Copy"}
            </Button>
            <Button type="button" size="sm" onClick={handleDownload}>
              <Download data-icon="inline-start" aria-hidden="true" />
              Download {exported.format.toUpperCase()}
            </Button>
          </div>
        </div>

        <pre className="max-h-96 overflow-auto rounded-md border border-border bg-background p-3 font-mono text-xs text-foreground">
          {exported.content}
        </pre>
      </div>
    </Modal>
  );
}
