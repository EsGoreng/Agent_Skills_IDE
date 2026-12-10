"""SQLAlchemy repository for Skill metadata and pipeline reference checks."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Pipeline, PipelineNode, Skill


class SkillRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def list_by_project(self, project_id: str) -> list[Skill]:
        stmt = (
            select(Skill)
            .where(Skill.project_id == project_id)
            .order_by(Skill.name.asc(), Skill.path.asc())
        )
        return list(self.db.scalars(stmt).all())

    def get(self, project_id: str, skill_id: str) -> Skill | None:
        stmt = select(Skill).where(Skill.id == skill_id, Skill.project_id == project_id)
        return self.db.scalar(stmt)

    def get_by_path(self, project_id: str, path: str) -> Skill | None:
        stmt = select(Skill).where(Skill.project_id == project_id, Skill.path == path)
        return self.db.scalar(stmt)

    def create(
        self,
        project_id: str,
        name: str,
        description: str,
        path: str,
        version: str,
        checksum: str,
    ) -> Skill:
        skill = Skill(
            project_id=project_id,
            name=name,
            description=description,
            path=path,
            version=version,
            checksum=checksum,
        )
        self.db.add(skill)
        self.db.flush()
        return skill

    def delete(self, skill: Skill) -> None:
        self.db.delete(skill)
        self.db.flush()

    def get_referencing_pipeline_names(self, skill_id: str) -> list[str]:
        stmt = (
            select(Pipeline.name)
            .join(PipelineNode, PipelineNode.pipeline_id == Pipeline.id)
            .where(PipelineNode.skill_id == skill_id)
            .distinct()
        )
        return list(self.db.scalars(stmt).all())
