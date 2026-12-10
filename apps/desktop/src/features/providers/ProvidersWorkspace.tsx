"use client";

import React, { useState } from "react";
import { CheckCircle2, Plus, Radar, XCircle } from "lucide-react";
import { AddCustomProviderModal } from "@/features/providers/AddCustomProviderModal";
import { ProviderConfigPanel } from "@/features/providers/ProviderConfigPanel";
import type {
  OutputFormat,
  PermissionProfile,
  ProjectSummary,
  ProviderInfo,
  ProviderLogEntry,
  ProviderTestResult,
} from "@/types/vsp";

interface ProvidersWorkspaceProps {
  project: ProjectSummary | null;
  providers: ProviderInfo[];
  selectedProviderId: string | null;
  logs: ProviderLogEntry[];
  detecting: boolean;
  onSelectProvider: (providerId: string) => void;
  onDetectAll: () => Promise<void>;
  onCreateCustom: (payload: {
    scope: "global" | "project";
    name: string;
    executable: string;
    permission_profile: PermissionProfile;
    timeout_seconds: number;
    args_template: string[];
    use_stdin: boolean;
  }) => Promise<void>;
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

export function ProvidersWorkspace({
  project,
  providers,
  selectedProviderId,
  logs,
  detecting,
  onSelectProvider,
  onDetectAll,
  onCreateCustom,
  onSaveConfig,
  onResetOverride,
  onCheckStatus,
  onTestProvider,
}: ProvidersWorkspaceProps) {
  const [customModalOpen, setCustomModalOpen] = useState(false);

  if (!project) {
    return (
      <div className="flex h-full flex-1 items-center justify-center p-8 text-center">
        <div className="max-w-md space-y-2 rounded-lg border border-[#252e3f] bg-[#11161f] p-6">
          <h3 className="text-sm font-semibold text-slate-100">No Active Project</h3>
          <p className="text-xs leading-relaxed text-slate-400">
            Select or create a project to detect local AI CLIs and manage provider overrides.
          </p>
        </div>
      </div>
    );
  }

  const selectedProvider =
    providers.find((p) => p.id === selectedProviderId) ?? providers[0] ?? null;

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      {/* Provider list rail */}
      <div className="flex w-72 shrink-0 flex-col border-r border-[#252e3f] bg-[#0e131b]">
        <div className="flex items-center justify-between border-b border-[#252e3f] px-3 py-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            CLI Providers ({providers.length})
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={detecting}
              onClick={() => void onDetectAll()}
              className="flex items-center gap-1 rounded bg-sky-500/15 px-2 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
            >
              <Radar className="h-3.5 w-3.5" />
              {detecting ? "Scanning..." : "Detect CLIs"}
            </button>
            <button
              type="button"
              onClick={() => setCustomModalOpen(true)}
              title="Add Custom CLI"
              className="rounded border border-[#252e3f] bg-[#151b26] p-1 text-slate-300 hover:bg-[#1b2230]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          <ul className="space-y-1">
            {providers.map((provider) => {
              const active = selectedProvider?.id === provider.id;
              return (
                <li key={provider.id}>
                  <button
                    type="button"
                    onClick={() => onSelectProvider(provider.id)}
                    className={`w-full rounded-md border px-2.5 py-2 text-left transition-colors ${
                      active
                        ? "border-sky-500/40 bg-[#17202e]"
                        : "border-transparent hover:border-[#252e3f] hover:bg-[#141a24]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`truncate text-xs font-medium ${
                          active ? "text-sky-300" : "text-slate-200"
                        }`}
                      >
                        {provider.name}
                      </span>
                      {provider.status.installed ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      )}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10px]">
                      <span className="font-mono text-slate-400">{provider.permission_profile}</span>
                      <span className="text-slate-500">
                        {provider.status.version ?? (provider.optional ? "Optional" : "Missing")}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {/* Config & Test Pane */}
      <div className="min-w-0 flex-1 overflow-hidden bg-[#0b0e14]">
        {selectedProvider ? (
          <ProviderConfigPanel
            provider={selectedProvider}
            logs={logs}
            onSaveConfig={onSaveConfig}
            onResetOverride={onResetOverride}
            onCheckStatus={onCheckStatus}
            onTestProvider={onTestProvider}
          />
        ) : (
          <div className="flex h-full items-center justify-center p-8 text-xs text-slate-400">
            Select a CLI provider to configure or test.
          </div>
        )}
      </div>

      <AddCustomProviderModal
        open={customModalOpen}
        onClose={() => setCustomModalOpen(false)}
        onCreate={onCreateCustom}
      />
    </div>
  );
}
