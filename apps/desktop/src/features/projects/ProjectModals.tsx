"use client";

import React, { useEffect, useId, useState } from "react";
import { AlertTriangle, FolderOpen } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/Modal";
import { Textarea } from "@/components/ui/textarea";
import { isTauriRuntime, pickLocalDirectory } from "@/lib/api-client";
import {
  hasErrors,
  validateRequired,
  validateSlugOptional,
  type FieldErrors,
} from "@/lib/form-validation";
import type { ProjectImportResult, ProjectSettings, ProjectSummary } from "@/types/vsp";

type CreateProjectFieldKey = "name" | "parentDir" | "folderName";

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
  const uid = useId();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [parentDir, setParentDir] = useState("");
  const [folderName, setFolderName] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<CreateProjectFieldKey>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setName("");
      setDescription("");
      setParentDir("");
      setFolderName("");
      setFieldErrors({});
      setSubmitError(null);
    }
  }, [open]);

  const clearFieldError = (key: CreateProjectFieldKey) => {
    setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };

  const handleBrowse = async () => {
    const picked = await pickLocalDirectory("Select Parent Directory for New Project");
    if (picked) {
      setParentDir(picked);
      clearFieldError("parentDir");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors: FieldErrors<CreateProjectFieldKey> = {
      name: validateRequired(name, "Project name"),
      parentDir: validateRequired(parentDir, "Parent directory"),
      folderName: validateSlugOptional(folderName),
    };
    if (hasErrors(errors)) {
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      await onSubmit({
        name: name.trim(),
        description: description.trim(),
        parent_dir: parentDir.trim(),
        folder_name: folderName.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to create project.");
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
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <FieldGroup className="gap-4">
          <Field data-invalid={Boolean(fieldErrors.name)}>
            <FieldLabel htmlFor={`${uid}-name`}>Project Name</FieldLabel>
            <Input
              id={`${uid}-name`}
              value={name}
              aria-invalid={Boolean(fieldErrors.name)}
              onChange={(e) => {
                setName(e.target.value);
                clearFieldError("name");
              }}
              placeholder="Research Pipeline"
            />
            {fieldErrors.name ? <FieldError>{fieldErrors.name}</FieldError> : null}
          </Field>

          <Field data-invalid={Boolean(fieldErrors.parentDir)}>
            <FieldLabel htmlFor={`${uid}-parent`}>Parent Directory</FieldLabel>
            <div className="flex gap-2">
              <Input
                id={`${uid}-parent`}
                value={parentDir}
                aria-invalid={Boolean(fieldErrors.parentDir)}
                onChange={(e) => {
                  setParentDir(e.target.value);
                  clearFieldError("parentDir");
                }}
                placeholder="E:\Projects\Agents"
                className="font-mono text-xs"
              />
              {isTauriRuntime() ? (
                <Button type="button" variant="outline" onClick={handleBrowse}>
                  <FolderOpen data-icon="inline-start" aria-hidden="true" />
                  Browse
                </Button>
              ) : null}
            </div>
            {fieldErrors.parentDir ? <FieldError>{fieldErrors.parentDir}</FieldError> : null}
          </Field>

          <Field data-invalid={Boolean(fieldErrors.folderName)}>
            <FieldLabel htmlFor={`${uid}-folder`}>Folder Name (optional)</FieldLabel>
            <Input
              id={`${uid}-folder`}
              value={folderName}
              aria-invalid={Boolean(fieldErrors.folderName)}
              onChange={(e) => {
                setFolderName(e.target.value);
                clearFieldError("folderName");
              }}
              placeholder="auto-generated from project name"
              className="font-mono text-xs"
            />
            {fieldErrors.folderName ? <FieldError>{fieldErrors.folderName}</FieldError> : null}
          </Field>

          <Field>
            <FieldLabel htmlFor={`${uid}-desc`}>Description</FieldLabel>
            <Textarea
              id={`${uid}-desc`}
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what skills and pipelines this workspace manages"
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
            {submitting ? "Creating..." : "Create Project"}
          </Button>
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
  const uid = useId();
  const [rootPath, setRootPath] = useState("");
  const [overrideName, setOverrideName] = useState("");
  const [importResult, setImportResult] = useState<ProjectImportResult | null>(null);
  const [rootError, setRootError] = useState<string | undefined>(undefined);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setRootPath("");
      setOverrideName("");
      setImportResult(null);
      setRootError(undefined);
      setSubmitError(null);
    }
  }, [open, mode]);

  const handleBrowse = async () => {
    const picked = await pickLocalDirectory(
      mode === "open" ? "Open Project Directory" : "Import Existing Project Directory",
    );
    if (picked) {
      setRootPath(picked);
      setRootError(undefined);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const pathErr = validateRequired(rootPath, "Project folder path");
    if (pathErr) {
      setRootError(pathErr);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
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
      setSubmitError(err instanceof Error ? err.message : "Operation failed.");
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
        <div className="flex flex-col gap-4">
          <Alert>
            <AlertDescription className="text-foreground">
              Imported <strong>{importResult.project.name}</strong> ({importResult.indexed_skills}{" "}
              skill(s), {importResult.indexed_pipelines} pipeline(s)).
            </AlertDescription>
          </Alert>

          {importResult.security_warnings.length > 0 ? (
            <Alert variant="destructive">
              <AlertTriangle aria-hidden="true" />
              <AlertTitle>Security Review Required</AlertTitle>
              <AlertDescription className="flex flex-col gap-2">
                <ul className="list-disc pl-4">
                  {importResult.security_warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
                {importResult.discovered_scripts.length > 0 ? (
                  <div className="rounded border border-border bg-background p-2 font-mono text-xs text-foreground">
                    {importResult.discovered_scripts.map((s) => (
                      <div key={s}>{s}</div>
                    ))}
                  </div>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="flex justify-end pt-1">
            <Button type="button" onClick={onClose}>
              Continue to Workspace
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <FieldGroup className="gap-4">
            <Field data-invalid={Boolean(rootError)}>
              <FieldLabel htmlFor={`${uid}-root`}>Project Folder Path</FieldLabel>
              <div className="flex gap-2">
                <Input
                  id={`${uid}-root`}
                  value={rootPath}
                  aria-invalid={Boolean(rootError)}
                  onChange={(e) => {
                    setRootPath(e.target.value);
                    if (rootError) setRootError(undefined);
                  }}
                  placeholder="E:\Projects\my-vsp-workspace"
                  className="font-mono text-xs"
                />
                {isTauriRuntime() ? (
                  <Button type="button" variant="outline" onClick={handleBrowse}>
                    <FolderOpen data-icon="inline-start" aria-hidden="true" />
                    Browse
                  </Button>
                ) : null}
              </div>
              {rootError ? <FieldError>{rootError}</FieldError> : null}
            </Field>

            {mode === "import" ? (
              <Field>
                <FieldLabel htmlFor={`${uid}-override`}>
                  Display Name Override (optional)
                </FieldLabel>
                <Input
                  id={`${uid}-override`}
                  value={overrideName}
                  onChange={(e) => setOverrideName(e.target.value)}
                  placeholder="Read from .vsp/config.yaml if omitted"
                />
              </Field>
            ) : null}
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
              {submitting ? "Processing..." : mode === "open" ? "Open Project" : "Import Project"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

type SettingsFieldKey = "name" | "maxConcurrency";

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
  const uid = useId();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [maxConcurrency, setMaxConcurrency] = useState("4");
  const [defaultProvider, setDefaultProvider] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<SettingsFieldKey>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && settings) {
      setName(settings.name);
      setDescription(settings.description);
      setMaxConcurrency(String(settings.max_concurrency));
      setDefaultProvider(settings.default_provider ?? "");
      setFieldErrors({});
      setSubmitError(null);
    }
  }, [open, settings]);

  if (!project || !settings) return null;

  const clearFieldError = (key: SettingsFieldKey) => {
    setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const concurrencyNum = Number(maxConcurrency);
    const errors: FieldErrors<SettingsFieldKey> = {
      name: validateRequired(name, "Project name"),
      maxConcurrency:
        !Number.isInteger(concurrencyNum) || concurrencyNum < 1 || concurrencyNum > 32
          ? "Max parallel nodes must be a whole number from 1 to 32."
          : undefined,
    };
    if (hasErrors(errors)) {
      setFieldErrors(errors);
      return;
    }

    setSaving(true);
    setSubmitError(null);
    try {
      await onSave(project.id, {
        ...settings,
        name: name.trim(),
        description: description.trim(),
        max_concurrency: concurrencyNum,
        default_provider: defaultProvider.trim() || null,
      });
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to save settings.");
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
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel htmlFor={`${uid}-path`}>Workspace Path</FieldLabel>
            <Input
              id={`${uid}-path`}
              value={project.root_path}
              readOnly
              className="font-mono text-xs text-muted-foreground"
            />
          </Field>

          <Field data-invalid={Boolean(fieldErrors.name)}>
            <FieldLabel htmlFor={`${uid}-name`}>Project Name</FieldLabel>
            <Input
              id={`${uid}-name`}
              value={name}
              aria-invalid={Boolean(fieldErrors.name)}
              onChange={(e) => {
                setName(e.target.value);
                clearFieldError("name");
              }}
            />
            {fieldErrors.name ? <FieldError>{fieldErrors.name}</FieldError> : null}
          </Field>

          <Field>
            <FieldLabel htmlFor={`${uid}-desc`}>Description</FieldLabel>
            <Textarea
              id={`${uid}-desc`}
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field data-invalid={Boolean(fieldErrors.maxConcurrency)}>
              <FieldLabel htmlFor={`${uid}-concurrency`}>Max Parallel Nodes</FieldLabel>
              <Input
                id={`${uid}-concurrency`}
                type="number"
                min={1}
                max={32}
                value={maxConcurrency}
                aria-invalid={Boolean(fieldErrors.maxConcurrency)}
                onChange={(e) => {
                  setMaxConcurrency(e.target.value);
                  clearFieldError("maxConcurrency");
                }}
              />
              {fieldErrors.maxConcurrency ? (
                <FieldError>{fieldErrors.maxConcurrency}</FieldError>
              ) : (
                <FieldDescription className="text-xs">1 to 32 concurrent nodes.</FieldDescription>
              )}
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-default-prov`}>Default Provider</FieldLabel>
              <Input
                id={`${uid}-default-prov`}
                value={defaultProvider}
                onChange={(e) => setDefaultProvider(e.target.value)}
                placeholder="e.g. global-antigravity"
                className="font-mono text-xs"
              />
            </Field>
          </div>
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
          <Button type="submit" disabled={saving}>
            {saving ? "Saving..." : "Save Settings"}
          </Button>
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
  const uid = useId();
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [confirmPath, setConfirmPath] = useState("");
  const [confirmError, setConfirmError] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDeleteFiles(false);
      setConfirmPath("");
      setConfirmError(undefined);
      setSubmitError(null);
    }
  }, [open]);

  if (!project) return null;

  const canSubmit = !deleteFiles || confirmPath.trim() === project.name;

  const handleConfirm = async () => {
    if (deleteFiles && confirmPath.trim() !== project.name) {
      setConfirmError(`Type "${project.name}" exactly to confirm disk deletion.`);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      await onConfirm(project.id, deleteFiles);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to remove project.");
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
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1 rounded-md border border-border bg-background p-3 text-xs">
          <span className="font-medium text-foreground">{project.name}</span>
          <span className="font-mono text-muted-foreground">{project.root_path}</span>
        </div>

        <Field orientation="horizontal" className="rounded-md border border-destructive/40 p-3">
          <Checkbox
            id={`${uid}-delete-files`}
            checked={deleteFiles}
            onCheckedChange={(checked) => {
              setDeleteFiles(checked === true);
              setConfirmError(undefined);
            }}
          />
          <FieldContent>
            <FieldLabel htmlFor={`${uid}-delete-files`} className="text-xs font-normal">
              Also permanently delete all project files on disk (<code>skills/</code>,{" "}
              <code>pipelines/</code>, <code>.vsp/</code>).
            </FieldLabel>
          </FieldContent>
        </Field>

        {deleteFiles ? (
          <Field data-invalid={Boolean(confirmError)}>
            <FieldLabel htmlFor={`${uid}-confirm`}>
              Type project name <code>{project.name}</code> to confirm disk deletion
            </FieldLabel>
            <Input
              id={`${uid}-confirm`}
              value={confirmPath}
              aria-invalid={Boolean(confirmError)}
              onChange={(e) => {
                setConfirmPath(e.target.value);
                if (confirmError) setConfirmError(undefined);
              }}
              placeholder={project.name}
            />
            {confirmError ? <FieldError>{confirmError}</FieldError> : null}
          </Field>
        ) : null}

        {submitError ? (
          <Alert variant="destructive">
            <AlertDescription>{submitError}</AlertDescription>
          </Alert>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={!canSubmit || submitting}
            onClick={handleConfirm}
          >
            {submitting
              ? "Removing..."
              : deleteFiles
                ? "Delete Project & Files"
                : "Remove from Registry"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
