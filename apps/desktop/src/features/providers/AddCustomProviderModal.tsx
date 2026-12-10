"use client";

import React, { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import type { PermissionProfile } from "@/types/vsp";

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
  const [name, setName] = useState("");
  const [executable, setExecutable] = useState("");
  const [scope, setScope] = useState<"global" | "project">("project");
  const [permissionProfile, setPermissionProfile] = useState<PermissionProfile>("read-only");
  const [timeoutSeconds, setTimeoutSeconds] = useState(120);
  const [argsTemplate, setArgsTemplate] = useState("{prompt}");
  const [useStdin, setUseStdin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setName("");
      setExecutable("");
      setScope("project");
      setPermissionProfile("read-only");
      setTimeoutSeconds(120);
      setArgsTemplate("{prompt}");
      setUseStdin(false);
      setError(null);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !executable.trim()) {
      setError("Provider name and executable path are required.");
      return;
    }
    setSubmitting(true);
    setError(null);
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
        timeout_seconds: Number(timeoutSeconds) || 120,
        args_template: parsedArgs,
        use_stdin: useStdin,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create custom provider.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add Custom CLI Provider"
      subtitle="Registers a generic CLI adapter with explicit argument array and permission label."
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Provider Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Local Agent Runner"
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Scope</label>
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as "global" | "project")}
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
            >
              <option value="project">Project Only</option>
              <option value="global">Global (All Projects)</option>
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">
            Executable Path or Command
          </label>
          <input
            type="text"
            value={executable}
            onChange={(e) => setExecutable(e.target.value)}
            placeholder="C:\\Tools\\my-agent.exe"
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Permission Profile
            </label>
            <select
              value={permissionProfile}
              onChange={(e) => setPermissionProfile(e.target.value as PermissionProfile)}
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            >
              <option value="read-only">read-only</option>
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
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">
            Arguments Template <span className="text-slate-500">(one argument per line)</span>
          </label>
          <textarea
            rows={3}
            value={argsTemplate}
            onChange={(e) => setArgsTemplate(e.target.value)}
            placeholder={"run\n--prompt\n{prompt}"}
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={useStdin}
            onChange={(e) => setUseStdin(e.target.checked)}
            className="accent-sky-500"
          />
          Deliver prompt via standard input (stdin) instead of argument placeholder
        </label>

        {error ? (
          <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-[#252e3f] px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-[#171d28]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded bg-sky-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
          >
            {submitting ? "Adding..." : "Add Provider"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
