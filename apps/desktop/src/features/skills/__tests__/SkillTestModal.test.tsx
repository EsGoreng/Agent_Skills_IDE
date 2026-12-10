import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SkillTestModal } from "@/features/skills/SkillTestModal";
import type { ProviderInfo, SkillDocument } from "@/types/vsp";

const SKILL: SkillDocument = {
  id: "s1",
  project_id: "p1",
  slug: "reviewer",
  name: "Reviewer",
  description: "Reviews diffs",
  path: "E:/tmp/p1/skills/reviewer/SKILL.md",
  relative_path: "skills/reviewer/SKILL.md",
  version: "0.1.0",
  checksum: "abc",
  created_at: "2026-12-10T00:00:00Z",
  raw_markdown: "---\nname: Reviewer\ndescription: Reviews diffs\nversion: 0.1.0\n---\n\n## Role\nReview.\n",
  frontmatter: {
    name: "Reviewer",
    description: "Reviews diffs",
    version: "0.1.0",
    tags: [],
    extra: {},
  },
  preamble: "",
  sections: [{ id: "sec-1", title: "Role", content: "Review." }],
  parse_status: "ok",
  parse_error: null,
  validation: { valid: true, errors: [], warnings: [] },
  referenced_by_pipelines: [],
};

const PROVIDERS: ProviderInfo[] = [
  {
    id: "global-kiro",
    global_key: "global-kiro",
    name: "Kiro CLI",
    adapter_type: "kiro",
    executable: "kiro-cli",
    enabled: true,
    optional: false,
    scope: "global",
    permission_profile: "read-only",
    timeout_seconds: 120,
    working_dir: null,
    default_args: [],
    model: null,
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
      executable_path: "kiro-cli",
      source: "path",
      version: "3.9.0",
      auth_supported: true,
      authenticated: true,
      auth_details: "Logged in",
      checked_at: null,
    },
  },
];

describe("SkillTestModal", () => {
  it("defaults to read-only permission and runs isolated skill test", async () => {
    const onRunTest = vi.fn(async () => ({
      success: true,
      skill_id: "s1",
      skill_name: "Reviewer",
      provider_id: "global-kiro",
      provider_name: "Kiro CLI",
      permission_profile: "read-only" as const,
      exit_code: 0,
      timed_out: false,
      duration_ms: 210,
      command_preview: "kiro-cli chat --no-interactive",
      parsed_text: "SKILL_TEST_OK",
      structured_json: null,
      stdout: "SKILL_TEST_OK",
      stderr: "",
      log_entry: {
        id: "l1",
        provider_id: "global-kiro",
        provider_name: "Kiro CLI",
        kind: "skill_test" as const,
        skill_name: "Reviewer",
        command_preview: "kiro-cli chat",
        exit_code: 0,
        timed_out: false,
        duration_ms: 210,
        stdout: "SKILL_TEST_OK",
        stderr: "",
        created_at: "2026-12-10T00:00:00Z",
      },
    }));

    render(
      <SkillTestModal
        open={true}
        skill={SKILL}
        providers={PROVIDERS}
        onClose={() => {}}
        onRunTest={onRunTest}
      />,
    );

    const input = screen.getByPlaceholderText(/provide sample input/i);
    fireEvent.change(input, { target: { value: "Inspect main.py" } });
    fireEvent.click(screen.getByRole("button", { name: /run skill test/i }));

    await waitFor(() =>
      expect(onRunTest).toHaveBeenCalledWith({
        provider_id: "global-kiro",
        user_input: "Inspect main.py",
        permission_profile: "read-only",
        output_format: "text",
      }),
    );
    expect(await screen.findByText("SKILL_TEST_OK")).toBeInTheDocument();
  });
});
