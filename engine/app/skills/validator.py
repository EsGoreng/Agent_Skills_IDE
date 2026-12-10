"""Validation rules for SKILL.md frontmatter and instruction content (FR-02.6)."""

from __future__ import annotations

import re

from app.schemas import SkillValidationResult, ValidationIssue
from app.skills.parser import ParsedSkillDocument, parse_skill_markdown

_SEMVER_RE = re.compile(r"^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$")


def validate_skill_document(doc: ParsedSkillDocument) -> SkillValidationResult:
    """Validate frontmatter structure, required metadata, and body content."""
    errors: list[ValidationIssue] = []
    warnings: list[ValidationIssue] = []

    if doc.parse_status == "invalid_frontmatter":
        errors.append(
            ValidationIssue(
                severity="error",
                field="frontmatter",
                message=doc.parse_error or "Invalid YAML frontmatter.",
                line=1,
            )
        )
    elif not doc.has_frontmatter:
        errors.append(
            ValidationIssue(
                severity="error",
                field="frontmatter",
                message="SKILL.md must begin with YAML frontmatter ('--- ... ---').",
                line=1,
            )
        )

    if doc.has_frontmatter and doc.parse_status == "ok":
        if not doc.name.strip():
            errors.append(
                ValidationIssue(
                    severity="error",
                    field="name",
                    message="Frontmatter 'name' is required.",
                )
            )
        if not doc.description.strip():
            errors.append(
                ValidationIssue(
                    severity="error",
                    field="description",
                    message="Frontmatter 'description' is required.",
                )
            )
        if not doc.version.strip():
            errors.append(
                ValidationIssue(
                    severity="error",
                    field="version",
                    message="Frontmatter 'version' is required.",
                )
            )
        elif not _SEMVER_RE.match(doc.version.strip()):
            warnings.append(
                ValidationIssue(
                    severity="warning",
                    field="version",
                    message="Version does not follow semantic versioning (e.g. 0.1.0).",
                )
            )

    if not doc.body.strip():
        errors.append(
            ValidationIssue(
                severity="error",
                field="body",
                message="Skill instructions body cannot be empty.",
            )
        )
    elif not doc.sections:
        warnings.append(
            ValidationIssue(
                severity="warning",
                field="sections",
                message="No '##' Markdown sections detected; Visual Editor section builder works best with '##' headings.",
            )
        )

    return SkillValidationResult(
        valid=len(errors) == 0,
        errors=errors,
        warnings=warnings,
    )


def validate_skill_markdown(raw_markdown: str) -> SkillValidationResult:
    """Parse and validate a raw SKILL.md string."""
    parsed = parse_skill_markdown(raw_markdown, fallback_name="")
    return validate_skill_document(parsed)
