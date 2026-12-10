"""Skill management endpoints (FR-02.1 to FR-02.8)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.security import verify_session_token
from app.database.session import get_db
from app.schemas import (
    DeleteResultResponse,
    SkillCreateRequest,
    SkillDocumentResponse,
    SkillImportPreviewRequest,
    SkillImportPreviewResponse,
    SkillImportRequest,
    SkillSummaryResponse,
    SkillTemplateResponse,
    SkillTestRequest,
    SkillTestResponse,
    SkillUpdateRequest,
    SkillValidateRequest,
    SkillValidationResult,
)
from app.services.provider_service import ProviderService
from app.services.skill_service import SkillService

router = APIRouter(
    tags=["skills"],
    dependencies=[Depends(verify_session_token)],
)


@router.get("/skills/templates", response_model=list[SkillTemplateResponse])
def list_skill_templates(db: Session = Depends(get_db)) -> list[SkillTemplateResponse]:
    return SkillService(db).list_templates()


@router.post("/skills/validate", response_model=SkillValidationResult)
def validate_skill_payload(
    payload: SkillValidateRequest, db: Session = Depends(get_db)
) -> SkillValidationResult:
    return SkillService(db).validate_raw(payload.raw_markdown)


@router.get("/projects/{project_id}/skills", response_model=list[SkillSummaryResponse])
def list_skills(
    project_id: str,
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[SkillSummaryResponse]:
    return SkillService(db).list_skills(project_id, query=q)


@router.post("/projects/{project_id}/skills", response_model=SkillDocumentResponse, status_code=201)
def create_skill(
    project_id: str,
    payload: SkillCreateRequest,
    db: Session = Depends(get_db),
) -> SkillDocumentResponse:
    return SkillService(db).create_skill(project_id, payload)


@router.post(
    "/projects/{project_id}/skills/import/preview",
    response_model=SkillImportPreviewResponse,
)
def preview_import_skill(
    project_id: str,
    payload: SkillImportPreviewRequest,
    db: Session = Depends(get_db),
) -> SkillImportPreviewResponse:
    return SkillService(db).preview_import(project_id, payload.source_path)


@router.post(
    "/projects/{project_id}/skills/import",
    response_model=SkillDocumentResponse,
    status_code=201,
)
def import_skill(
    project_id: str,
    payload: SkillImportRequest,
    db: Session = Depends(get_db),
) -> SkillDocumentResponse:
    return SkillService(db).import_skill(project_id, payload)


@router.get("/projects/{project_id}/skills/{skill_id}", response_model=SkillDocumentResponse)
def get_skill(
    project_id: str, skill_id: str, db: Session = Depends(get_db)
) -> SkillDocumentResponse:
    return SkillService(db).get_skill(project_id, skill_id)


@router.put("/projects/{project_id}/skills/{skill_id}", response_model=SkillDocumentResponse)
def update_skill(
    project_id: str,
    skill_id: str,
    payload: SkillUpdateRequest,
    db: Session = Depends(get_db),
) -> SkillDocumentResponse:
    return SkillService(db).update_skill(project_id, skill_id, payload)


@router.delete("/projects/{project_id}/skills/{skill_id}", response_model=DeleteResultResponse)
def delete_skill(
    project_id: str,
    skill_id: str,
    force: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> DeleteResultResponse:
    return SkillService(db).delete_skill(project_id, skill_id, force=force)


@router.post("/projects/{project_id}/skills/{skill_id}/test", response_model=SkillTestResponse)
async def test_skill_with_provider(
    project_id: str,
    skill_id: str,
    payload: SkillTestRequest,
    db: Session = Depends(get_db),
) -> SkillTestResponse:
    return await ProviderService(db).test_skill(project_id, skill_id, payload)
