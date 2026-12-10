"use client";

import React, { useState } from "react";
import { CheckCircle2, Plus, Radar, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { AddCustomProviderModal } from "@/features/providers/AddCustomProviderModal";
import {
  ProviderConfigPanel,
  type ProviderConfigSavePayload,
} from "@/features/providers/ProviderConfigPanel";
import { cn } from "@/lib/utils";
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
      <div className="flex h-full flex-1 items-center justify-center p-8">
        <Empty className="max-w-md border border-border bg-card">
          <EmptyHeader>
            <EmptyTitle>No Active Project</EmptyTitle>
            <EmptyDescription>
              Select or create a project to detect local AI CLIs and manage provider overrides.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    );
  }

  const selectedProvider =
    providers.find((p) => p.id === selectedProviderId) ?? providers[0] ?? null;

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      {/* Provider list rail */}
      <div className="flex w-72 shrink-0 flex-col border-r border-border bg-sidebar">
        <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
          <span className="text-xs font-medium text-muted-foreground">
            CLI Providers ({providers.length})
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={detecting}
              onClick={() => void onDetectAll()}
            >
              <Radar data-icon="inline-start" aria-hidden="true" />
              {detecting ? "Scanning..." : "Detect CLIs"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-xs"
              aria-label="Add custom CLI provider"
              onClick={() => setCustomModalOpen(true)}
            >
              <Plus aria-hidden="true" />
            </Button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          <ul className="flex flex-col gap-1">
            {providers.map((provider) => {
              const active = selectedProvider?.id === provider.id;
              return (
                <li key={provider.id}>
                  <button
                    type="button"
                    onClick={() => onSelectProvider(provider.id)}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "flex w-full flex-col gap-1 rounded-md border px-3 py-2 text-left transition-colors",
                      active
                        ? "border-primary/60 bg-secondary text-foreground"
                        : "border-transparent text-foreground hover:border-border hover:bg-muted/60",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          "truncate text-xs font-medium",
                          active ? "text-primary" : "text-foreground",
                        )}
                      >
                        {provider.name}
                      </span>
                      {provider.status.installed ? (
                        <CheckCircle2
                          className="size-3.5 shrink-0 text-emerald-400"
                          aria-label="Installed"
                        />
                      ) : (
                        <XCircle
                          className="size-3.5 shrink-0 text-muted-foreground"
                          aria-label="Not detected"
                        />
                      )}
                    </div>
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span className="font-mono">{provider.permission_profile}</span>
                      <span className="truncate">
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
      <div className="min-w-0 flex-1 overflow-hidden bg-background">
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
          <div className="flex h-full items-center justify-center p-8">
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No Provider Selected</EmptyTitle>
                <EmptyDescription>
                  Select a CLI provider from the left rail to configure or test it.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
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
