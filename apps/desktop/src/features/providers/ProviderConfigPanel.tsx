"use client";

import React, { useEffect, useId, useState } from "react";
import { CheckCircle2, Play, RotateCcw, Save, XCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import {
  ANTIGRAVITY_EFFORT_OPTIONS,
  ANTIGRAVITY_MODEL_OPTIONS,
  isPresetAntigravityModel,
  KIRO_EFFORT_OPTIONS,
  SENTINEL_CLI_DEFAULT,
  SENTINEL_CUSTOM_MODEL,
} from "@/features/providers/antigravity-options";
import {
  hasErrors,
  validateRequired,
  validateTimeoutSeconds,
  type FieldErrors,
} from "@/lib/form-validation";
import { cn } from "@/lib/utils";
import type {
  EffortLevel,
  OutputFormat,
  PermissionProfile,
  ProviderInfo,
  ProviderLogEntry,
  ProviderTestResult,
} from "@/types/vsp";

export interface ProviderConfigSavePayload {
  scope: "global" | "project";
  name: string;
  executable: string;
  enabled: boolean;
  permission_profile: PermissionProfile;
  timeout_seconds: number;
  working_dir: string | null;
  default_args: string[];
  model: string | null;
  effort: EffortLevel | null;
  args_template: string[];
  use_stdin: boolean;
}

interface ProviderConfigPanelProps {
  provider: ProviderInfo;
  logs: ProviderLogEntry[];
  onSaveConfig: (providerId: string, payload: ProviderConfigSavePayload) => Promise<void>;
  onResetOverride: (providerId: string) => Promise<void>;
  onCheckStatus: (providerId: string) => Promise<void>;
  onTestProvider: (
    providerId: string,
    payload: {
      prompt: string;
      permission_profile: PermissionProfile;
      timeout_seconds: number;
      output_format: OutputFormat;
    },
  ) => Promise<ProviderTestResult>;
}

const CAPABILITY_LABELS: { key: keyof ProviderInfo["capabilities"]; label: string }[] = [
  { key: "non_interactive", label: "Non-interactive" },
  { key: "structured_output", label: "Structured JSON" },
  { key: "session_resume", label: "Session Resume" },
  { key: "tool_restriction", label: "Tool Restriction" },
  { key: "auth_check", label: "Auth Check" },
  { key: "stdin_prompt", label: "Stdin Prompt" },
];

type ConfigFieldKey = "name" | "timeoutSeconds" | "customModel" | "argsTemplate" | "testPrompt";

export function ProviderConfigPanel({
  provider,
  logs,
  onSaveConfig,
  onResetOverride,
  onCheckStatus,
  onTestProvider,
}: ProviderConfigPanelProps) {
  const uid = useId();
  const isAntigravity = provider.adapter_type === "antigravity";
  const supportsEffort =
    provider.adapter_type === "antigravity" || provider.adapter_type === "kiro";
  const effortOptions = isAntigravity ? ANTIGRAVITY_EFFORT_OPTIONS : KIRO_EFFORT_OPTIONS;

  const [scope, setScope] = useState<"global" | "project">(
    provider.scope === "global" ? "global" : "project",
  );
  const [name, setName] = useState(provider.name);
  const [executable, setExecutable] = useState(provider.executable);
  const [enabled, setEnabled] = useState(provider.enabled);
  const [permissionProfile, setPermissionProfile] = useState<PermissionProfile>(
    provider.permission_profile,
  );
  const [timeoutSeconds, setTimeoutSeconds] = useState(String(provider.timeout_seconds));
  const [workingDir, setWorkingDir] = useState(provider.working_dir ?? "");
  const [defaultArgsText, setDefaultArgsText] = useState(provider.default_args.join("\n"));

  const [model, setModel] = useState(provider.model ?? "");
  const [modelChoice, setModelChoice] = useState<string>(() => {
    if (!provider.model) return SENTINEL_CLI_DEFAULT;
    return isPresetAntigravityModel(provider.model) ? provider.model : SENTINEL_CUSTOM_MODEL;
  });
  const [effort, setEffort] = useState<string>(provider.effort ?? SENTINEL_CLI_DEFAULT);

  const [argsTemplateText, setArgsTemplateText] = useState(provider.args_template.join("\n"));
  const [useStdin, setUseStdin] = useState(provider.use_stdin);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors<ConfigFieldKey>>({});
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [testPrompt, setTestPrompt] = useState("Reply with OK.");
  const [testResult, setTestResult] = useState<ProviderTestResult | null>(null);
  const [activeLog, setActiveLog] = useState<ProviderLogEntry | null>(null);

  useEffect(() => {
    setScope(provider.scope === "global" ? "global" : "project");
    setName(provider.name);
    setExecutable(provider.executable);
    setEnabled(provider.enabled);
    setPermissionProfile(provider.permission_profile);
    setTimeoutSeconds(String(provider.timeout_seconds));
    setWorkingDir(provider.working_dir ?? "");
    setDefaultArgsText(provider.default_args.join("\n"));
    setModel(provider.model ?? "");
    setModelChoice(
      !provider.model
        ? SENTINEL_CLI_DEFAULT
        : isPresetAntigravityModel(provider.model)
          ? provider.model
          : SENTINEL_CUSTOM_MODEL,
    );
    setEffort(provider.effort ?? SENTINEL_CLI_DEFAULT);
    setArgsTemplateText(provider.args_template.join("\n"));
    setUseStdin(provider.use_stdin);
    setFieldErrors({});
    setTestResult(null);
    setActiveLog(null);
    setFeedback(null);
    setError(null);
  }, [provider]);

  const clearFieldError = (key: ConfigFieldKey) => {
    setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };

  const resolvedModelValue = (): string | null => {
    if (isAntigravity) {
      if (modelChoice === SENTINEL_CLI_DEFAULT) return null;
      if (modelChoice === SENTINEL_CUSTOM_MODEL) return model.trim() || null;
      return modelChoice;
    }
    return model.trim() || null;
  };

  const resolvedEffortValue = (): EffortLevel | null => {
    if (!supportsEffort || effort === SENTINEL_CLI_DEFAULT) return null;
    return effort as EffortLevel;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: FieldErrors<ConfigFieldKey> = {
      name:
        provider.scope === "project_custom"
          ? validateRequired(name, "Display name")
          : undefined,
      timeoutSeconds: validateTimeoutSeconds(timeoutSeconds),
      customModel:
        isAntigravity && modelChoice === SENTINEL_CUSTOM_MODEL
          ? validateRequired(model, "Custom model ID")
          : undefined,
      argsTemplate:
        provider.adapter_type === "generic" && !useStdin && !argsTemplateText.trim()
          ? "Provide argument tokens or enable stdin prompt delivery."
          : undefined,
    };

    if (hasErrors(nextErrors)) {
      setFieldErrors((prev) => ({ ...prev, ...nextErrors }));
      return;
    }

    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      await onSaveConfig(provider.id, {
        scope: provider.scope === "project_custom" ? "project" : scope,
        name: name.trim() || provider.name,
        executable: executable.trim(),
        enabled,
        permission_profile: permissionProfile,
        timeout_seconds: Number(timeoutSeconds),
        working_dir: workingDir.trim() || null,
        default_args: defaultArgsText
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean),
        model: resolvedModelValue(),
        effort: resolvedEffortValue(),
        args_template: argsTemplateText
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean),
        use_stdin: useStdin,
      });
      setFeedback("Configuration saved.");
      setTimeout(() => setFeedback(null), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save provider config.");
    } finally {
      setSaving(false);
    }
  };

  const handleCheck = async () => {
    setChecking(true);
    setError(null);
    try {
      await onCheckStatus(provider.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to check provider.");
    } finally {
      setChecking(false);
    }
  };

  const handleRunTest = async () => {
    const promptError = validateRequired(testPrompt, "Test prompt");
    const timeoutError = validateTimeoutSeconds(timeoutSeconds);
    if (promptError || timeoutError) {
      setFieldErrors((prev) => ({
        ...prev,
        testPrompt: promptError,
        timeoutSeconds: timeoutError,
      }));
      return;
    }

    setTesting(true);
    setError(null);
    try {
      const res = await onTestProvider(provider.id, {
        prompt: testPrompt.trim(),
        permission_profile: permissionProfile,
        timeout_seconds: Number(timeoutSeconds),
        output_format: "text",
      });
      setTestResult(res);
      setActiveLog(res.log_entry);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Provider test failed.");
    } finally {
      setTesting(false);
    }
  };

  const inspectedLog = activeLog ?? logs[0] ?? null;
  const supportedCaps = CAPABILITY_LABELS.filter(({ key }) => provider.capabilities[key]);

  return (
    <div className="flex h-full flex-col overflow-y-auto px-6 py-6">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-8">
        {/* Provider Header & Status */}
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-foreground">{provider.name}</h2>
                <Badge variant="outline" className="font-mono text-xs">
                  {provider.adapter_type}
                </Badge>
                <Badge variant="secondary">
                  {provider.scope === "global"
                    ? "Global"
                    : provider.scope === "project_override"
                      ? "Project override"
                      : "Project custom"}
                </Badge>
                {provider.optional ? (
                  <span className="text-xs text-muted-foreground">Optional</span>
                ) : null}
              </div>
              <p className="font-mono text-xs text-muted-foreground">
                {provider.status.executable_path ?? "Executable not detected on PATH"}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {provider.scope === "project_override" ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void onResetOverride(provider.id)}
                >
                  <RotateCcw data-icon="inline-start" aria-hidden="true" />
                  Revert to Global
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={checking}
                onClick={() => void handleCheck()}
              >
                {checking ? "Checking..." : "Check Version & Auth"}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 border-y border-border py-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1 text-xs">
              <span className="text-muted-foreground">Installation</span>
              <span className="flex items-center gap-1.5 font-medium text-foreground">
                {provider.status.installed ? (
                  <>
                    <CheckCircle2 className="size-3.5 text-emerald-400" aria-hidden="true" />
                    <span>Detected ({provider.status.source})</span>
                  </>
                ) : (
                  <>
                    <XCircle className="size-3.5 text-amber-400" aria-hidden="true" />
                    <span>Not detected</span>
                  </>
                )}
              </span>
            </div>

            <div className="flex flex-col gap-1 text-xs">
              <span className="text-muted-foreground">CLI Version</span>
              <span className="truncate font-mono text-foreground">
                {provider.status.version ?? "Unknown"}
              </span>
            </div>

            <div className="flex flex-col gap-1 text-xs">
              <span className="text-muted-foreground">Authentication</span>
              <span className="truncate text-foreground">
                {!provider.status.auth_supported
                  ? "Managed by CLI"
                  : provider.status.authenticated === true
                    ? provider.status.auth_details || "Authenticated"
                    : provider.status.authenticated === false
                      ? provider.status.auth_details || "Not authenticated"
                      : "Unchecked"}
              </span>
            </div>
          </div>

          {supportedCaps.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              Capabilities:{" "}
              <span className="text-foreground">
                {supportedCaps.map((c) => c.label).join(" · ")}
              </span>
            </p>
          ) : null}
        </section>

        {/* Configuration Form */}
        <form onSubmit={(e) => void handleSave(e)} noValidate className="flex flex-col gap-5">
          <div className="flex items-center justify-between gap-4">
            <h3 className="text-sm font-medium text-foreground">
              Execution &amp; Permission Settings
            </h3>

            <Field orientation="horizontal" className="w-auto">
              <Checkbox
                id={`${uid}-enabled`}
                checked={enabled}
                onCheckedChange={(checked) => setEnabled(checked === true)}
              />
              <FieldLabel htmlFor={`${uid}-enabled`} className="text-xs font-medium">
                Enabled
              </FieldLabel>
            </Field>
          </div>

          <FieldGroup className="gap-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor={`${uid}-exec`}>Executable Path Override</FieldLabel>
                <Input
                  id={`${uid}-exec`}
                  value={executable}
                  onChange={(e) => setExecutable(e.target.value)}
                  placeholder="Auto-detected if blank"
                  className="font-mono text-xs"
                />
                <FieldDescription className="text-xs">
                  Leave empty to resolve the CLI from PATH or default install paths.
                </FieldDescription>
              </Field>

              {provider.scope !== "project_custom" ? (
                <Field>
                  <FieldLabel htmlFor={`${uid}-scope`}>Save Scope</FieldLabel>
                  <Select
                    value={scope}
                    onValueChange={(value) => setScope(value as "global" | "project")}
                  >
                    <SelectTrigger id={`${uid}-scope`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="project">Project Override</SelectItem>
                        <SelectItem value="global">Global Settings</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              ) : (
                <Field data-invalid={Boolean(fieldErrors.name)}>
                  <FieldLabel htmlFor={`${uid}-name`}>Display Name</FieldLabel>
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
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                      <SelectItem value="read-only">read-only (Safest)</SelectItem>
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
                ) : (
                  <FieldDescription className="text-xs">Allowed range: 5 to 3600s.</FieldDescription>
                )}
              </Field>
            </div>

            {/* Model and Reasoning Effort row */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {isAntigravity ? (
                <Field data-invalid={Boolean(fieldErrors.customModel)}>
                  <FieldLabel htmlFor={`${uid}-model`}>Model</FieldLabel>
                  <Select
                    value={modelChoice}
                    onValueChange={(value) => {
                      setModelChoice(value);
                      if (value !== SENTINEL_CUSTOM_MODEL) {
                        clearFieldError("customModel");
                        setModel(value === SENTINEL_CLI_DEFAULT ? "" : value);
                      }
                    }}
                  >
                    <SelectTrigger
                      id={`${uid}-model`}
                      aria-invalid={Boolean(fieldErrors.customModel)}
                      className="w-full"
                    >
                      <SelectValue placeholder="Select Antigravity model" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectLabel>Default</SelectLabel>
                        <SelectItem value={SENTINEL_CLI_DEFAULT}>CLI default</SelectItem>
                      </SelectGroup>
                      <SelectGroup>
                        <SelectLabel>Antigravity CLI Models</SelectLabel>
                        {ANTIGRAVITY_MODEL_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                        <SelectItem value={SENTINEL_CUSTOM_MODEL}>Custom model ID...</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  {modelChoice === SENTINEL_CUSTOM_MODEL ? (
                    <Input
                      id={`${uid}-model-custom`}
                      aria-label="Custom model ID"
                      aria-invalid={Boolean(fieldErrors.customModel)}
                      value={model}
                      onChange={(e) => {
                        setModel(e.target.value);
                        clearFieldError("customModel");
                      }}
                      placeholder="gemini-4-neon-high"
                      className="mt-1 font-mono text-xs"
                    />
                  ) : null}
                  {fieldErrors.customModel ? (
                    <FieldError>{fieldErrors.customModel}</FieldError>
                  ) : (
                    <FieldDescription className="text-xs">
                      Passed as --model when invoking agy.
                    </FieldDescription>
                  )}
                </Field>
              ) : (
                <Field>
                  <FieldLabel htmlFor={`${uid}-model`}>Model (optional)</FieldLabel>
                  <Input
                    id={`${uid}-model`}
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="CLI default"
                    className="font-mono text-xs"
                  />
                  <FieldDescription className="text-xs">
                    Leave blank to use the CLI default model.
                  </FieldDescription>
                </Field>
              )}

              {supportsEffort ? (
                <Field>
                  <FieldLabel htmlFor={`${uid}-effort`}>Reasoning Effort</FieldLabel>
                  <Select value={effort} onValueChange={setEffort}>
                    <SelectTrigger id={`${uid}-effort`} className="w-full">
                      <SelectValue placeholder="CLI default" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value={SENTINEL_CLI_DEFAULT}>CLI default</SelectItem>
                        {effortOptions.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <FieldDescription className="text-xs">
                    Passed as --effort when starting the session.
                  </FieldDescription>
                </Field>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor={`${uid}-workdir`}>Working Directory</FieldLabel>
                <Input
                  id={`${uid}-workdir`}
                  value={workingDir}
                  onChange={(e) => setWorkingDir(e.target.value)}
                  placeholder="Project root"
                  className="font-mono text-xs"
                />
                <FieldDescription className="text-xs">
                  Relative to the project root folder.
                </FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor={`${uid}-extra-args`}>Extra Arguments</FieldLabel>
                <Textarea
                  id={`${uid}-extra-args`}
                  rows={2}
                  value={defaultArgsText}
                  onChange={(e) => setDefaultArgsText(e.target.value)}
                  placeholder="--verbose"
                  className="font-mono text-xs"
                />
                <FieldDescription className="text-xs">One CLI argument per line.</FieldDescription>
              </Field>
            </div>

            {provider.adapter_type === "generic" ? (
              <FieldGroup className="gap-3 rounded-lg border border-border bg-card p-3.5">
                <Field data-invalid={Boolean(fieldErrors.argsTemplate)}>
                  <FieldLabel htmlFor={`${uid}-args-tpl`}>Generic Args Template</FieldLabel>
                  <Textarea
                    id={`${uid}-args-tpl`}
                    rows={2}
                    value={argsTemplateText}
                    aria-invalid={Boolean(fieldErrors.argsTemplate)}
                    onChange={(e) => {
                      setArgsTemplateText(e.target.value);
                      clearFieldError("argsTemplate");
                    }}
                    className="font-mono text-xs"
                  />
                  {fieldErrors.argsTemplate ? (
                    <FieldError>{fieldErrors.argsTemplate}</FieldError>
                  ) : (
                    <FieldDescription className="text-xs">
                      One argument per line. Use {"{prompt}"} when stdin is off.
                    </FieldDescription>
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
                    <FieldLabel htmlFor={`${uid}-stdin`} className="text-xs font-medium">
                      Send prompt on stdin
                    </FieldLabel>
                  </FieldContent>
                </Field>
              </FieldGroup>
            ) : null}
          </FieldGroup>

          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <div className="flex items-center justify-end gap-3">
            {feedback ? (
              <span role="status" className="text-xs text-emerald-400">
                {feedback}
              </span>
            ) : null}
            <Button type="submit" disabled={saving}>
              <Save data-icon="inline-start" aria-hidden="true" />
              {saving ? "Saving..." : "Save Provider Settings"}
            </Button>
          </div>
        </form>

        <Separator />

        {/* Test Provider (FR-04.9) */}
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-foreground">Test Provider Command</h3>
            <span className="text-xs text-muted-foreground">
              Permission: <span className="text-foreground">{permissionProfile}</span>
            </span>
          </div>

          <Field data-invalid={Boolean(fieldErrors.testPrompt)}>
            <FieldLabel htmlFor={`${uid}-test-prompt`} className="sr-only">
              Test prompt
            </FieldLabel>
            <div className="flex gap-2">
              <Input
                id={`${uid}-test-prompt`}
                value={testPrompt}
                aria-invalid={Boolean(fieldErrors.testPrompt)}
                onChange={(e) => {
                  setTestPrompt(e.target.value);
                  clearFieldError("testPrompt");
                }}
                placeholder="Prompt to send to this CLI..."
              />
              <Button
                type="button"
                variant="secondary"
                disabled={testing || !provider.enabled}
                onClick={() => void handleRunTest()}
              >
                <Play data-icon="inline-start" aria-hidden="true" />
                {testing ? "Running..." : "Run Test Prompt"}
              </Button>
            </div>
            {fieldErrors.testPrompt ? <FieldError>{fieldErrors.testPrompt}</FieldError> : null}
          </Field>

          {testResult ? (
            <Alert variant={testResult.success ? "default" : "destructive"}>
              <AlertDescription className="flex w-full flex-col gap-2">
                <span className="font-mono text-xs text-foreground">
                  exit_code={testResult.exit_code} · {testResult.duration_ms}ms
                  {testResult.timed_out ? " · TIMED OUT" : ""}
                </span>
                <pre className="max-h-40 overflow-auto rounded-md border border-border bg-background p-2.5 font-mono text-xs text-foreground">
                  {testResult.parsed_text || "(no output)"}
                </pre>
              </AlertDescription>
            </Alert>
          ) : null}
        </section>

        <Separator />

        {/* Execution Logs (FR-04.10) */}
        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-medium text-foreground">Execution Logs ({logs.length})</h3>

          {logs.length === 0 ? (
            <Empty className="border border-dashed border-border py-8">
              <EmptyHeader>
                <EmptyTitle className="text-sm">No execution logs yet</EmptyTitle>
                <EmptyDescription className="text-xs">
                  Run a provider test prompt or execute a skill to inspect CLI output here.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              <ul className="flex flex-col gap-1.5 lg:col-span-1">
                {logs.map((entry) => {
                  const selected = inspectedLog?.id === entry.id;
                  return (
                    <li key={entry.id}>
                      <button
                        type="button"
                        onClick={() => setActiveLog(entry)}
                        aria-current={selected ? "true" : undefined}
                        className={cn(
                          "flex w-full flex-col gap-1 rounded-md border px-3 py-2 text-left text-xs transition-colors",
                          selected
                            ? "border-primary bg-secondary text-foreground"
                            : "border-border bg-card text-foreground hover:bg-muted",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">
                            {entry.kind === "skill_test"
                              ? `Skill: ${entry.skill_name ?? "unknown"}`
                              : "Provider Test"}
                          </span>
                          <span
                            className={cn(
                              "font-mono text-xs",
                              entry.exit_code === 0 ? "text-emerald-400" : "text-destructive",
                            )}
                          >
                            exit {entry.exit_code}
                          </span>
                        </div>
                        <span className="font-mono text-xs text-muted-foreground">
                          {entry.duration_ms}ms · {new Date(entry.created_at).toLocaleTimeString()}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>

              {inspectedLog ? (
                <div className="flex flex-col gap-3 rounded-md border border-border bg-card p-3.5 text-xs lg:col-span-2">
                  <div className="break-all font-mono text-xs text-muted-foreground">
                    $ {inspectedLog.command_preview}
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="font-medium text-muted-foreground">stdout</span>
                    <pre className="max-h-36 overflow-auto rounded border border-border bg-background p-2.5 font-mono text-xs text-foreground">
                      {inspectedLog.stdout || "(empty)"}
                    </pre>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="font-medium text-muted-foreground">stderr</span>
                    <pre className="max-h-28 overflow-auto rounded border border-border bg-background p-2.5 font-mono text-xs text-destructive">
                      {inspectedLog.stderr || "(empty)"}
                    </pre>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
