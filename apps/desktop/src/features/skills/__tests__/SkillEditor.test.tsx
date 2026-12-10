import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SkillsWorkspace } from "@/features/skills/SkillsWorkspace";
import type { ProjectSummary, SkillDocument, SkillSummary, SkillTemplate } from "@/types/vsp";

vi.mock("@uiw/react-codemirror", () => ({
  default: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (val: string) => void;
  }) => (
    <textarea
      aria-label="Markdown code editor"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

const PROJECT: ProjectSummary = {
  id: "p1",
  name: "Test Project",
  description: "Workspace",
  root_path: "E:/tmp/test-project",
  created_at: "2026-12-10T00:00:00Z",
  updated_at: "2026-12-10T00:00:00Z",
  skill_count: 1,
  pipeline_count: 0,
};

const SKILL_RAW = `---
name: Research Brief
description: Summarizes technical docs.
version: 0.1.0
tags:
  - research
---

## Role

You are a careful researcher.
`;

const SKILL_DOC: SkillDocument = {
  id: "s1",
  project_id: "p1",
  slug: "research-brief",
  name: "Research Brief",
  description: "Summarizes technical docs.",
  path: "E:/tmp/test-project/skills/research-brief/SKILL.md",
  relative_path: "skills/research-brief/SKILL.md",
  version: "0.1.0",
  checksum: "abc123",
  created_at: "2026-12-10T00:00:00Z",
  raw_markdown: SKILL_RAW,
  frontmatter: {
    name: "Research Brief",
    description: "Summarizes technical docs.",
    version: "0.1.0",
    tags: ["research"],
    extra: {},
  },
  preamble: "",
  sections: [{ id: "sec-1", title: "Role", content: "You are a careful researcher." }],
  parse_status: "ok",
  parse_error: null,
  validation: { valid: true, errors: [], warnings: [] },
  referenced_by_pipelines: [],
};

const SKILL_LIST: SkillSummary[] = [
  {
    id: "s1",
    project_id: "p1",
    slug: "research-brief",
    name: "Research Brief",
    description: "Summarizes technical docs.",
    path: SKILL_DOC.path,
    relative_path: SKILL_DOC.relative_path,
    version: "0.1.0",
    checksum: "abc123",
    created_at: SKILL_DOC.created_at,
    valid: true,
  },
];

const TEMPLATES: SkillTemplate[] = [
  {
    id: "blank",
    label: "Blank Skill",
    description: "Starter",
    default_version: "0.1.0",
    raw_markdown: SKILL_RAW,
  },
];

describe("SkillsWorkspace dual editor synchronization", () => {
  it("reflects visual edits in markdown editor and preserves broken markdown", () => {
    render(
      <SkillsWorkspace
        project={PROJECT}
        skills={SKILL_LIST}
        templates={TEMPLATES}
        selectedSkill={SKILL_DOC}
        searchQuery=""
        onSearchChange={() => {}}
        onSelectSkill={() => {}}
        onCreateSkill={async () => {}}
        onSaveSkill={async () => {}}
        onReloadSkill={async () => {}}
        onDeleteSkill={async () => ({ deleted: true, warnings: [], referenced_by_pipelines: [] })}
        onPreviewImport={async () => {
          throw new Error("unused");
        }}
        onImportSkill={async () => {}}
      />,
    );

    const nameInput = screen.getByDisplayValue("Research Brief");
    fireEvent.change(nameInput, { target: { value: "Deep Researcher" } });

    fireEvent.click(screen.getByRole("button", { name: /markdown/i }));
    const editor = screen.getByLabelText("Markdown code editor") as HTMLTextAreaElement;
    expect(editor.value).toContain("name: Deep Researcher");

    const broken = "---\nname: [unclosed\n---\n\n## Role\nPreserved text";
    fireEvent.change(editor, { target: { value: broken } });

    fireEvent.click(screen.getByRole("button", { name: /visual/i }));
    expect(screen.getByText(/Visual Editor Paused to Prevent Data Loss/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /fix in markdown editor/i }));
    expect((screen.getByLabelText("Markdown code editor") as HTMLTextAreaElement).value).toBe(
      broken,
    );
  });
});
