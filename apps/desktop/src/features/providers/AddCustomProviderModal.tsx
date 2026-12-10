"use client";

import React, { useEffect, useId, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  hasErrors,
  validateRequired,
  validateTimeoutSeconds,
  type FieldErrors,
} from "@/lib/form-validation";
import type { PermissionProfile } from "@/types/vsp";

type CustomProviderFieldKey = "name" | "executable" | "timeoutSeconds" | "argsTemplate";

export function AddCustomProviderModal({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (payload: {
    scope: "global" | "project";
    name: string;
    executable: string;
    permission_profile: PermissionProfile;
    timeout_seconds: number;
    args_template: string[];
    use_stdin: boolean;
  }) => Promise<void>;
}) {
  const uid = useId();
  const [name, setName] = useState("");
  const [executable, setExecutable] = useState("");
  const [scope, setScope] = useState<"global" | "project">("project");
  const [permissionProfile, setPermissionProfile] = useState<PermissionProfile>("read-only");
  const [timeoutSeconds, setTimeoutSeconds] = useState("120");
  const [argsTemplate, setArgsTemplate] = useState("{prompt}");
  const [useStdin, setUseStdin] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<CustomProviderFieldKey>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setName("");
      setExecutable("");
      setScope("project");
      setPermissionProfile("read-only");
      setTimeoutSeconds("120");
      setArgsTemplate("{prompt}");
      setUseStdin(false);
      setFieldErrors({});
      setSubmitError(null);
    }
  }, [open]);

  const clearFieldError = (key: CustomProviderFieldKey) => {
    setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors: FieldErrors<CustomProviderFieldKey> = {
      name: validateRequired(name, "Provider name"),
      executable: validateRequired(executable, "Executable path"),
      timeoutSeconds: validateTimeoutSeconds(timeoutSeconds),
      argsTemplate:
        !useStdin && !argsTemplate.trim()
          ? "Provide argument tokens or enable stdin prompt delivery."
          : undefined,
    };
    if (hasErrors(errors)) {
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const parsedArgs = argsTemplate
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      await onCreate({
        scope,
        name: name.trim(),
        executable: executable.trim(),
        permission_profile: permissionProfile,
        timeout_seconds: Number(timeoutSeconds),
        args_template: parsedArgs,
        use_stdin: useStdin,
      });
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to create custom provider.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add Custom CLI Provider"
      subtitle="Registers a generic CLI adapter with explicit argument tokens and permission level."
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <FieldGroup className="gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field data-invalid={Boolean(fieldErrors.name)}>
              <FieldLabel htmlFor={`${uid}-name`}>Provider Name</FieldLabel>
              <Input
                id={`${uid}-name`}
                value={name}
                aria-invalid={Boolean(fieldErrors.name)}
                onChange={(e) => {
                  setName(e.target.value);
                  clearFieldError("name");
                }}
                placeholder="Local Agent Runner"
              />
              {fieldErrors.name ? <FieldError>{fieldErrors.name}</FieldError> : null}
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-scope`}>Scope</FieldLabel>
              <Select
                value={scope}
                onValueChange={(value) => setScope(value as "global" | "project")}
              >
                <SelectTrigger id={`${uid}-scope`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="project">Project Only</SelectItem>
                    <SelectItem value="global">Global (All Projects)</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          </div>

          <Field data-invalid={Boolean(fieldErrors.executable)}>
            <FieldLabel htmlFor={`${uid}-exec`}>Executable Path or Command</FieldLabel>
            <Input
              id={`${uid}-exec`}
              value={executable}
              aria-invalid={Boolean(fieldErrors.executable)}
              onChange={(e) => {
                setExecutable(e.target.value);
                clearFieldError("executable");
              }}
              placeholder="C:\Tools\my-agent.exe"
              className="font-mono text-xs"
            />
            {fieldErrors.executable ? <FieldError>{fieldErrors.executable}</FieldError> : null}
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${uid}-perm`}>Permission Profile</FieldLabel>
              <Select
                value={permissionProfile}
                onValueChange={(value) => setPermissionProfile(value as PermissionProfile)}
              >
                <SelectTrigger id={`${uid}-perm`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="read-only">read-only</SelectItem>
                    <SelectItem value="workspace-write">workspace-write</SelectItem>
                    <SelectItem value="full-access">full-access</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>

            <Field data-invalid={Boolean(fieldErrors.timeoutSeconds)}>
              <FieldLabel htmlFor={`${uid}-timeout`}>Timeout (seconds)</FieldLabel>
              <Input
                id={`${uid}-timeout`}
                type="number"
                min={5}
                max={3600}
                value={timeoutSeconds}
                aria-invalid={Boolean(fieldErrors.timeoutSeconds)}
                onChange={(e) => {
                  setTimeoutSeconds(e.target.value);
                  clearFieldError("timeoutSeconds");
                }}
              />
              {fieldErrors.timeoutSeconds ? (
                <FieldError>{fieldErrors.timeoutSeconds}</FieldError>
              ) : null}
            </Field>
          </div>

          <Field data-invalid={Boolean(fieldErrors.argsTemplate)}>
            <FieldLabel htmlFor={`${uid}-args`}>Arguments Template</FieldLabel>
            <Textarea
              id={`${uid}-args`}
              rows={3}
              value={argsTemplate}
              aria-invalid={Boolean(fieldErrors.argsTemplate)}
              onChange={(e) => {
                setArgsTemplate(e.target.value);
                clearFieldError("argsTemplate");
              }}
              placeholder={"run\n--prompt\n{prompt}"}
              className="font-mono text-xs"
            />
            {fieldErrors.argsTemplate ? (
              <FieldError>{fieldErrors.argsTemplate}</FieldError>
            ) : (
              <FieldDescription className="text-xs">One argument per line.</FieldDescription>
            )}
          </Field>

          <Field orientation="horizontal">
            <Checkbox
              id={`${uid}-stdin`}
              checked={useStdin}
              onCheckedChange={(checked) => {
                setUseStdin(checked === true);
                clearFieldError("argsTemplate");
              }}
            />
            <FieldContent>
              <FieldLabel htmlFor={`${uid}-stdin`} className="text-xs font-normal">
                Deliver prompt via standard input (stdin) instead of argument placeholder
              </FieldLabel>
            </FieldContent>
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
            {submitting ? "Adding..." : "Add Provider"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
