"""Skill management service (FR-02.1 to FR-02.8)."""

from __future__ import annotations

import shutil
from pathlib import Path

import yaml
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.filesystem import (
    PathTraversalError,
    atomic_write_text,
    compute_sha256_text,
    resolve_within_root,
    slugify_name,
)
from app.core.locks import get_project_lock
from app.models import Project, Skill
from app.models.base import utc_now
from app.repositories.project_repository import ProjectRepository
from app.repositories.skill_repository import SkillRepository
from app.schemas import (
    DeleteResultResponse,
    SkillCreateRequest,
    SkillDocumentResponse,
    SkillFrontmatter,
    SkillImportPreviewResponse,
    SkillImportRequest,
    SkillSection,
    SkillSummaryResponse,
    SkillTemplateResponse,
    SkillUpdateRequest,
    SkillValidationResult,
)
from app.skills.parser import parse_skill_markdown
from app.skills.templates import SKILL_TEMPLATES, render_skill_from_template
from app.skills.validator import validate_skill_document, validate_skill_markdown


class SkillService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.projects = ProjectRepository(db)
        self.skills = SkillRepository(db)

    def _require_project(self, project_id: str) -> Project:
        project = self.projects.get(project_id)
        if not project:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
        return project

    def _require_skill(self, project_id: str, skill_id: str) -> tuple[Project, Skill]:
        project = self._require_project(project_id)
        skill = self.skills.get(project_id, skill_id)
        if not skill:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Skill not found.")
        return project, skill

    def _read_skill_text(self, project: Project, skill: Skill) -> str:
        try:
            skill_path = resolve_within_root(project.root_path, skill.path)
        except PathTraversalError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
        if not skill_path.exists():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Skill file missing on disk: {skill_path}",
            )
        return skill_path.read_text(encoding="utf-8")

    def _find_yaml_pipeline_references(self, project: Project, skill: Skill) -> list[str]:
        refs = set(self.skills.get_referencing_pipeline_names(skill.id))
        pipelines_dir = Path(project.root_path) / "pipelines"
        if not pipelines_dir.exists():
            return sorted(refs)

        slug = Path(skill.path).parent.name
        for pipe_file in list(pipelines_dir.glob("*.yaml")) + list(pipelines_dir.glob("*.yml")):
            try:
                content = yaml.safe_load(pipe_file.read_text(encoding="utf-8"))
            except yaml.YAMLError:
                continue
            if not isinstance(content, dict):
                continue
            nodes = content.get("nodes", [])
            if not isinstance(nodes, list):
                continue
            for node in nodes:
                if not isinstance(node, dict):
                    continue
                if node.get("skill_id") == skill.id or node.get("skill") in {skill.name, slug}:
                    refs.add(str(content.get("name") or pipe_file.stem))
        return sorted(refs)

    def _build_document_response(
        self, project: Project, skill: Skill, raw_text: str
    ) -> SkillDocumentResponse:
        parsed = parse_skill_markdown(raw_text, fallback_name=skill.name)
        validation = validate_skill_document(parsed)
        root = Path(project.root_path).resolve()
        skill_path = Path(skill.path).resolve()
        rel_path = skill_path.relative_to(root).as_posix()
        refs = self._find_yaml_pipeline_references(project, skill)

        return SkillDocumentResponse(
            id=skill.id,
            project_id=skill.project_id,
            slug=skill_path.parent.name,
            name=parsed.name,
            description=parsed.description,
            path=str(skill_path),
            relative_path=rel_path,
            version=parsed.version,
            checksum=skill.checksum,
            created_at=skill.created_at,
            raw_markdown=parsed.raw_markdown,
            frontmatter=SkillFrontmatter(
                name=parsed.name,
                description=parsed.description,
                version=parsed.version,
                tags=parsed.tags,
                extra=parsed.extra_frontmatter,
            ),
            preamble=parsed.preamble,
            sections=[
                SkillSection(id=s.id, title=s.title, content=s.content) for s in parsed.sections
            ],
            parse_status=parsed.parse_status,
            parse_error=parsed.parse_error,
            validation=validation,
            referenced_by_pipelines=refs,
        )

    def list_templates(self) -> list[SkillTemplateResponse]:
        results: list[SkillTemplateResponse] = []
        for tpl in SKILL_TEMPLATES.values():
            results.append(
                SkillTemplateResponse(
                    id=tpl.id,
                    label=tpl.label,
                    description=tpl.description,
                    default_version=tpl.default_version,
                    raw_markdown=render_skill_from_template(
                        tpl.id, name=tpl.label, description=tpl.description
                    ),
                )
            )
        return results

    def list_skills(self, project_id: str, query: str | None = None) -> list[SkillSummaryResponse]:
        project = self._require_project(project_id)
        root = Path(project.root_path).resolve()
        needle = (query or "").strip().lower()
        summaries: list[SkillSummaryResponse] = []

        for skill in self.skills.list_by_project(project_id):
            skill_path = Path(skill.path)
            if not skill_path.exists():
                continue
            raw_text = skill_path.read_text(encoding="utf-8")
            checksum = compute_sha256_text(raw_text)
            if checksum != skill.checksum:
                parsed = parse_skill_markdown(raw_text, fallback_name=skill_path.parent.name)
                skill.name = parsed.name
                skill.description = parsed.description
                skill.version = parsed.version
                skill.checksum = checksum
                self.db.commit()

            if needle:
                haystack = f"{skill.name}\n{skill.description}\n{raw_text}".lower()
                if needle not in haystack:
                    continue

            validation = validate_skill_markdown(raw_text)
            summaries.append(
                SkillSummaryResponse(
                    id=skill.id,
                    project_id=skill.project_id,
                    slug=skill_path.parent.name,
                    name=skill.name,
                    description=skill.description,
                    path=str(skill_path),
                    relative_path=skill_path.resolve().relative_to(root).as_posix(),
                    version=skill.version,
                    checksum=skill.checksum,
                    created_at=skill.created_at,
                    valid=validation.valid,
                )
            )
        return summaries

    def get_skill(self, project_id: str, skill_id: str) -> SkillDocumentResponse:
        project, skill = self._require_skill(project_id, skill_id)
        raw_text = self._read_skill_text(project, skill)
        checksum = compute_sha256_text(raw_text)
        if checksum != skill.checksum:
            parsed = parse_skill_markdown(raw_text, fallback_name=Path(skill.path).parent.name)
            skill.name = parsed.name
            skill.description = parsed.description
            skill.version = parsed.version
            skill.checksum = checksum
            self.db.commit()
        return self._build_document_response(project, skill, raw_text)

    def create_skill(self, project_id: str, req: SkillCreateRequest) -> SkillDocumentResponse:
        project = self._require_project(project_id)
        slug = slugify_name(req.slug or req.name, fallback="new-skill")
        try:
            skill_dir = resolve_within_root(project.root_path, Path("skills") / slug)
            skill_file = resolve_within_root(project.root_path, Path("skills") / slug / "SKILL.md")
        except PathTraversalError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

        with get_project_lock(project.id):
            if skill_file.exists():
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Skill '{slug}' already exists in this project.",
                )

            raw_markdown = render_skill_from_template(
                template_id=req.template_id,
                name=req.name.strip(),
                description=req.description.strip(),
                version=req.version.strip() or "0.1.0",
            )
            skill_dir.mkdir(parents=True, exist_ok=True)
            atomic_write_text(skill_file, raw_markdown)

            checksum = compute_sha256_text(raw_markdown)
            parsed = parse_skill_markdown(raw_markdown, fallback_name=slug)
            existing = self.skills.get_by_path(project.id, str(skill_file))
            if existing:
                existing.name = parsed.name
                existing.description = parsed.description
                existing.version = parsed.version
                existing.checksum = checksum
                skill = existing
            else:
                skill = self.skills.create(
                    project_id=project.id,
                    name=parsed.name,
                    description=parsed.description,
                    path=str(skill_file),
                    version=parsed.version,
                    checksum=checksum,
                )
            project.updated_at = utc_now()
            self.db.commit()
            return self._build_document_response(project, skill, raw_markdown)

    def update_skill(
        self, project_id: str, skill_id: str, req: SkillUpdateRequest
    ) -> SkillDocumentResponse:
        project, skill = self._require_skill(project_id, skill_id)
        try:
            skill_file = resolve_within_root(project.root_path, skill.path)
        except PathTraversalError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

        normalized = req.raw_markdown.replace("\r\n", "\n")
        atomic_write_text(skill_file, normalized)
        checksum = compute_sha256_text(normalized)
        parsed = parse_skill_markdown(normalized, fallback_name=skill_file.parent.name)

        if parsed.parse_status == "ok":
            skill.name = parsed.name
            skill.description = parsed.description
            skill.version = parsed.version
        skill.checksum = checksum
        project.updated_at = utc_now()
        self.db.commit()
        return self._build_document_response(project, skill, normalized)

    def delete_skill(
        self, project_id: str, skill_id: str, force: bool = False
    ) -> DeleteResultResponse:
        project, skill = self._require_skill(project_id, skill_id)
        refs = self._find_yaml_pipeline_references(project, skill)
        if refs and not force:
            return DeleteResultResponse(
                deleted=False,
                warnings=[
                    f"Skill '{skill.name}' is still referenced by {len(refs)} pipeline(s). Confirm deletion to proceed."
                ],
                referenced_by_pipelines=refs,
            )

        try:
            skill_file = resolve_within_root(project.root_path, skill.path)
        except PathTraversalError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

        self.skills.delete(skill)
        project.updated_at = utc_now()
        self.db.commit()

        skill_dir = skill_file.parent
        skills_root = resolve_within_root(project.root_path, "skills")
        if skill_dir.exists() and skill_dir != skills_root:
            shutil.rmtree(skill_dir)

        return DeleteResultResponse(deleted=True, referenced_by_pipelines=refs)

    def validate_raw(self, raw_markdown: str) -> SkillValidationResult:
        return validate_skill_markdown(raw_markdown)

    def preview_import(self, project_id: str, source_path: str) -> SkillImportPreviewResponse:
        self._require_project(project_id)
        src = Path(source_path).expanduser().resolve()
        if not src.exists():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source path not found.")

        skill_dir = src.parent if src.is_file() else src
        skill_file = src if src.is_file() else (src / "SKILL.md")
        if not skill_file.exists() or not skill_file.is_file():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Selected folder must contain a SKILL.md file.",
            )

        raw_markdown = skill_file.read_text(encoding="utf-8")
        parsed = parse_skill_markdown(raw_markdown, fallback_name=skill_dir.name)
        validation = validate_skill_document(parsed)

        extra_files = sorted(
            str(p.relative_to(skill_dir).as_posix())
            for p in skill_dir.rglob("*")
            if p.is_file() and p != skill_file
        )
        warnings: list[str] = [
            "External skill instructions must be reviewed before execution in a pipeline."
        ]
        if extra_files:
            warnings.append(
                f"Skill folder includes {len(extra_files)} additional file(s): inspect before importing."
            )

        return SkillImportPreviewResponse(
            source_path=str(skill_dir),
            slug=slugify_name(parsed.name or skill_dir.name, fallback="imported-skill"),
            raw_markdown=parsed.raw_markdown,
            frontmatter=SkillFrontmatter(
                name=parsed.name,
                description=parsed.description,
                version=parsed.version,
                tags=parsed.tags,
                extra=parsed.extra_frontmatter,
            ),
            parse_status=parsed.parse_status,
            parse_error=parsed.parse_error,
            validation=validation,
            extra_files=extra_files,
            security_warnings=warnings,
        )

    def import_skill(self, project_id: str, req: SkillImportRequest) -> SkillDocumentResponse:
        project = self._require_project(project_id)
        if not req.confirmed_review:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="External skill import requires explicit review confirmation.",
            )

        preview = self.preview_import(project_id, req.source_path)
        slug = slugify_name(req.slug or preview.slug, fallback="imported-skill")

        try:
            dest_dir = resolve_within_root(project.root_path, Path("skills") / slug)
            dest_skill = resolve_within_root(project.root_path, Path("skills") / slug / "SKILL.md")
        except PathTraversalError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

        with get_project_lock(project.id):
            if dest_dir.exists() and not req.overwrite:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Skill folder 'skills/{slug}' already exists.",
                )

            src_dir = Path(preview.source_path)
            if dest_dir.exists() and req.overwrite:
                shutil.rmtree(dest_dir)
            shutil.copytree(src_dir, dest_dir)

            raw_markdown = dest_skill.read_text(encoding="utf-8").replace("\r\n", "\n")
            atomic_write_text(dest_skill, raw_markdown)
            checksum = compute_sha256_text(raw_markdown)
            parsed = parse_skill_markdown(raw_markdown, fallback_name=slug)

            existing = self.skills.get_by_path(project.id, str(dest_skill))
            if existing:
                existing.name = parsed.name
                existing.description = parsed.description
                existing.version = parsed.version
                existing.checksum = checksum
                skill = existing
            else:
                skill = self.skills.create(
                    project_id=project.id,
                    name=parsed.name,
                    description=parsed.description,
                    path=str(dest_skill),
                    version=parsed.version,
                    checksum=checksum,
                )

            project.updated_at = utc_now()
            self.db.commit()
            return self._build_document_response(project, skill, raw_markdown)
