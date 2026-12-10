"""SQLAlchemy repository for Execution, NodeExecution, Artifact, and Approval."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import Approval, Artifact, Execution, NodeExecution, Pipeline


class ExecutionRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def list_by_project(self, project_id: str) -> list[Execution]:
        stmt = (
            select(Execution)
            .join(Pipeline, Pipeline.id == Execution.pipeline_id)
            .where(Pipeline.project_id == project_id)
            .options(
                selectinload(Execution.pipeline),
                selectinload(Execution.node_executions).selectinload(NodeExecution.node),
                selectinload(Execution.node_executions).selectinload(NodeExecution.artifacts),
                selectinload(Execution.node_executions).selectinload(NodeExecution.approvals),
            )
            .order_by(Execution.started_at.desc(), Execution.id.desc())
        )
        return list(self.db.scalars(stmt).all())

    def get(self, execution_id: str) -> Execution | None:
        stmt = (
            select(Execution)
            .where(Execution.id == execution_id)
            .options(
                selectinload(Execution.pipeline),
                selectinload(Execution.node_executions).selectinload(NodeExecution.node),
                selectinload(Execution.node_executions).selectinload(NodeExecution.artifacts),
                selectinload(Execution.node_executions).selectinload(NodeExecution.approvals),
            )
        )
        return self.db.scalar(stmt)

    def create_execution(
        self, pipeline_id: str, input_data: dict[str, object]
    ) -> Execution:
        execution = Execution(
            pipeline_id=pipeline_id,
            status="pending",
            input_data=input_data,
        )
        self.db.add(execution)
        self.db.flush()
        return execution

    def create_node_execution(self, execution_id: str, node_id: str) -> NodeExecution:
        ne = NodeExecution(
            execution_id=execution_id,
            node_id=node_id,
            status="pending",
            input_data={},
            output_data={},
        )
        self.db.add(ne)
        self.db.flush()
        return ne

    def add_artifact(
        self, node_execution_id: str, file_path: str, mime_type: str
    ) -> Artifact:
        artifact = Artifact(
            node_execution_id=node_execution_id,
            file_path=file_path,
            mime_type=mime_type,
        )
        self.db.add(artifact)
        self.db.flush()
        return artifact

    def get_artifact(self, artifact_id: str) -> Artifact | None:
        return self.db.get(Artifact, artifact_id)

    def create_approval(self, node_execution_id: str) -> Approval:
        approval = Approval(
            node_execution_id=node_execution_id,
            status="pending",
        )
        self.db.add(approval)
        self.db.flush()
        return approval

    def get_approval(self, approval_id: str) -> Approval | None:
        stmt = (
            select(Approval)
            .where(Approval.id == approval_id)
            .options(
                selectinload(Approval.node_execution)
                .selectinload(NodeExecution.execution)
                .selectinload(Execution.pipeline),
                selectinload(Approval.node_execution).selectinload(NodeExecution.node),
            )
        )
        return self.db.scalar(stmt)

    def list_approvals_by_project(
        self, project_id: str, status_filter: str | None = None
    ) -> list[Approval]:
        stmt = (
            select(Approval)
            .join(NodeExecution, NodeExecution.id == Approval.node_execution_id)
            .join(Execution, Execution.id == NodeExecution.execution_id)
            .join(Pipeline, Pipeline.id == Execution.pipeline_id)
            .where(Pipeline.project_id == project_id)
            .options(
                selectinload(Approval.node_execution).selectinload(NodeExecution.node),
                selectinload(Approval.node_execution).selectinload(NodeExecution.execution),
            )
            .order_by(Approval.requested_at.desc())
        )
        if status_filter:
            stmt = stmt.where(Approval.status == status_filter)
        return list(self.db.scalars(stmt).all())
