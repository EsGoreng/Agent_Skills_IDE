"""Human Approval REST endpoints (FR-05.11 & Section 10.3)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.security import verify_session_token
from app.database.session import get_db
from app.schemas import (
    ApprovalDecisionRequest,
    ApprovalItemResponse,
    ExecutionDetailResponse,
)
from app.services.execution_service import ExecutionService

router = APIRouter(
    tags=["approvals"],
    dependencies=[Depends(verify_session_token)],
)


@router.get("/projects/{project_id}/approvals", response_model=list[ApprovalItemResponse])
def list_approvals(
    project_id: str,
    status_filter: str | None = Query(default=None, alias="status"),
    db: Session = Depends(get_db),
) -> list[ApprovalItemResponse]:
    return ExecutionService(db).list_approvals(project_id, status_filter=status_filter)


@router.post(
    "/projects/{project_id}/approvals/{approval_id}/decide",
    response_model=ExecutionDetailResponse,
)
async def decide_approval(
    project_id: str,
    approval_id: str,
    payload: ApprovalDecisionRequest,
    db: Session = Depends(get_db),
) -> ExecutionDetailResponse:
    return await ExecutionService(db).decide_approval(
        project_id, approval_id, payload.decision, payload.comment
    )
