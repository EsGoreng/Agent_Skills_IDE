"""Workflow execution lifecycle, approval decisions, logs, and artifact service."""

from __future__ import annotations

from collections import defaultdict, deque
from pathlib import Path
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.events import event_bus
from app.core.filesystem import PathTraversalError, resolve_within_root
from app.models import Approval, Execution, NodeExecution
from app.models.base import utc_now
from app.orchestration.checkpoint import ExecutionCheckpoint, load_checkpoint, save_checkpoint
from app.orchestration.context import load_execution_context, save_execution_context
from app.orchestration.scheduler import _compute_managed_scopes, execution_scheduler
from app.repositories.execution_repository import ExecutionRepository
from app.repositories.pipeline_repository import PipelineRepository
from app.repositories.project_repository import ProjectRepository
from app.schemas import (
    ApprovalItemResponse,
    ArtifactResponse,
    ExecutionDetailResponse,
    ExecutionStartRequest,
    ExecutionSummaryResponse,
    NodeExecutionResponse,
    NodeLogsResponse,
)
from app.services.pipeline_service import PipelineService
from app.services.project_service import ProjectService


class ExecutionService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.projects = ProjectRepository(db)
        self.pipelines = PipelineRepository(db)
        self.executions = ExecutionRepository(db)

    def _require_project(self, project_id: str):
        project = self.projects.get(project_id)
        if not project:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
        return project

    def _to_summary(self, ex: Execution) -> ExecutionSummaryResponse:
        return ExecutionSummaryResponse(
            id=ex.id,
            pipeline_id=ex.pipeline_id,
            pipeline_name=ex.pipeline.name if ex.pipeline else "Unknown",
            status=ex.status,
            started_at=ex.started_at,
            finished_at=ex.finished_at,
            error_message=ex.error_message,
            node_count=len(ex.node_executions),
        )

    def _to_detail(self, project_root: str, ex: Execution) -> ExecutionDetailResponse:
        root = Path(project_root).resolve()
        node_items: list[NodeExecutionResponse] = []
        for ne in ex.node_executions:
            artifacts: list[ArtifactResponse] = []
            for art in ne.artifacts:
                art_path = Path(art.file_path).resolve()
                try:
                    rel = art_path.relative_to(root).as_posix()
                except ValueError:
                    rel = art_path.name
                artifacts.append(
                    ArtifactResponse(
                        id=art.id,
                        node_execution_id=art.node_execution_id,
                        file_path=art.file_path,
                        relative_path=rel,
                        filename=art_path.name,
                        mime_type=art.mime_type,
                    )
                )

            approvals = [
                ApprovalItemResponse(
                    id=ap.id,
                    execution_id=ex.id,
                    pipeline_name=ex.pipeline.name if ex.pipeline else "",
                    node_execution_id=ap.node_execution_id,
                    node_id=ne.node_id,
                    node_name=ne.node.name if ne.node else "",
                    message=str((ne.node.config or {}).get("message") or "")
                    if ne.node
                    else "",
                    require_comment=bool((ne.node.config or {}).get("require_comment", False))
                    if ne.node
                    else False,
                    status=ap.status,
                    decision=ap.decision,
                    requested_at=ap.requested_at,
                    decided_at=ap.decided_at,
                    upstream_summary=str((ne.output_data or {}).get("text") or ""),
                )
                for ap in ne.approvals
            ]

            node_items.append(
                NodeExecutionResponse(
                    id=ne.id,
                    execution_id=ne.execution_id,
                    node_id=ne.node_id,
                    node_name=ne.node.name if ne.node else ne.node_id,
                    node_type=ne.node.node_type if ne.node else "skill",
                    status=ne.status,
                    process_id=ne.process_id,
                    stdout_path=ne.stdout_path,
                    stderr_path=ne.stderr_path,
                    input_data=dict(ne.input_data or {}),
                    output_data=dict(ne.output_data or {}),
                    started_at=ne.started_at,
                    finished_at=ne.finished_at,
                    artifacts=artifacts,
                    approvals=approvals,
                )
            )

        return ExecutionDetailResponse(
            id=ex.id,
            pipeline_id=ex.pipeline_id,
            pipeline_name=ex.pipeline.name if ex.pipeline else "Unknown",
            status=ex.status,
            input_data=dict(ex.input_data or {}),
            started_at=ex.started_at,
            finished_at=ex.finished_at,
            error_message=ex.error_message,
            node_executions=node_items,
        )

    def list_executions(self, project_id: str) -> list[ExecutionSummaryResponse]:
        self._require_project(project_id)
        return [self._to_summary(ex) for ex in self.executions.list_by_project(project_id)]

    def get_execution(self, project_id: str, execution_id: str) -> ExecutionDetailResponse:
        project = self._require_project(project_id)
        ex = self.executions.get(execution_id)
        if not ex or not ex.pipeline or ex.pipeline.project_id != project_id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Execution not found.")
        return self._to_detail(project.root_path, ex)

    def start_execution(
        self, project_id: str, pipeline_id: str, req: ExecutionStartRequest
    ) -> ExecutionDetailResponse:
        project = self._require_project(project_id)
        pipeline = self.pipelines.get(project_id, pipeline_id)
        if not pipeline:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pipeline not found.")

        pipe_doc = PipelineService(self.db).get_pipeline(project_id, pipeline_id)
        if not pipe_doc.validation.valid:
            reasons = "; ".join(err.message for err in pipe_doc.validation.errors)
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Pipeline validation failed: {reasons}",
            )

        settings = ProjectService(self.db).get_settings(project_id)
        concurrency = req.max_concurrency or settings.max_concurrency or 4

        execution = self.executions.create_execution(pipeline_id, req.input_data)
        for node in pipeline.nodes:
            if node.node_type != "group":
                self.executions.create_node_execution(execution.id, node.id)
        self.db.commit()

        save_checkpoint(
            project.root_path,
            ExecutionCheckpoint(
                execution_id=execution.id,
                pipeline_id=pipeline.id,
                status="pending",
            ),
        )
        execution_scheduler.launch(execution.id, max_concurrency=concurrency)
        loaded = self.executions.get(execution.id)
        assert loaded is not None
        return self._to_detail(project.root_path, loaded)

    async def cancel_execution(self, project_id: str, execution_id: str) -> ExecutionDetailResponse:
        project = self._require_project(project_id)
        ex = self.executions.get(execution_id)
        if not ex or not ex.pipeline or ex.pipeline.project_id != project_id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Execution not found.")

        if ex.status in {"succeeded", "failed", "cancelled"}:
            return self._to_detail(project.root_path, ex)

        ex.status = "cancelling"
        self.db.commit()
        await event_bus.publish("execution.status", execution_id, {"status": "cancelling"})
        await execution_scheduler.cancel(execution_id)

        # If scheduler wasn't actively running (e.g. paused execution), finalize immediately
        self.db.expire_all()
        ex = self.executions.get(execution_id)
        assert ex is not None
        if ex.status not in {"cancelled", "succeeded", "failed"}:
            for ne in ex.node_executions:
                if ne.status in {"pending", "queued", "running", "retrying", "waiting_approval"}:
                    ne.status = "cancelled"
                    ne.finished_at = utc_now()
            ex.status = "cancelled"
            ex.finished_at = utc_now()
            ex.error_message = "Execution cancelled by user."
            self.db.commit()
            await event_bus.publish("execution.status", execution_id, {"status": "cancelled"})

        return self._to_detail(project.root_path, ex)

    def resume_execution(
        self, project_id: str, execution_id: str, retry_failed: bool = True
    ) -> ExecutionDetailResponse:
        project = self._require_project(project_id)
        ex = self.executions.get(execution_id)
        if not ex or not ex.pipeline or ex.pipeline.project_id != project_id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Execution not found.")

        if ex.status not in {"paused", "pending"}:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot resume execution in status '{ex.status}'.",
            )

        pending_approvals = [
            ap
            for ne in ex.node_executions
            for ap in ne.approvals
            if ap.status == "pending"
        ]
        if pending_approvals:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot resume while a Human Approval decision is still pending.",
            )

        checkpoint = load_checkpoint(project.root_path, execution_id)
        if checkpoint is not None:
            for ne in ex.node_executions:
                saved = checkpoint.node_states.get(ne.node_id)
                if saved and ne.status == "pending" and saved.get("status") in {"succeeded", "skipped"}:
                    ne.status = str(saved["status"])
                    ne.output_data = dict(saved.get("output_data") or {})

        if retry_failed:
            for ne in ex.node_executions:
                if ne.status == "failed":
                    ne.status = "pending"
                    ne.finished_at = None

        self.db.commit()
        settings = ProjectService(self.db).get_settings(project_id)
        execution_scheduler.launch(execution_id, max_concurrency=settings.max_concurrency or 4)
        loaded = self.executions.get(execution_id)
        assert loaded is not None
        return self._to_detail(project.root_path, loaded)

    def rerun_execution(
        self,
        project_id: str,
        execution_id: str,
        *,
        from_node_id: str | None = None,
        retry_failed: bool = True,
    ) -> ExecutionDetailResponse:
        project = self._require_project(project_id)
        ex = self.executions.get(execution_id)
        if not ex or not ex.pipeline or ex.pipeline.project_id != project_id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Execution not found.")

        if ex.status in {"running", "cancelling"}:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Cannot re-run execution while it is '{ex.status}'.",
            )

        pending_approvals = [
            ap
            for ne in ex.node_executions
            for ap in ne.approvals
            if ap.status == "pending"
        ]
        if pending_approvals:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot re-run while a Human Approval decision is still pending.",
            )

        exec_nodes = [n for n in ex.pipeline.nodes if n.node_type != "group"]
        node_ids = {n.id for n in exec_nodes}
        edges = list(ex.pipeline.edges)

        outgoing: dict[str, list[str]] = defaultdict(list)
        for edge in edges:
            outgoing[edge.source_node_id].append(edge.target_node_id)

        foreach_scopes, loop_scopes, _ = _compute_managed_scopes(exec_nodes, edges)

        reset_ids: set[str] = set()
        if from_node_id:
            if from_node_id not in node_ids:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Node '{from_node_id}' not found in pipeline.",
                )
            seeds = [from_node_id]
        else:
            target_statuses = {"failed", "cancelled", "skipped"} if retry_failed else {"cancelled", "skipped"}
            seeds = [ne.node_id for ne in ex.node_executions if ne.status in target_statuses]
            if not seeds:
                seeds = [ne.node_id for ne in ex.node_executions if ne.status != "succeeded"]

        # If a seed is inside a foreach/loop scope, also include its owning controller
        for ctrl_id, scope in {**foreach_scopes, **loop_scopes}.items():
            if any(s in scope for s in seeds) and ctrl_id not in seeds:
                seeds.append(ctrl_id)

        dq: deque[str] = deque(seeds)
        while dq:
            nid = dq.popleft()
            if nid in reset_ids:
                continue
            reset_ids.add(nid)
            for child in outgoing.get(nid, []):
                dq.append(child)
            for sub in foreach_scopes.get(nid, set()) | loop_scopes.get(nid, set()):
                dq.append(sub)

        for ne in ex.node_executions:
            if ne.node_id in reset_ids:
                ne.status = "pending"
                ne.started_at = None
                ne.finished_at = None
                ne.process_id = None
                ne.output_data = {}

        ex.status = "paused"
        ex.finished_at = None
        ex.error_message = None
        self.db.commit()

        # Sync checkpoint & blackboard context with preserved succeeded nodes
        ctx_store = load_execution_context(
            project.root_path,
            execution_id,
            pipeline_id=ex.pipeline_id,
            pipeline_input=dict(ex.input_data or {}),
        )
        for rid in reset_ids:
            ctx_store.nodes.pop(rid, None)
        save_execution_context(project.root_path, ctx_store)

        save_checkpoint(
            project.root_path,
            ExecutionCheckpoint(
                execution_id=execution_id,
                pipeline_id=ex.pipeline_id,
                status="paused",
                node_states={
                    ne.node_id: {
                        "status": ne.status,
                        "output_data": dict(ne.output_data or {}),
                    }
                    for ne in ex.node_executions
                },
            ),
        )

        settings = ProjectService(self.db).get_settings(project_id)
        execution_scheduler.launch(execution_id, max_concurrency=settings.max_concurrency or 4)
        loaded = self.executions.get(execution_id)
        assert loaded is not None
        return self._to_detail(project.root_path, loaded)

    def get_execution_context(self, project_id: str, execution_id: str) -> dict[str, Any]:
        project = self._require_project(project_id)
        ex = self.executions.get(execution_id)
        if not ex or not ex.pipeline or ex.pipeline.project_id != project_id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Execution not found.")
        store = load_execution_context(
            project.root_path,
            execution_id,
            pipeline_id=ex.pipeline_id,
            pipeline_input=dict(ex.input_data or {}),
        )
        return store.to_dict()

    def mark_paused_as_failed(self, project_id: str, execution_id: str) -> ExecutionDetailResponse:
        project = self._require_project(project_id)
        ex = self.executions.get(execution_id)
        if not ex or not ex.pipeline or ex.pipeline.project_id != project_id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Execution not found.")
        if ex.status != "paused":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Only paused executions can be marked as failed.",
            )
        ex.status = "failed"
        ex.finished_at = utc_now()
        self.db.commit()
        return self._to_detail(project.root_path, ex)

    def get_node_logs(
        self, project_id: str, execution_id: str, node_execution_id: str
    ) -> NodeLogsResponse:
        project = self._require_project(project_id)
        ex = self.executions.get(execution_id)
        if not ex or not ex.pipeline or ex.pipeline.project_id != project_id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Execution not found.")
        ne = next((item for item in ex.node_executions if item.id == node_execution_id), None)
        if not ne:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Node execution not found.")

        def _safe_read(path_str: str | None) -> str:
            if not path_str:
                return ""
            try:
                resolved = resolve_within_root(project.root_path, path_str)
            except PathTraversalError:
                return ""
            if not resolved.exists():
                return ""
            max_bytes = 512_000
            size = resolved.stat().st_size
            if size <= max_bytes:
                return resolved.read_text(encoding="utf-8", errors="replace")
            with resolved.open("rb") as handle:
                handle.seek(-max_bytes, 2)
                tail = handle.read(max_bytes).decode("utf-8", errors="replace")
            return f"[VSP: showing last {max_bytes // 1024} KB of {size} bytes; full log at {resolved.name}]\n{tail}"

        return NodeLogsResponse(
            node_execution_id=ne.id,
            stdout=_safe_read(ne.stdout_path),
            stderr=_safe_read(ne.stderr_path),
        )

    def read_artifact(self, project_id: str, execution_id: str, artifact_id: str) -> dict[str, Any]:
        project = self._require_project(project_id)
        art = self.executions.get_artifact(artifact_id)
        if not art:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Artifact not found.")
        ne = self.db.get(NodeExecution, art.node_execution_id)
        if not ne or ne.execution_id != execution_id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Artifact not found.")

        try:
            resolved = resolve_within_root(project.root_path, art.file_path)
        except PathTraversalError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
        if not resolved.exists():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Artifact file missing.")

        is_text = art.mime_type.startswith("text/") or art.mime_type in {
            "application/json",
            "application/xml",
        } or resolved.suffix.lower() in {".md", ".txt", ".json", ".yaml", ".yml", ".log", ".csv"}
        content = resolved.read_text(encoding="utf-8", errors="replace") if is_text else None
        return {
            "id": art.id,
            "filename": resolved.name,
            "mime_type": art.mime_type,
            "size_bytes": resolved.stat().st_size,
            "content": content,
        }

    def list_approvals(
        self, project_id: str, status_filter: str | None = None
    ) -> list[ApprovalItemResponse]:
        self._require_project(project_id)
        rows = self.executions.list_approvals_by_project(project_id, status_filter=status_filter)
        items: list[ApprovalItemResponse] = []
        for ap in rows:
            ne = ap.node_execution
            ex = ne.execution if ne else None
            node = ne.node if ne else None
            items.append(
                ApprovalItemResponse(
                    id=ap.id,
                    execution_id=ex.id if ex else "",
                    pipeline_name=ex.pipeline.name if ex and ex.pipeline else "",
                    node_execution_id=ap.node_execution_id,
                    node_id=ne.node_id if ne else "",
                    node_name=node.name if node else "",
                    message=str((node.config or {}).get("message") or "") if node else "",
                    require_comment=bool((node.config or {}).get("require_comment", False))
                    if node
                    else False,
                    status=ap.status,
                    decision=ap.decision,
                    requested_at=ap.requested_at,
                    decided_at=ap.decided_at,
                    upstream_summary=str((ne.output_data or {}).get("text") or "") if ne else "",
                )
            )
        return items

    async def decide_approval(
        self,
        project_id: str,
        approval_id: str,
        decision: str,
        comment: str = "",
    ) -> ExecutionDetailResponse:
        project = self._require_project(project_id)
        ap: Approval | None = self.executions.get_approval(approval_id)
        if (
            not ap
            or not ap.node_execution
            or not ap.node_execution.execution
            or not ap.node_execution.execution.pipeline
            or ap.node_execution.execution.pipeline.project_id != project_id
        ):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Approval not found.")

        if ap.status != "pending":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Approval already decided as '{ap.status}'.",
            )

        ne = ap.node_execution
        node = ne.node
        ex = ne.execution
        if decision == "approved" and node and bool((node.config or {}).get("require_comment")) and not comment.strip():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This approval requires a decision comment.",
            )

        ap.status = decision
        ap.decision = comment.strip() or decision
        ap.decided_at = utc_now()

        if decision == "approved":
            ne.status = "succeeded"
            ne.finished_at = utc_now()
            ne.output_data = {
                **(ne.output_data or {}),
                "approved": True,
                "decision": ap.decision,
                "result": "approved",
            }
            self.db.commit()
            await event_bus.publish(
                "approval.decided",
                ex.id,
                {"approval_id": ap.id, "status": "approved", "node_id": ne.node_id},
            )
            return self.resume_execution(project_id, ex.id, retry_failed=False)

        ne.status = "failed"
        ne.finished_at = utc_now()
        ne.output_data = {
            **(ne.output_data or {}),
            "approved": False,
            "decision": ap.decision,
            "error": f"Rejected by user: {ap.decision}",
        }
        ex.status = "failed"
        ex.finished_at = utc_now()
        ex.error_message = f"Rejected at approval '{node.name if node else ne.node_id}': {ap.decision}"
        self.db.commit()
        await event_bus.publish(
            "approval.decided",
            ex.id,
            {"approval_id": ap.id, "status": "rejected", "node_id": ne.node_id},
        )
        await event_bus.publish(
            "execution.status",
            ex.id,
            {"status": "failed", "error_message": ex.error_message},
        )
        return self._to_detail(project.root_path, ex)


def reconcile_interrupted_executions() -> None:
    """On engine startup, mark interrupted 'running'/'cancelling' runs as 'paused' for safe resume."""
    from app.database.session import get_session_factory

    factory = get_session_factory()
    with factory() as db:
        from sqlalchemy import select

        running = list(
            db.scalars(select(Execution).where(Execution.status.in_(["running", "cancelling"]))).all()
        )
        for ex in running:
            for ne in ex.node_executions:
                if ne.status in {"running", "queued", "retrying"}:
                    ne.status = "pending"
            ex.status = "paused"
            ex.error_message = "Engine restarted while execution was active. Ready to resume from checkpoint."
        if running:
            db.commit()
