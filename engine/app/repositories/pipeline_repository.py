"""SQLAlchemy repository for Pipeline, PipelineNode, and PipelineEdge."""

from __future__ import annotations

from sqlalchemy import delete, select
from sqlalchemy.orm import Session, selectinload

from app.models import Pipeline, PipelineEdge, PipelineNode


class PipelineRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def list_by_project(self, project_id: str) -> list[Pipeline]:
        stmt = (
            select(Pipeline)
            .where(Pipeline.project_id == project_id)
            .options(selectinload(Pipeline.nodes), selectinload(Pipeline.edges))
            .order_by(Pipeline.name.asc(), Pipeline.created_at.desc())
        )
        return list(self.db.scalars(stmt).all())

    def get(self, project_id: str, pipeline_id: str) -> Pipeline | None:
        stmt = (
            select(Pipeline)
            .where(Pipeline.id == pipeline_id, Pipeline.project_id == project_id)
            .options(selectinload(Pipeline.nodes), selectinload(Pipeline.edges))
        )
        return self.db.scalar(stmt)

    def get_by_definition_path(self, project_id: str, definition_path: str) -> Pipeline | None:
        stmt = (
            select(Pipeline)
            .where(
                Pipeline.project_id == project_id,
                Pipeline.definition_path == definition_path,
            )
            .options(selectinload(Pipeline.nodes), selectinload(Pipeline.edges))
        )
        return self.db.scalar(stmt)

    def create(
        self,
        *,
        project_id: str,
        name: str,
        description: str,
        definition_path: str,
        version: str,
    ) -> Pipeline:
        pipeline = Pipeline(
            project_id=project_id,
            name=name,
            description=description,
            definition_path=definition_path,
            version=version,
        )
        self.db.add(pipeline)
        self.db.flush()
        return pipeline

    def replace_graph(
        self,
        pipeline: Pipeline,
        nodes: list[PipelineNode],
        edges: list[PipelineEdge],
    ) -> None:
        self.db.execute(delete(PipelineEdge).where(PipelineEdge.pipeline_id == pipeline.id))
        self.db.execute(delete(PipelineNode).where(PipelineNode.pipeline_id == pipeline.id))
        self.db.flush()
        for node in nodes:
            self.db.add(node)
        for edge in edges:
            self.db.add(edge)
        self.db.flush()
        self.db.expire(pipeline, ["nodes", "edges"])

    def delete(self, pipeline: Pipeline) -> None:
        self.db.delete(pipeline)
        self.db.flush()
