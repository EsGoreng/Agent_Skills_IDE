"use client";

import React, { useEffect, useId, useState } from "react";
import { Play } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Modal } from "@/components/ui/Modal";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { hasErrors, validateRequired, type FieldErrors } from "@/lib/form-validation";
import type {
  OutputFormat,
  PermissionProfile,
  ProviderInfo,
  SkillDocument,
  SkillTestResult,
} from "@/types/vsp";

type SkillTestFieldKey = "providerId" | "userInput";

export function SkillTestModal({
  open,
  skill,
  providers,
  onClose,
  onRunTest,
}: {
  open: boolean;
  skill: SkillDocument | null;
  providers: ProviderInfo[];
  onClose: () => void;
  onRunTest: (payload: {
    provider_id: string;
    user_input: string;
    permission_profile: PermissionProfile;
    output_format: OutputFormat;
  }) => Promise<SkillTestResult>;
}) {
  const uid = useId();
  const availableProviders = providers.filter((p) => p.enabled && p.status.installed);
  const selectableProviders = availableProviders.length > 0 ? availableProviders : providers;

  const [providerId, setProviderId] = useState("");
  const [permissionProfile, setPermissionProfile] = useState<PermissionProfile>("read-only");
  const [userInput, setUserInput] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<SkillTestFieldKey>>({});
  const [running, setRunning] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<SkillTestResult | null>(null);

  useEffect(() => {
    if (open) {
      const firstReady = providers.find((p) => p.enabled && p.status.installed) ?? providers[0];
      setProviderId(firstReady?.id ?? "");
      setPermissionProfile("read-only");
      setUserInput("");
      setFieldErrors({});
      setSubmitError(null);
      setResult(null);
    }
  }, [open, providers]);

  if (!skill) return null;

  const clearFieldError = (key: SkillTestFieldKey) => {
    setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors: FieldErrors<SkillTestFieldKey> = {
      providerId: validateRequired(providerId, "CLI provider"),
      userInput: validateRequired(userInput, "Test input"),
    };
    if (hasErrors(errors)) {
      setFieldErrors(errors);
      return;
    }

    setRunning(true);
    setSubmitError(null);
    try {
      const res = await onRunTest({
        provider_id: providerId,
        user_input: userInput.trim(),
        permission_profile: permissionProfile,
        output_format: "text",
      });
      setResult(res);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Skill test execution failed.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Test Skill: ${skill.name}`}
      subtitle="Runs SKILL.md instructions in isolation through the selected CLI provider."
      maxWidthClass="sm:max-w-2xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="flex flex-col gap-4">
        <FieldGroup className="gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field data-invalid={Boolean(fieldErrors.providerId)}>
              <FieldLabel htmlFor={`${uid}-provider`}>CLI Provider</FieldLabel>
              <Select
                value={providerId}
                onValueChange={(value) => {
                  setProviderId(value);
                  clearFieldError("providerId");
                }}
                disabled={selectableProviders.length === 0}
              >
                <SelectTrigger
                  id={`${uid}-provider`}
                  aria-invalid={Boolean(fieldErrors.providerId)}
                  className="w-full"
                >
                  <SelectValue placeholder="Select CLI provider" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {selectableProviders.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}{" "}
                        {p.status.installed ? `(${p.status.version ?? "ready"})` : "(not detected)"}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              {fieldErrors.providerId ? <FieldError>{fieldErrors.providerId}</FieldError> : null}
            </Field>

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
                    <SelectItem value="read-only">read-only (Default)</SelectItem>
                    <SelectItem value="workspace-write">workspace-write</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          </div>

          <Field data-invalid={Boolean(fieldErrors.userInput)}>
            <FieldLabel htmlFor={`${uid}-input`}>Test Input</FieldLabel>
            <Textarea
              id={`${uid}-input`}
              rows={4}
              value={userInput}
              aria-invalid={Boolean(fieldErrors.userInput)}
              onChange={(e) => {
                setUserInput(e.target.value);
                clearFieldError("userInput");
              }}
              placeholder="Provide sample input or task context to test this skill..."
            />
            {fieldErrors.userInput ? <FieldError>{fieldErrors.userInput}</FieldError> : null}
          </Field>
        </FieldGroup>

        {submitError ? (
          <Alert variant="destructive">
            <AlertDescription>{submitError}</AlertDescription>
          </Alert>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button type="submit" disabled={running || !skill.validation.valid}>
            <Play data-icon="inline-start" aria-hidden="true" />
            {running ? "Running Skill Test..." : "Run Skill Test"}
          </Button>
        </div>

        {result ? (
          <>
            <Separator />
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className={result.success ? "text-emerald-400" : "text-destructive"}>
                  {result.success ? "Test Completed" : "Test Failed"} (exit {result.exit_code})
                </span>
                <span className="font-mono text-muted-foreground">
                  {result.provider_name} · {result.duration_ms}ms
                </span>
              </div>
              <div className="break-all font-mono text-xs text-muted-foreground">
                $ {result.command_preview}
              </div>
              <pre className="max-h-56 overflow-auto rounded-md border border-border bg-background p-3 font-mono text-xs text-foreground">
                {result.parsed_text || result.stderr || "(no output)"}
              </pre>
            </div>
          </>
        ) : null}
      </form>
    </Modal>
  );
}
