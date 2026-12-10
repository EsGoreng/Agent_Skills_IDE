"""SQLAlchemy repository for Project entities."""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Pipeline, Project, Skill


class ProjectRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def list_all(self) -> list[Project]:
        stmt = select(Project).order_by(Project.updated_at.desc(), Project.name.asc())
        return list(self.db.scalars(stmt).all())

    def get(self, project_id: str) -> Project | None:
        return self.db.get(Project, project_id)

    def get_by_root_path(self, root_path: str) -> Project | None:
        stmt = select(Project).where(Project.root_path == root_path)
        return self.db.scalar(stmt)

    def create(self, name: str, description: str, root_path: str) -> Project:
        project = Project(name=name, description=description, root_path=root_path)
        self.db.add(project)
        self.db.flush()
        return project

    def delete(self, project: Project) -> None:
        self.db.delete(project)
        self.db.flush()

    def count_skills(self, project_id: str) -> int:
        stmt = select(func.count()).select_from(Skill).where(Skill.project_id == project_id)
        return int(self.db.scalar(stmt) or 0)

    def count_pipelines(self, project_id: str) -> int:
        stmt = select(func.count()).select_from(Pipeline).where(Pipeline.project_id == project_id)
        return int(self.db.scalar(stmt) or 0)
