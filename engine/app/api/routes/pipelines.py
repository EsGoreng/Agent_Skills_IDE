"""Visual Pipeline Designer REST endpoints (FR-03)."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.security import verify_session_token
from app.database.session import get_db
from app.schemas import (
    PipelineCreateRequest,
    PipelineDocumentResponse,
    PipelineExportResponse,
    PipelineImportRequest,
    PipelineSaveRequest,
    PipelineSummaryResponse,
    PipelineValidateRequest,
    PipelineValidationResponse,
)
from app.services.pipeline_service import PipelineService

router = APIRouter(
    tags=["pipelines"],
    dependencies=[Depends(verify_session_token)],
)


@router.get("/projects/{project_id}/pipelines", response_model=list[PipelineSummaryResponse])
def list_pipelines(
    project_id: str, db: Session = Depends(get_db)
) -> list[PipelineSummaryResponse]:
    return PipelineService(db).list_pipelines(project_id)


@router.post(
    "/projects/{project_id}/pipelines",
    response_model=PipelineDocumentResponse,
    status_code=201,
)
def create_pipeline(
    project_id: str,
    payload: PipelineCreateRequest,
    db: Session = Depends(get_db),
) -> PipelineDocumentResponse:
    return PipelineService(db).create_pipeline(project_id, payload)


@router.post(
    "/projects/{project_id}/pipelines/validate",
    response_model=PipelineValidationResponse,
)
def validate_pipeline(
    project_id: str,
    payload: PipelineValidateRequest,
    db: Session = Depends(get_db),
) -> PipelineValidationResponse:
    return PipelineService(db).validate_graph_payload(project_id, payload.nodes, payload.edges)


@router.post(
    "/projects/{project_id}/pipelines/import",
    response_model=PipelineDocumentResponse,
    status_code=201,
)
def import_pipeline(
    project_id: str,
    payload: PipelineImportRequest,
    db: Session = Depends(get_db),
) -> PipelineDocumentResponse:
    return PipelineService(db).import_pipeline(project_id, payload)


@router.get(
    "/projects/{project_id}/pipelines/{pipeline_id}",
    response_model=PipelineDocumentResponse,
)
def get_pipeline(
    project_id: str, pipeline_id: str, db: Session = Depends(get_db)
) -> PipelineDocumentResponse:
    return PipelineService(db).get_pipeline(project_id, pipeline_id)


@router.put(
    "/projects/{project_id}/pipelines/{pipeline_id}",
    response_model=PipelineDocumentResponse,
)
def save_pipeline(
    project_id: str,
    pipeline_id: str,
    payload: PipelineSaveRequest,
    db: Session = Depends(get_db),
) -> PipelineDocumentResponse:
    return PipelineService(db).save_pipeline(project_id, pipeline_id, payload)


@router.delete("/projects/{project_id}/pipelines/{pipeline_id}")
def delete_pipeline(
    project_id: str, pipeline_id: str, db: Session = Depends(get_db)
) -> dict[str, bool]:
    return PipelineService(db).delete_pipeline(project_id, pipeline_id)


@router.get(
    "/projects/{project_id}/pipelines/{pipeline_id}/export",
    response_model=PipelineExportResponse,
)
def export_pipeline(
    project_id: str,
    pipeline_id: str,
    format: Literal["yaml", "json"] = Query(default="yaml"),
    db: Session = Depends(get_db),
) -> PipelineExportResponse:
    return PipelineService(db).export_pipeline(project_id, pipeline_id, fmt=format)
