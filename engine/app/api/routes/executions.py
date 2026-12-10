"""Workflow execution REST endpoints (FR-05 & FR-06)."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.security import verify_session_token
from app.database.session import get_db
from app.schemas import (
    ArtifactContentResponse,
    ExecutionDetailResponse,
    ExecutionRerunRequest,
    ExecutionResumeRequest,
    ExecutionStartRequest,
    ExecutionSummaryResponse,
    NodeLogsResponse,
)
from app.services.execution_service import ExecutionService

router = APIRouter(
    tags=["executions"],
    dependencies=[Depends(verify_session_token)],
)


@router.get("/projects/{project_id}/executions", response_model=list[ExecutionSummaryResponse])
def list_executions(
    project_id: str, db: Session = Depends(get_db)
) -> list[ExecutionSummaryResponse]:
    return ExecutionService(db).list_executions(project_id)


@router.post(
    "/projects/{project_id}/pipelines/{pipeline_id}/execute",
    response_model=ExecutionDetailResponse,
    status_code=201,
)
def start_execution(
    project_id: str,
    pipeline_id: str,
    payload: ExecutionStartRequest | None = None,
    db: Session = Depends(get_db),
) -> ExecutionDetailResponse:
    return ExecutionService(db).start_execution(
        project_id, pipeline_id, payload or ExecutionStartRequest()
    )


@router.get(
    "/projects/{project_id}/executions/{execution_id}",
    response_model=ExecutionDetailResponse,
)
def get_execution(
    project_id: str, execution_id: str, db: Session = Depends(get_db)
) -> ExecutionDetailResponse:
    return ExecutionService(db).get_execution(project_id, execution_id)


@router.post(
    "/projects/{project_id}/executions/{execution_id}/cancel",
    response_model=ExecutionDetailResponse,
)
async def cancel_execution(
    project_id: str, execution_id: str, db: Session = Depends(get_db)
) -> ExecutionDetailResponse:
    return await ExecutionService(db).cancel_execution(project_id, execution_id)


@router.post(
    "/projects/{project_id}/executions/{execution_id}/resume",
    response_model=ExecutionDetailResponse,
)
def resume_execution(
    project_id: str,
    execution_id: str,
    payload: ExecutionResumeRequest | None = None,
    db: Session = Depends(get_db),
) -> ExecutionDetailResponse:
    req = payload or ExecutionResumeRequest()
    return ExecutionService(db).resume_execution(
        project_id, execution_id, retry_failed=req.retry_failed
    )


@router.post(
    "/projects/{project_id}/executions/{execution_id}/rerun",
    response_model=ExecutionDetailResponse,
)
def rerun_execution(
    project_id: str,
    execution_id: str,
    payload: ExecutionRerunRequest | None = None,
    db: Session = Depends(get_db),
) -> ExecutionDetailResponse:
    req = payload or ExecutionRerunRequest()
    return ExecutionService(db).rerun_execution(
        project_id,
        execution_id,
        from_node_id=req.from_node_id,
        retry_failed=req.retry_failed,
    )


@router.get(
    "/projects/{project_id}/executions/{execution_id}/context",
)
def get_execution_context(
    project_id: str, execution_id: str, db: Session = Depends(get_db)
) -> dict[str, object]:
    return ExecutionService(db).get_execution_context(project_id, execution_id)


@router.post(
    "/projects/{project_id}/executions/{execution_id}/fail",
    response_model=ExecutionDetailResponse,
)
def fail_paused_execution(
    project_id: str, execution_id: str, db: Session = Depends(get_db)
) -> ExecutionDetailResponse:
    return ExecutionService(db).mark_paused_as_failed(project_id, execution_id)


@router.get(
    "/projects/{project_id}/executions/{execution_id}/nodes/{node_execution_id}/logs",
    response_model=NodeLogsResponse,
)
def get_node_logs(
    project_id: str,
    execution_id: str,
    node_execution_id: str,
    db: Session = Depends(get_db),
) -> NodeLogsResponse:
    return ExecutionService(db).get_node_logs(project_id, execution_id, node_execution_id)


@router.get(
    "/projects/{project_id}/executions/{execution_id}/artifacts/{artifact_id}",
    response_model=ArtifactContentResponse,
)
def get_artifact_content(
    project_id: str,
    execution_id: str,
    artifact_id: str,
    db: Session = Depends(get_db),
) -> dict[str, object]:
    return ExecutionService(db).read_artifact(project_id, execution_id, artifact_id)
