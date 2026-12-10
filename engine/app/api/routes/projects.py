"""Project and workspace management endpoints (FR-01, FR-07)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.security import verify_session_token
from app.database.session import get_db
from app.schemas import (
    ProjectCreateRequest,
    ProjectImportRequest,
    ProjectImportResponse,
    ProjectOpenRequest,
    ProjectRenameRequest,
    ProjectResponse,
    ProjectSettingsPayload,
    ReindexResponse,
)
from app.services.project_service import ProjectService
from app.services.workspace_watcher import watcher_manager

router = APIRouter(
    prefix="/projects",
    tags=["projects"],
    dependencies=[Depends(verify_session_token)],
)


@router.get("", response_model=list[ProjectResponse])
def list_projects(db: Session = Depends(get_db)) -> list[ProjectResponse]:
    return ProjectService(db).list_projects()


@router.post("", response_model=ProjectResponse, status_code=201)
def create_project(
    payload: ProjectCreateRequest, db: Session = Depends(get_db)
) -> ProjectResponse:
    project = ProjectService(db).create_project(payload)
    watcher_manager.watch_project(project.id, project.root_path)
    return project


@router.post("/open", response_model=ProjectResponse)
def open_project(payload: ProjectOpenRequest, db: Session = Depends(get_db)) -> ProjectResponse:
    project = ProjectService(db).open_project(payload)
    watcher_manager.watch_project(project.id, project.root_path)
    return project


@router.post("/import", response_model=ProjectImportResponse)
def import_project(
    payload: ProjectImportRequest, db: Session = Depends(get_db)
) -> ProjectImportResponse:
    result = ProjectService(db).import_project(payload)
    watcher_manager.watch_project(result.project.id, result.project.root_path)
    return result


@router.get("/{project_id}", response_model=ProjectResponse)
def get_project(project_id: str, db: Session = Depends(get_db)) -> ProjectResponse:
    project = ProjectService(db).get_project(project_id)
    watcher_manager.watch_project(project.id, project.root_path)
    return project


@router.patch("/{project_id}/rename", response_model=ProjectResponse)
def rename_project(
    project_id: str, payload: ProjectRenameRequest, db: Session = Depends(get_db)
) -> ProjectResponse:
    return ProjectService(db).rename_project(project_id, payload.name)


@router.delete("/{project_id}")
def delete_project(
    project_id: str,
    delete_files: bool = Query(default=False),
    confirm_delete_files: bool = Query(default=False),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    return ProjectService(db).delete_project(
        project_id, delete_files=delete_files, confirm_delete_files=confirm_delete_files
    )


@router.get("/{project_id}/settings", response_model=ProjectSettingsPayload)
def get_project_settings(
    project_id: str, db: Session = Depends(get_db)
) -> ProjectSettingsPayload:
    return ProjectService(db).get_settings(project_id)


@router.put("/{project_id}/settings", response_model=ProjectSettingsPayload)
def update_project_settings(
    project_id: str,
    payload: ProjectSettingsPayload,
    db: Session = Depends(get_db),
) -> ProjectSettingsPayload:
    return ProjectService(db).update_settings(project_id, payload)


@router.post("/{project_id}/reindex", response_model=ReindexResponse)
def reindex_project(project_id: str, db: Session = Depends(get_db)) -> ReindexResponse:
    return ProjectService(db).reindex_project(project_id)
