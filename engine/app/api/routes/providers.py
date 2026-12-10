"""CLI Provider Management REST endpoints (FR-04)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.security import verify_session_token
from app.database.session import get_db
from app.schemas import (
    ProviderCreateCustomRequest,
    ProviderLogEntry,
    ProviderResponse,
    ProviderTestRequest,
    ProviderTestResponse,
    ProviderUpdateRequest,
)
from app.services.provider_service import ProviderService

router = APIRouter(
    tags=["providers"],
    dependencies=[Depends(verify_session_token)],
)


@router.get("/projects/{project_id}/providers", response_model=list[ProviderResponse])
def list_providers(project_id: str, db: Session = Depends(get_db)) -> list[ProviderResponse]:
    return ProviderService(db).list_providers(project_id)


@router.post("/projects/{project_id}/providers/detect", response_model=list[ProviderResponse])
async def detect_providers(
    project_id: str, db: Session = Depends(get_db)
) -> list[ProviderResponse]:
    return await ProviderService(db).detect_all_providers(project_id)


@router.post(
    "/projects/{project_id}/providers/custom",
    response_model=ProviderResponse,
    status_code=201,
)
def create_custom_provider(
    project_id: str,
    payload: ProviderCreateCustomRequest,
    db: Session = Depends(get_db),
) -> ProviderResponse:
    return ProviderService(db).create_custom_provider(project_id, payload)


@router.put(
    "/projects/{project_id}/providers/{provider_id}",
    response_model=ProviderResponse,
)
def update_provider(
    project_id: str,
    provider_id: str,
    payload: ProviderUpdateRequest,
    db: Session = Depends(get_db),
) -> ProviderResponse:
    return ProviderService(db).update_provider(project_id, provider_id, payload)


@router.delete("/projects/{project_id}/providers/{provider_id}/override")
def delete_provider_override(
    project_id: str, provider_id: str, db: Session = Depends(get_db)
) -> dict[str, bool]:
    return ProviderService(db).delete_project_override(project_id, provider_id)


@router.post(
    "/projects/{project_id}/providers/{provider_id}/check",
    response_model=ProviderResponse,
)
async def check_provider_status(
    project_id: str, provider_id: str, db: Session = Depends(get_db)
) -> ProviderResponse:
    return await ProviderService(db).check_provider(project_id, provider_id)


@router.post(
    "/projects/{project_id}/providers/{provider_id}/test",
    response_model=ProviderTestResponse,
)
async def test_provider(
    project_id: str,
    provider_id: str,
    payload: ProviderTestRequest,
    db: Session = Depends(get_db),
) -> ProviderTestResponse:
    return await ProviderService(db).test_provider(project_id, provider_id, payload)


@router.get(
    "/projects/{project_id}/providers/{provider_id}/logs",
    response_model=list[ProviderLogEntry],
)
def list_provider_logs(
    project_id: str,
    provider_id: str,
    all_providers: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> list[ProviderLogEntry]:
    filter_id = None if all_providers else provider_id
    return ProviderService(db).list_provider_logs(project_id, provider_id=filter_id)
