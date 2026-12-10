"""Parser and serializer for SKILL.md documents with non-destructive fallback."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Literal

import yaml

_FRONTMATTER_RE = re.compile(r"\A---[ \t]*\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|\Z)", re.DOTALL)
_HEADING_RE = re.compile(r"^##[ \t]+(.+?)\s*$")


@dataclass
class ParsedSection:
    id: str
    title: str
    content: str


@dataclass
class ParsedSkillDocument:
    raw_markdown: str
    name: str
    description: str
    version: str
    tags: list[str] = field(default_factory=list)
    extra_frontmatter: dict[str, Any] = field(default_factory=dict)
    preamble: str = ""
    sections: list[ParsedSection] = field(default_factory=list)
    parse_status: Literal["ok", "warning", "invalid_frontmatter"] = "ok"
    parse_error: str | None = None
    has_frontmatter: bool = True
    body: str = ""


def _parse_markdown_sections(body: str) -> tuple[str, list[ParsedSection]]:
    lines = body.splitlines()
    preamble_lines: list[str] = []
    sections: list[ParsedSection] = []
    current_title: str | None = None
    current_lines: list[str] = []

    for line in lines:
        match = _HEADING_RE.match(line)
        if match:
            if current_title is None:
                preamble_lines = current_lines
            else:
                sections.append(
                    ParsedSection(
                        id=f"sec-{len(sections) + 1}",
                        title=current_title,
                        content="\n".join(current_lines).strip("\n"),
                    )
                )
            current_title = match.group(1).strip()
            current_lines = []
        else:
            current_lines.append(line)

    if current_title is None:
        preamble_lines = current_lines
    else:
        sections.append(
            ParsedSection(
                id=f"sec-{len(sections) + 1}",
                title=current_title,
                content="\n".join(current_lines).strip("\n"),
            )
        )

    preamble = "\n".join(preamble_lines).strip("\n")
    return preamble, sections


def parse_skill_markdown(raw_markdown: str, fallback_name: str = "Untitled Skill") -> ParsedSkillDocument:
    """Parse SKILL.md into structured frontmatter + Markdown sections without losing raw text."""
    normalized = raw_markdown.replace("\r\n", "\n")
    match = _FRONTMATTER_RE.match(normalized)

    if not match:
        preamble, sections = _parse_markdown_sections(normalized)
        return ParsedSkillDocument(
            raw_markdown=normalized,
            name=fallback_name,
            description="",
            version="0.1.0",
            preamble=preamble,
            sections=sections,
            parse_status="warning",
            parse_error="Missing YAML frontmatter delimited by '---'.",
            has_frontmatter=False,
            body=normalized.strip("\n"),
        )

    yaml_text = match.group(1)
    body = normalized[match.end() :]
    preamble, sections = _parse_markdown_sections(body)

    try:
        loaded = yaml.safe_load(yaml_text)
    except yaml.YAMLError as exc:
        return ParsedSkillDocument(
            raw_markdown=normalized,
            name=fallback_name,
            description="",
            version="0.1.0",
            preamble=preamble,
            sections=sections,
            parse_status="invalid_frontmatter",
            parse_error=f"Invalid YAML frontmatter: {exc}",
            has_frontmatter=True,
            body=body.strip("\n"),
        )

    if loaded is None:
        loaded = {}
    if not isinstance(loaded, dict):
        return ParsedSkillDocument(
            raw_markdown=normalized,
            name=fallback_name,
            description="",
            version="0.1.0",
            preamble=preamble,
            sections=sections,
            parse_status="invalid_frontmatter",
            parse_error="YAML frontmatter must be a key-value mapping.",
            has_frontmatter=True,
            body=body.strip("\n"),
        )

    known_keys = {"name", "description", "version", "tags"}
    extra = {k: v for k, v in loaded.items() if k not in known_keys}
    raw_tags = loaded.get("tags", [])
    tags = [str(item) for item in raw_tags] if isinstance(raw_tags, list) else []

    name_val = str(loaded.get("name", "")).strip() or fallback_name
    desc_val = str(loaded.get("description", "")).strip()
    version_val = str(loaded.get("version", "0.1.0")).strip() or "0.1.0"

    return ParsedSkillDocument(
        raw_markdown=normalized,
        name=name_val,
        description=desc_val,
        version=version_val,
        tags=tags,
        extra_frontmatter=extra,
        preamble=preamble,
        sections=sections,
        parse_status="ok",
        parse_error=None,
        has_frontmatter=True,
        body=body.strip("\n"),
    )


def serialize_skill_markdown(
    name: str,
    description: str,
    version: str,
    sections: list[tuple[str, str]],
    tags: list[str] | None = None,
    extra_frontmatter: dict[str, Any] | None = None,
    preamble: str = "",
) -> str:
    """Serialize structured skill fields deterministically back into SKILL.md."""
    fm_payload: dict[str, Any] = {
        "name": name.strip(),
        "description": description.strip(),
        "version": version.strip() or "0.1.0",
    }
    if tags:
        fm_payload["tags"] = tags
    if extra_frontmatter:
        for key, value in extra_frontmatter.items():
            if key not in fm_payload:
                fm_payload[key] = value

    yaml_block = yaml.safe_dump(
        fm_payload,
        sort_keys=False,
        allow_unicode=True,
        default_flow_style=False,
    ).strip()

    body_parts: list[str] = []
    if preamble.strip():
        body_parts.append(preamble.strip())
    for title, content in sections:
        clean_title = title.strip()
        if not clean_title:
            continue
        clean_content = content.strip("\n")
        if clean_content:
            body_parts.append(f"## {clean_title}\n\n{clean_content}")
        else:
            body_parts.append(f"## {clean_title}")

    body_text = "\n\n".join(body_parts)
    if body_text:
        return f"---\n{yaml_block}\n---\n\n{body_text}\n"
    return f"---\n{yaml_block}\n---\n"
