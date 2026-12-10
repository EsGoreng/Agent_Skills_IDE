import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProvidersWorkspace } from "@/features/providers/ProvidersWorkspace";
import type { ProjectSummary, ProviderInfo, ProviderLogEntry } from "@/types/vsp";

const PROJECT: ProjectSummary = {
  id: "p1",
  name: "Provider Project",
  description: "Test",
  root_path: "E:/tmp/provider-project",
  created_at: "2026-12-10T00:00:00Z",
  updated_at: "2026-12-10T00:00:00Z",
  skill_count: 1,
  pipeline_count: 0,
};

const PROVIDERS: ProviderInfo[] = [
  {
    id: "global-kiro",
    global_key: "global-kiro",
    name: "Kiro CLI",
    adapter_type: "kiro",
    executable: "C:/Users/Test/kiro-cli.exe",
    enabled: true,
    optional: false,
    scope: "global",
    permission_profile: "read-only",
    timeout_seconds: 120,
    working_dir: null,
    default_args: [],
    model: null,
    effort: null,
    args_template: [],
    use_stdin: false,
    capabilities: {
      non_interactive: true,
      structured_output: true,
      session_resume: true,
      tool_restriction: true,
      auth_check: true,
      stdin_prompt: false,
    },
    status: {
      installed: true,
      executable_path: "C:/Users/Test/kiro-cli.exe",
      source: "path",
      version: "kiro-cli 3.9.0",
      auth_supported: true,
      authenticated: true,
      auth_details: "Logged in",
      checked_at: "2026-12-10T00:00:00Z",
    },
  },
  {
    id: "global-antigravity",
    global_key: "global-antigravity",
    name: "Antigravity CLI",
    adapter_type: "antigravity",
    executable: "agy",
    enabled: true,
    optional: true,
    scope: "global",
    permission_profile: "read-only",
    timeout_seconds: 120,
    working_dir: null,
    default_args: [],
    model: null,
    effort: null,
    args_template: [],
    use_stdin: false,
    capabilities: {
      non_interactive: true,
      structured_output: true,
      session_resume: true,
      tool_restriction: true,
      auth_check: false,
      stdin_prompt: true,
    },
    status: {
      installed: true,
      executable_path: "C:/Users/Test/agy.exe",
      source: "path",
      version: "1.5.26",
      auth_supported: false,
      authenticated: null,
      auth_details: "Managed by CLI",
      checked_at: "2026-12-10T00:00:00Z",
    },
  },
];

const LOGS: ProviderLogEntry[] = [
  {
    id: "log-1",
    provider_id: "global-kiro",
    provider_name: "Kiro CLI",
    kind: "provider_test",
    skill_name: null,
    command_preview: "kiro-cli chat --no-interactive",
    exit_code: 0,
    timed_out: false,
    duration_ms: 420,
    stdout: "OK",
    stderr: "",
    created_at: "2026-12-10T00:00:00Z",
  },
];

describe("ProvidersWorkspace", () => {
  it("renders provider status, logs, and triggers detect & test actions", async () => {
    const onDetectAll = vi.fn(async () => {});
    const onTestProvider = vi.fn(async () => ({
      success: true,
      provider_id: "global-kiro",
      exit_code: 0,
      timed_out: false,
      duration_ms: 150,
      command_preview: "kiro-cli chat",
      parsed_text: "OK_RESPONSE",
      structured_json: null,
      stdout: "OK_RESPONSE",
      stderr: "",
      log_entry: LOGS[0],
    }));

    render(
      <ProvidersWorkspace
        project={PROJECT}
        providers={PROVIDERS}
        selectedProviderId="global-kiro"
        logs={LOGS}
        detecting={false}
        onSelectProvider={() => {}}
        onDetectAll={onDetectAll}
        onCreateCustom={async () => {}}
        onSaveConfig={async () => {}}
        onResetOverride={async () => {}}
        onCheckStatus={async () => {}}
        onTestProvider={onTestProvider}
      />,
    );

    expect(screen.getAllByText("Kiro CLI").length).toBeGreaterThan(0);
    expect(screen.getAllByText("kiro-cli 3.9.0").length).toBeGreaterThan(0);
    expect(screen.getByText(/Execution Logs \(1\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /detect clis/i }));
    await waitFor(() => expect(onDetectAll).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: /run test prompt/i }));
    await waitFor(() => expect(onTestProvider).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("OK_RESPONSE")).toBeInTheDocument();
  });

  it("uses dropdown selectors for Antigravity model and effort and validates invalid inputs", async () => {
    const onSaveConfig = vi.fn(async () => {});

    render(
      <ProvidersWorkspace
        project={PROJECT}
        providers={PROVIDERS}
        selectedProviderId="global-antigravity"
        logs={[]}
        detecting={false}
        onSelectProvider={() => {}}
        onDetectAll={async () => {}}
        onCreateCustom={async () => {}}
        onSaveConfig={onSaveConfig}
        onResetOverride={async () => {}}
        onCheckStatus={async () => {}}
        onTestProvider={async () => {
          throw new Error("unused");
        }}
      />,
    );

    // Invalid timeout fails field validation without submitting
    const timeoutInput = screen.getByLabelText(/timeout \(seconds\)/i);
    fireEvent.change(timeoutInput, { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: /save provider settings/i }));

    expect(
      await screen.findByText(/timeout must be between 5 and 3600 seconds/i),
    ).toBeInTheDocument();
    expect(timeoutInput).toHaveAttribute("aria-invalid", "true");
    expect(onSaveConfig).not.toHaveBeenCalled();

    // Fix timeout and pick Antigravity model & effort via shadcn Select dropdowns
    fireEvent.change(timeoutInput, { target: { value: "180" } });

    const modelTrigger = screen.getByRole("combobox", { name: /^model$/i });
    fireEvent.click(modelTrigger);
    fireEvent.click(await screen.findByRole("option", { name: "Gemini 4 Neon (High)" }));

    const effortTrigger = screen.getByRole("combobox", { name: /reasoning effort/i });
    fireEvent.click(effortTrigger);
    fireEvent.click(await screen.findByRole("option", { name: "Extra High (xhigh)" }));

    fireEvent.click(screen.getByRole("button", { name: /save provider settings/i }));

    await waitFor(() => expect(onSaveConfig).toHaveBeenCalledTimes(1));
    expect(onSaveConfig).toHaveBeenCalledWith(
      "global-antigravity",
      expect.objectContaining({
        model: "gemini-4-neon-high",
        effort: "xhigh",
        timeout_seconds: 180,
      }),
    );
  });
});
