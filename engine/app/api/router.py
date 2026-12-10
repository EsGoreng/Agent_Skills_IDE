"""Main API v1 router."""

from fastapi import APIRouter

from app.api.routes import (
    approvals,
    events,
    executions,
    health,
    pipelines,
    projects,
    providers,
    skills,
)

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(health.router)
api_router.include_router(projects.router)
api_router.include_router(providers.router)
api_router.include_router(pipelines.router)
api_router.include_router(executions.router)
api_router.include_router(approvals.router)
api_router.include_router(events.router)
api_router.include_router(skills.router)
