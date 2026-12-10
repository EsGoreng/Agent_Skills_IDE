"""Tests for SKILL.md round-trip parsing, validation, and malformed YAML fallback."""

from __future__ import annotations

from app.skills.parser import parse_skill_markdown, serialize_skill_markdown
from app.skills.validator import validate_skill_markdown


def test_skill_roundtrip_preserves_metadata_and_sections() -> None:
    raw = serialize_skill_markdown(
        name="Analyzer",
        description="Analyzes logs and metrics.",
        version="1.2.0",
        sections=[
            ("Role", "You inspect logs."),
            ("Instructions", "1. Read error lines.\n2. Summarize root cause."),
        ],
        tags=["ops", "logs"],
        extra_frontmatter={"author": "vsp-team"},
    )
    parsed = parse_skill_markdown(raw)
    assert parsed.parse_status == "ok"
    assert parsed.name == "Analyzer"
    assert parsed.description == "Analyzes logs and metrics."
    assert parsed.version == "1.2.0"
    assert parsed.tags == ["ops", "logs"]
    assert parsed.extra_frontmatter == {"author": "vsp-team"}
    assert [s.title for s in parsed.sections] == ["Role", "Instructions"]
    assert validate_skill_markdown(raw).valid is True


def test_malformed_frontmatter_preserves_raw_markdown() -> None:
    broken = "---\nname: [unclosed\ndescription: oops\n---\n\n## Role\nKeep me safe.\n"
    parsed = parse_skill_markdown(broken)
    assert parsed.parse_status == "invalid_frontmatter"
    assert parsed.raw_markdown == broken
    assert len(parsed.sections) == 1
    assert parsed.sections[0].content == "Keep me safe."

    validation = validate_skill_markdown(broken)
    assert validation.valid is False
    assert any(err.field == "frontmatter" for err in validation.errors)
