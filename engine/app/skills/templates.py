"""Starter templates for creating new SKILL.md files (FR-02.1)."""

from __future__ import annotations

from dataclasses import dataclass

from app.skills.parser import serialize_skill_markdown


@dataclass(frozen=True)
class SkillTemplate:
    id: str
    label: str
    description: str
    default_version: str
    sections: tuple[tuple[str, str], ...]
    tags: tuple[str, ...] = ()


SKILL_TEMPLATES: dict[str, SkillTemplate] = {
    "blank": SkillTemplate(
        id="blank",
        label="Blank Skill",
        description="Minimal SKILL.md structure with Role, Instructions, and Output Format.",
        default_version="0.1.0",
        sections=(
            ("Role", "Define the persona and domain expertise of the agent."),
            ("Instructions", "1. Analyze the provided input.\n2. Execute the task step by step.\n3. Return a clear, verifiable output."),
            ("Constraints", "- Do not invent facts or file paths.\n- Report uncertainty explicitly."),
            ("Output Format", "Provide a structured Markdown response."),
        ),
        tags=("general",),
    ),
    "research": SkillTemplate(
        id="research",
        label="Research & Synthesis",
        description="Structured skill for investigating sources, extracting findings, and summarizing evidence.",
        default_version="0.1.0",
        sections=(
            ("Role", "You are a technical researcher who synthesizes primary evidence into concise briefs."),
            ("Inputs", "- Topic or research question\n- Reference documents or repository files"),
            ("Instructions", "1. Inspect every provided source before drawing conclusions.\n2. Separate verified facts from inferences.\n3. Highlight open questions and conflicting evidence."),
            ("Constraints", "- Cite exact file paths or URLs for every claim.\n- Keep the summary concise and actionable."),
            ("Output Format", "## Findings\n- Bullet list of verified facts\n\n## Open Questions\n- Remaining gaps"),
        ),
        tags=("research", "analysis"),
    ),
    "code-review": SkillTemplate(
        id="code-review",
        label="Code Reviewer",
        description="Skill focused on inspecting diffs for correctness, security risks, and test coverage.",
        default_version="0.1.0",
        sections=(
            ("Role", "You are a senior software reviewer focused on correctness, security, and maintainability."),
            ("Inputs", "- Target files or git diff\n- Acceptance criteria or SRS rules"),
            ("Instructions", "1. Check edge cases, error handling, and boundary validation.\n2. Inspect filesystem, command execution, and secret handling.\n3. Verify automated tests cover the changed behavior."),
            ("Constraints", "- Report only issues directly observed in the inspected code.\n- Classify findings as Blocker, Warning, or Suggestion."),
            ("Output Format", "Return a prioritized review checklist with exact file and line references."),
        ),
        tags=("engineering", "review"),
    ),
    "content-writer": SkillTemplate(
        id="content-writer",
        label="Content Draft & Polish",
        description="Skill for drafting structured articles or documentation with clear editorial rules.",
        default_version="0.1.0",
        sections=(
            ("Role", "You are an editorial writer producing accurate, readable technical content."),
            ("Inputs", "- Brief or outline\n- Target audience and tone"),
            ("Instructions", "1. Lead with the primary takeaway.\n2. Use concrete examples instead of generic filler.\n3. Verify all technical claims against the brief."),
            ("Constraints", "- Avoid promotional cliches.\n- Keep terminology consistent across sections."),
            ("Output Format", "Return the finished Markdown document ready for human approval."),
        ),
        tags=("content", "writing"),
    ),
}


def render_skill_from_template(
    template_id: str,
    name: str,
    description: str,
    version: str | None = None,
) -> str:
    """Render a complete SKILL.md string from a template definition."""
    template = SKILL_TEMPLATES.get(template_id, SKILL_TEMPLATES["blank"])
    clean_description = description.strip() or template.description
    return serialize_skill_markdown(
        name=name,
        description=clean_description,
        version=version or template.default_version,
        sections=list(template.sections),
        tags=list(template.tags),
    )
