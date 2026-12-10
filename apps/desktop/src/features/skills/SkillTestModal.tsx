"use client";

import React, { useEffect, useState } from "react";
import { Play, Shield } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import type {
  OutputFormat,
  PermissionProfile,
  ProviderInfo,
  SkillDocument,
  SkillTestResult,
} from "@/types/vsp";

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
  const availableProviders = providers.filter((p) => p.enabled && p.status.installed);
  const selectableProviders = availableProviders.length > 0 ? availableProviders : providers;

  const [providerId, setProviderId] = useState("");
  const [permissionProfile, setPermissionProfile] = useState<PermissionProfile>("read-only");
  const [userInput, setUserInput] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SkillTestResult | null>(null);

  useEffect(() => {
    if (open) {
      const firstReady = providers.find((p) => p.enabled && p.status.installed) ?? providers[0];
      setProviderId(firstReady?.id ?? "");
      setPermissionProfile("read-only");
      setUserInput("");
      setError(null);
      setResult(null);
    }
  }, [open, providers]);

  if (!skill) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!providerId || !userInput.trim()) {
      setError("Select a CLI provider and enter test input.");
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const res = await onRunTest({
        provider_id: providerId,
        user_input: userInput.trim(),
        permission_profile: permissionProfile,
        output_format: "text",
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Skill test execution failed.");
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
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">CLI Provider</label>
            <select
              value={providerId}
              onChange={(e) => setProviderId(e.target.value)}
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            >
              {selectableProviders.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} {p.status.installed ? `(${p.status.version ?? "ready"})` : "(not detected)"}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-300">
              <Shield className="h-3.5 w-3.5 text-sky-400" />
              Permission Profile
            </label>
            <select
              value={permissionProfile}
              onChange={(e) => setPermissionProfile(e.target.value as PermissionProfile)}
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            >
              <option value="read-only">read-only (Default)</option>
              <option value="workspace-write">workspace-write</option>
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">Test Input</label>
          <textarea
            rows={4}
            value={userInput}
            onChange={(e) => setUserInput(e.target.value)}
            placeholder="Provide sample input or task context to test this skill..."
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
          />
        </div>

        {error ? (
          <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        ) : null}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-[#252e3f] px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-[#171d28]"
          >
            Close
          </button>
          <button
            type="submit"
            disabled={running || !skill.validation.valid}
            className="flex items-center gap-1.5 rounded bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? "Running Skill Test..." : "Run Skill Test"}
          </button>
        </div>

        {result ? (
          <div className="space-y-2 border-t border-[#252e3f] pt-3">
            <div className="flex items-center justify-between text-xs">
              <span className={result.success ? "text-emerald-300" : "text-rose-300"}>
                {result.success ? "Test Completed" : "Test Failed"} (exit {result.exit_code})
              </span>
              <span className="font-mono text-[11px] text-slate-400">
                {result.provider_name} • {result.duration_ms}ms
              </span>
            </div>
            <div className="break-all font-mono text-[10px] text-slate-500">
              $ {result.command_preview}
            </div>
            <pre className="max-h-56 overflow-auto rounded border border-[#252e3f] bg-[#0b0e14] p-3 font-mono text-[11px] text-slate-200">
              {result.parsed_text || result.stderr || "(no output)"}
            </pre>
          </div>
        ) : null}
      </form>
    </Modal>
  );
}
