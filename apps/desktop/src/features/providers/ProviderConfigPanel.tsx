"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, Play, RotateCcw, Save, Shield, Terminal, XCircle } from "lucide-react";
import type {
  OutputFormat,
  PermissionProfile,
  ProviderInfo,
  ProviderLogEntry,
  ProviderTestResult,
} from "@/types/vsp";

interface ProviderConfigPanelProps {
  provider: ProviderInfo;
  logs: ProviderLogEntry[];
  onSaveConfig: (
    providerId: string,
    payload: {
      scope: "global" | "project";
      name: string;
      executable: string;
      enabled: boolean;
      permission_profile: PermissionProfile;
      timeout_seconds: number;
      working_dir: string | null;
      default_args: string[];
      model: string | null;
      args_template: string[];
      use_stdin: boolean;
    },
  ) => Promise<void>;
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

export function ProviderConfigPanel({
  provider,
  logs,
  onSaveConfig,
  onResetOverride,
  onCheckStatus,
  onTestProvider,
}: ProviderConfigPanelProps) {
  const [scope, setScope] = useState<"global" | "project">(
    provider.scope === "global" ? "global" : "project",
  );
  const [name, setName] = useState(provider.name);
  const [executable, setExecutable] = useState(provider.executable);
  const [enabled, setEnabled] = useState(provider.enabled);
  const [permissionProfile, setPermissionProfile] = useState<PermissionProfile>(
    provider.permission_profile,
  );
  const [timeoutSeconds, setTimeoutSeconds] = useState(provider.timeout_seconds);
  const [workingDir, setWorkingDir] = useState(provider.working_dir ?? "");
  const [defaultArgsText, setDefaultArgsText] = useState(provider.default_args.join("\n"));
  const [model, setModel] = useState(provider.model ?? "");
  const [argsTemplateText, setArgsTemplateText] = useState(provider.args_template.join("\n"));
  const [useStdin, setUseStdin] = useState(provider.use_stdin);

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
    setTimeoutSeconds(provider.timeout_seconds);
    setWorkingDir(provider.working_dir ?? "");
    setDefaultArgsText(provider.default_args.join("\n"));
    setModel(provider.model ?? "");
    setArgsTemplateText(provider.args_template.join("\n"));
    setUseStdin(provider.use_stdin);
    setTestResult(null);
    setActiveLog(null);
    setFeedback(null);
    setError(null);
  }, [provider]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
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
        timeout_seconds: Number(timeoutSeconds) || 120,
        working_dir: workingDir.trim() || null,
        default_args: defaultArgsText
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean),
        model: model.trim() || null,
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
    if (!testPrompt.trim()) return;
    setTesting(true);
    setError(null);
    try {
      const res = await onTestProvider(provider.id, {
        prompt: testPrompt.trim(),
        permission_profile: permissionProfile,
        timeout_seconds: Number(timeoutSeconds) || 120,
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

  return (
    <div className="flex h-full flex-col overflow-y-auto p-5">
      <div className="mx-auto w-full max-w-4xl space-y-5">
        {/* Provider Header & Status */}
        <section className="rounded-lg border border-[#252e3f] bg-[#11161f] p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-slate-100">{provider.name}</h2>
                <span className="rounded border border-[#344158] bg-[#171d28] px-2 py-0.5 font-mono text-[11px] text-slate-300">
                  {provider.adapter_type}
                </span>
                <span className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] text-sky-300">
                  {provider.scope === "global"
                    ? "Global Config"
                    : provider.scope === "project_override"
                      ? "Project Override"
                      : "Project Custom"}
                </span>
                {provider.optional ? (
                  <span className="rounded border border-[#252e3f] bg-[#0e131b] px-2 py-0.5 text-[11px] text-slate-400">
                    Optional
                  </span>
                ) : null}
              </div>
              <p className="mt-1 font-mono text-xs text-slate-400">
                {provider.status.executable_path ?? "Executable not detected on PATH"}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {provider.scope === "project_override" ? (
                <button
                  type="button"
                  onClick={() => void onResetOverride(provider.id)}
                  className="flex items-center gap-1.5 rounded border border-[#252e3f] bg-[#151b26] px-2.5 py-1.5 text-xs text-slate-300 hover:bg-[#1c2433]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Revert to Global
                </button>
              ) : null}
              <button
                type="button"
                disabled={checking}
                onClick={() => void handleCheck()}
                className="rounded border border-[#344158] bg-[#171d28] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1f2736] disabled:opacity-50"
              >
                {checking ? "Checking..." : "Check Version & Auth"}
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[#252e3f] pt-3 sm:grid-cols-3">
            <div className="rounded border border-[#252e3f] bg-[#0e131b] p-2.5 text-xs">
              <div className="text-slate-400">Installation</div>
              <div className="mt-1 flex items-center gap-1.5 font-medium text-slate-100">
                {provider.status.installed ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Detected ({provider.status.source})</span>
                  </>
                ) : (
                  <>
                    <XCircle className="h-3.5 w-3.5 text-amber-400" />
                    <span>Not Detected</span>
                  </>
                )}
              </div>
            </div>

            <div className="rounded border border-[#252e3f] bg-[#0e131b] p-2.5 text-xs">
              <div className="text-slate-400">CLI Version</div>
              <div className="mt-1 truncate font-mono text-slate-200">
                {provider.status.version ?? "Unknown"}
              </div>
            </div>

            <div className="rounded border border-[#252e3f] bg-[#0e131b] p-2.5 text-xs">
              <div className="text-slate-400">Authentication</div>
              <div className="mt-1 truncate text-slate-200">
                {!provider.status.auth_supported
                  ? "Managed by CLI"
                  : provider.status.authenticated === true
                    ? provider.status.auth_details || "Authenticated"
                    : provider.status.authenticated === false
                      ? provider.status.auth_details || "Not authenticated"
                      : "Unchecked"}
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {CAPABILITY_LABELS.map(({ key, label }) => {
              const supported = provider.capabilities[key];
              return (
                <span
                  key={key}
                  className={`rounded border px-2 py-0.5 text-[11px] ${
                    supported
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                      : "border-[#252e3f] bg-[#0e131b] text-slate-500"
                  }`}
                >
                  {label}
                </span>
              );
            })}
          </div>
        </section>

        {/* Configuration Form */}
        <form
          onSubmit={(e) => void handleSave(e)}
          className="space-y-4 rounded-lg border border-[#252e3f] bg-[#11161f] p-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Execution & Permission Settings
            </h3>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-200">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="accent-sky-500"
              />
              Enabled
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Executable Path Override
              </label>
              <input
                type="text"
                value={executable}
                onChange={(e) => setExecutable(e.target.value)}
                placeholder="Auto-detected if blank"
                className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
              />
            </div>

            {provider.scope !== "project_custom" ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Save Scope</label>
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value as "global" | "project")}
                  className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                >
                  <option value="project">Project Override</option>
                  <option value="global">Global Settings</option>
                </select>
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Display Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-300">
                <Shield className="h-3.5 w-3.5 text-sky-400" />
                Permission Profile
              </label>
              <select
                value={permissionProfile}
                onChange={(e) => setPermissionProfile(e.target.value as PermissionProfile)}
                className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
              >
                <option value="read-only">read-only (Safest)</option>
                <option value="workspace-write">workspace-write</option>
                <option value="full-access">full-access</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Timeout (seconds)
              </label>
              <input
                type="number"
                min={5}
                max={3600}
                value={timeoutSeconds}
                onChange={(e) => setTimeoutSeconds(Number(e.target.value))}
                className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Model <span className="text-slate-500">(optional)</span>
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="CLI default"
                className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Working Directory <span className="text-slate-500">(relative to project root)</span>
              </label>
              <input
                type="text"
                value={workingDir}
                onChange={(e) => setWorkingDir(e.target.value)}
                placeholder="Project root"
                className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Extra Arguments <span className="text-slate-500">(one per line)</span>
              </label>
              <textarea
                rows={2}
                value={defaultArgsText}
                onChange={(e) => setDefaultArgsText(e.target.value)}
                placeholder="--verbose"
                className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
              />
            </div>
          </div>

          {provider.adapter_type === "generic" ? (
            <div className="space-y-2 rounded border border-[#252e3f] bg-[#0e131b] p-3">
              <label className="block text-xs font-medium text-slate-300">
                Generic Args Template <span className="text-slate-500">(one per line)</span>
              </label>
              <textarea
                rows={2}
                value={argsTemplateText}
                onChange={(e) => setArgsTemplateText(e.target.value)}
                className="w-full rounded border border-[#252e3f] bg-[#0b0e14] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
              />
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={useStdin}
                  onChange={(e) => setUseStdin(e.target.checked)}
                  className="accent-sky-500"
                />
                Send prompt on stdin
              </label>
            </div>
          ) : null}

          {error ? (
            <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-3">
            {feedback ? <span className="text-xs text-emerald-400">{feedback}</span> : null}
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-1.5 rounded bg-sky-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? "Saving..." : "Save Provider Settings"}
            </button>
          </div>
        </form>

        {/* Test Provider (FR-04.9) */}
        <section className="space-y-3 rounded-lg border border-[#252e3f] bg-[#11161f] p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Terminal className="h-3.5 w-3.5" />
              Test Provider Command
            </h3>
            <span className="text-[11px] text-slate-400">
              Permission: <strong className="text-slate-200">{permissionProfile}</strong>
            </span>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={testPrompt}
              onChange={(e) => setTestPrompt(e.target.value)}
              placeholder="Prompt to send to this CLI..."
              className="flex-1 rounded border border-[#252e3f] bg-[#0e131b] px-3 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            />
            <button
              type="button"
              disabled={testing || !provider.enabled}
              onClick={() => void handleRunTest()}
              className="flex items-center gap-1.5 rounded bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
            >
              <Play className="h-3.5 w-3.5" />
              {testing ? "Running..." : "Run Test Prompt"}
            </button>
          </div>

          {testResult ? (
            <div
              className={`rounded border p-3 text-xs ${
                testResult.success
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-100"
                  : "border-rose-500/40 bg-rose-500/10 text-rose-200"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                <span>
                  exit_code={testResult.exit_code} • {testResult.duration_ms}ms
                  {testResult.timed_out ? " • TIMED OUT" : ""}
                </span>
              </div>
              <pre className="mt-2 max-h-40 overflow-auto rounded bg-[#0b0e14] p-2.5 font-mono text-[11px] text-slate-200">
                {testResult.parsed_text || "(no output)"}
              </pre>
            </div>
          ) : null}
        </section>

        {/* Execution Logs (FR-04.10) */}
        <section className="space-y-3 rounded-lg border border-[#252e3f] bg-[#11161f] p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Execution Logs ({logs.length})
          </h3>

          {logs.length === 0 ? (
            <div className="rounded border border-dashed border-[#252e3f] p-4 text-xs text-slate-400">
              No execution logs recorded for this provider yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              <ul className="space-y-1 lg:col-span-1">
                {logs.map((entry) => {
                  const selected = inspectedLog?.id === entry.id;
                  return (
                    <li key={entry.id}>
                      <button
                        type="button"
                        onClick={() => setActiveLog(entry)}
                        className={`w-full rounded border px-2.5 py-2 text-left text-xs ${
                          selected
                            ? "border-sky-500/40 bg-[#17202e]"
                            : "border-[#252e3f] bg-[#0e131b] hover:bg-[#151c28]"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-slate-200">
                            {entry.kind === "skill_test"
                              ? `Skill: ${entry.skill_name ?? "unknown"}`
                              : "Provider Test"}
                          </span>
                          <span
                            className={`font-mono text-[10px] ${
                              entry.exit_code === 0 ? "text-emerald-400" : "text-rose-400"
                            }`}
                          >
                            exit {entry.exit_code}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                          {entry.duration_ms}ms • {new Date(entry.created_at).toLocaleTimeString()}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>

              {inspectedLog ? (
                <div className="space-y-2 rounded border border-[#252e3f] bg-[#0b0e14] p-3 text-xs lg:col-span-2">
                  <div className="break-all font-mono text-[11px] text-slate-400">
                    $ {inspectedLog.command_preview}
                  </div>
                  <div>
                    <div className="mb-1 text-[10px] font-semibold uppercase text-slate-400">
                      stdout
                    </div>
                    <pre className="max-h-36 overflow-auto rounded bg-[#11161f] p-2 font-mono text-[11px] text-slate-200">
                      {inspectedLog.stdout || "(empty)"}
                    </pre>
                  </div>
                  <div>
                    <div className="mb-1 text-[10px] font-semibold uppercase text-slate-400">
                      stderr
                    </div>
                    <pre className="max-h-28 overflow-auto rounded bg-[#11161f] p-2 font-mono text-[11px] text-rose-300">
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
