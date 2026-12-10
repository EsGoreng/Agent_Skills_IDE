"""Project and workspace lifecycle service (FR-01, FR-07)."""

from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any

import yaml
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.filesystem import (
    atomic_write_text,
    compute_sha256_text,
    resolve_within_root,
    slugify_name,
)
from app.core.locks import get_project_lock
from app.models import Pipeline, Project
from app.models.base import utc_now
from app.repositories.project_repository import ProjectRepository
from app.repositories.skill_repository import SkillRepository
from app.schemas import (
    ProjectCreateRequest,
    ProjectImportRequest,
    ProjectImportResponse,
    ProjectOpenRequest,
    ProjectResponse,
    ProjectSettingsPayload,
    ReindexResponse,
)
from app.skills.parser import parse_skill_markdown

STANDARD_SUBDIRS = (
    ".vsp",
    ".vsp/database",
    ".vsp/cache",
    "skills",
    "pipelines",
    "scripts",
    "references",
    "workspace",
    "workspace/executions",
)


class ProjectService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.projects = ProjectRepository(db)
        self.skills = SkillRepository(db)

    def _to_response(self, project: Project) -> ProjectResponse:
        return ProjectResponse(
            id=project.id,
            name=project.name,
            description=project.description,
            root_path=project.root_path,
            created_at=project.created_at,
            updated_at=project.updated_at,
            skill_count=self.projects.count_skills(project.id),
            pipeline_count=self.projects.count_pipelines(project.id),
        )

    def _config_path(self, root: Path) -> Path:
        return resolve_within_root(root, ".vsp/config.yaml")

    def _ensure_workspace_structure(self, root: Path, name: str, description: str) -> None:
        for rel in STANDARD_SUBDIRS:
            (root / rel).mkdir(parents=True, exist_ok=True)

        config_path = self._config_path(root)
        if not config_path.exists():
            self._write_config(
                root,
                ProjectSettingsPayload(name=name, description=description),
            )

        readme_path = resolve_within_root(root, "README.md")
        if not readme_path.exists():
            atomic_write_text(
                readme_path,
                f"# {name}\n\n{description or 'Visual Skill Pipeline Designer project workspace.'}\n",
            )

    def _read_config(self, root: Path, fallback_name: str) -> ProjectSettingsPayload:
        config_path = self._config_path(root)
        if not config_path.exists():
            return ProjectSettingsPayload(name=fallback_name, description="")
        try:
            raw = yaml.safe_load(config_path.read_text(encoding="utf-8")) or {}
        except yaml.YAMLError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Invalid .vsp/config.yaml: {exc}",
            ) from exc
        if not isinstance(raw, dict):
            return ProjectSettingsPayload(name=fallback_name, description="")

        known = {"name", "description", "default_provider", "max_concurrency"}
        extra = {k: v for k, v in raw.items() if k not in known}
        return ProjectSettingsPayload(
            name=str(raw.get("name") or fallback_name),
            description=str(raw.get("description") or ""),
            default_provider=raw.get("default_provider"),
            max_concurrency=int(raw.get("max_concurrency") or 4),
            extra=extra,
        )

    def _write_config(self, root: Path, payload: ProjectSettingsPayload) -> None:
        config_path = self._config_path(root)
        data: dict[str, Any] = {
            "name": payload.name,
            "description": payload.description,
            "default_provider": payload.default_provider,
            "max_concurrency": payload.max_concurrency,
        }
        if payload.extra:
            for k, v in payload.extra.items():
                if k not in data:
                    data[k] = v
        dumped = yaml.safe_dump(data, sort_keys=False, allow_unicode=True)
        atomic_write_text(config_path, dumped)

    def list_projects(self) -> list[ProjectResponse]:
        return [self._to_response(p) for p in self.projects.list_all()]

    def get_project(self, project_id: str) -> ProjectResponse:
        project = self._require_project(project_id)
        return self._to_response(project)

    def _require_project(self, project_id: str) -> Project:
        project = self.projects.get(project_id)
        if not project:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
        return project

    def create_project(self, req: ProjectCreateRequest) -> ProjectResponse:
        parent = Path(req.parent_dir).expanduser().resolve()
        if not parent.exists() or not parent.is_dir():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Parent directory does not exist: {parent}",
            )

        folder = slugify_name(req.folder_name or req.name, fallback="vsp-project")
        project_root = (parent / folder).resolve()
        if project_root.exists() and any(project_root.iterdir()):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Target directory already exists and is not empty: {project_root}",
            )

        project_root.mkdir(parents=True, exist_ok=True)
        self._ensure_workspace_structure(project_root, req.name.strip(), req.description.strip())

        existing = self.projects.get_by_root_path(str(project_root))
        if existing:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Project at this path is already registered.",
            )

        project = self.projects.create(
            name=req.name.strip(),
            description=req.description.strip(),
            root_path=str(project_root),
        )
        self.db.commit()
        return self._to_response(project)

    def open_project(self, req: ProjectOpenRequest) -> ProjectResponse:
        root = Path(req.root_path).expanduser().resolve()
        if not root.exists() or not root.is_dir():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Project folder not found: {root}",
            )

        config = self._read_config(root, fallback_name=root.name)
        self._ensure_workspace_structure(root, config.name, config.description)

        project = self.projects.get_by_root_path(str(root))
        if not project:
            project = self.projects.create(
                name=config.name,
                description=config.description,
                root_path=str(root),
            )
        else:
            project.name = config.name
            project.description = config.description
            project.updated_at = utc_now()

        self.db.commit()
        self.reindex_project(project.id)
        self.db.refresh(project)
        return self._to_response(project)

    def import_project(self, req: ProjectImportRequest) -> ProjectImportResponse:
        root = Path(req.root_path).expanduser().resolve()
        if not root.exists() or not root.is_dir():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Import directory not found: {root}",
            )

        config = self._read_config(root, fallback_name=req.name or root.name)
        project_name = (req.name or config.name).strip()
        self._ensure_workspace_structure(root, project_name, config.description)
        if req.name and req.name.strip() != config.name:
            config.name = project_name
            self._write_config(root, config)

        project = self.projects.get_by_root_path(str(root))
        if not project:
            project = self.projects.create(
                name=project_name,
                description=config.description,
                root_path=str(root),
            )
        else:
            project.name = project_name
            project.description = config.description
            project.updated_at = utc_now()

        self.db.commit()
        reindex = self.reindex_project(project.id)

        scripts_dir = root / "scripts"
        discovered_scripts = (
            sorted(str(p.relative_to(root).as_posix()) for p in scripts_dir.rglob("*") if p.is_file())
            if scripts_dir.exists()
            else []
        )
        warnings: list[str] = []
        if discovered_scripts:
            warnings.append(
                f"Discovered {len(discovered_scripts)} script file(s) in scripts/. Review them before executing."
            )
        if reindex.indexed_skills > 0:
            warnings.append(
                f"Imported {reindex.indexed_skills} skill(s) from disk. Review instructions before running with a CLI."
            )

        self.db.refresh(project)
        return ProjectImportResponse(
            project=self._to_response(project),
            indexed_skills=reindex.indexed_skills,
            indexed_pipelines=reindex.indexed_pipelines,
            security_warnings=warnings,
            discovered_scripts=discovered_scripts,
        )

    def rename_project(self, project_id: str, new_name: str) -> ProjectResponse:
        project = self._require_project(project_id)
        clean_name = new_name.strip()
        root = Path(project.root_path)
        if root.exists():
            config = self._read_config(root, fallback_name=clean_name)
            config.name = clean_name
            self._write_config(root, config)

        project.name = clean_name
        project.updated_at = utc_now()
        self.db.commit()
        self.db.refresh(project)
        return self._to_response(project)

    def delete_project(
        self,
        project_id: str,
        delete_files: bool = False,
        confirm_delete_files: bool = False,
    ) -> dict[str, Any]:
        project = self._require_project(project_id)
        root = Path(project.root_path)

        if delete_files and not confirm_delete_files:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Deleting project files from disk requires explicit confirmation.",
            )

        self.projects.delete(project)
        self.db.commit()

        files_deleted = False
        if delete_files and confirm_delete_files and root.exists():
            shutil.rmtree(root)
            files_deleted = True

        return {"deleted": True, "files_deleted": files_deleted}

    def get_settings(self, project_id: str) -> ProjectSettingsPayload:
        project = self._require_project(project_id)
        root = Path(project.root_path)
        if not root.exists():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Project workspace directory no longer exists on disk.",
            )
        return self._read_config(root, fallback_name=project.name)

    def update_settings(self, project_id: str, payload: ProjectSettingsPayload) -> ProjectSettingsPayload:
        project = self._require_project(project_id)
        root = Path(project.root_path)
        if not root.exists():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Project workspace directory no longer exists on disk.",
            )
        self._write_config(root, payload)
        project.name = payload.name.strip()
        project.description = payload.description.strip()
        project.updated_at = utc_now()
        self.db.commit()
        return payload

    def reindex_project(self, project_id: str) -> ReindexResponse:
        with get_project_lock(project_id):
            return self._reindex_project_locked(project_id)

    def _reindex_project_locked(self, project_id: str) -> ReindexResponse:
        project = self._require_project(project_id)
        root = Path(project.root_path).resolve()
        if not root.exists():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Project workspace directory not found on disk.",
            )

        skills_dir = resolve_within_root(root, "skills")
        skills_dir.mkdir(parents=True, exist_ok=True)

        discovered_paths: set[str] = set()
        indexed_skills = 0
        updated_skills = 0

        for skill_file in sorted(skills_dir.glob("*/SKILL.md")):
            resolved_file = resolve_within_root(root, skill_file)
            raw_text = resolved_file.read_text(encoding="utf-8")
            checksum = compute_sha256_text(raw_text)
            parsed = parse_skill_markdown(raw_text, fallback_name=resolved_file.parent.name)
            path_str = str(resolved_file)
            discovered_paths.add(path_str)

            existing = self.skills.get_by_path(project.id, path_str)
            if existing is None:
                self.skills.create(
                    project_id=project.id,
                    name=parsed.name,
                    description=parsed.description,
                    path=path_str,
                    version=parsed.version,
                    checksum=checksum,
                )
                indexed_skills += 1
            else:
                indexed_skills += 1
                if (
                    existing.checksum != checksum
                    or existing.name != parsed.name
                    or existing.description != parsed.description
                    or existing.version != parsed.version
                ):
                    existing.name = parsed.name
                    existing.description = parsed.description
                    existing.version = parsed.version
                    existing.checksum = checksum
                    updated_skills += 1

        removed_skills = 0
        for existing_skill in self.skills.list_by_project(project.id):
            if existing_skill.path not in discovered_paths:
                self.skills.delete(existing_skill)
                removed_skills += 1

        pipelines_dir = resolve_within_root(root, "pipelines")
        pipelines_dir.mkdir(parents=True, exist_ok=True)
        discovered_pipeline_paths: set[str] = set()
        indexed_pipelines = 0
        from app.services.pipeline_service import PipelineService, parse_pipeline_payload

        pipeline_service = PipelineService(self.db)
        for pipeline_file in sorted(
            list(pipelines_dir.glob("*.yaml")) + list(pipelines_dir.glob("*.yml"))
        ):
            resolved_pipe = resolve_within_root(root, pipeline_file)
            discovered_pipeline_paths.add(str(resolved_pipe))
            try:
                data = yaml.safe_load(resolved_pipe.read_text(encoding="utf-8")) or {}
            except yaml.YAMLError:
                data = {}
            pipe_name, pipe_desc, pipe_ver, parsed_nodes, parsed_edges = parse_pipeline_payload(
                data, fallback_name=resolved_pipe.stem
            )

            existing_pipe = self.db.scalar(
                select(Pipeline).where(
                    Pipeline.project_id == project.id,
                    Pipeline.definition_path == str(resolved_pipe),
                )
            )
            if existing_pipe is None:
                existing_pipe = Pipeline(
                    project_id=project.id,
                    name=pipe_name,
                    description=pipe_desc,
                    definition_path=str(resolved_pipe),
                    version=pipe_ver,
                )
                self.db.add(existing_pipe)
                self.db.flush()
            else:
                existing_pipe.name = pipe_name
                existing_pipe.description = pipe_desc
                existing_pipe.version = pipe_ver
                self.db.flush()

            pipeline_service.sync_pipeline_db_rows(
                project.id, existing_pipe, parsed_nodes, parsed_edges
            )
            indexed_pipelines += 1

        for existing_pipe in list(
            self.db.scalars(select(Pipeline).where(Pipeline.project_id == project.id)).all()
        ):
            if existing_pipe.definition_path not in discovered_pipeline_paths:
                self.db.delete(existing_pipe)

        project.updated_at = utc_now()
        self.db.commit()

        return ReindexResponse(
            project_id=project.id,
            indexed_skills=indexed_skills,
            indexed_pipelines=indexed_pipelines,
            updated_skills=updated_skills,
            removed_skills=removed_skills,
        )
