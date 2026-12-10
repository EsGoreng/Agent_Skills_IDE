"""Async DAG workflow scheduler supporting parallel, conditional, retry, approval, and cancel."""

from __future__ import annotations

import asyncio
import contextlib
from collections import defaultdict
from pathlib import Path
from typing import Any

from app.core.events import event_bus
from app.core.filesystem import resolve_within_root
from app.database.session import get_session_factory
from app.models import NodeExecution, PipelineEdge, PipelineNode, Project
from app.models.base import utc_now
from app.nodes.agent import AgentNodeRuntime
from app.nodes.approval import ApprovalNodeRuntime
from app.nodes.base import BaseNodeRuntime, NodeExecutionContext
from app.nodes.condition import ConditionNodeRuntime
from app.nodes.merge import MergeNodeRuntime
from app.nodes.prompt import PromptNodeRuntime
from app.nodes.script import ScriptNodeRuntime
from app.nodes.skill import SkillNodeRuntime
from app.orchestration.checkpoint import ExecutionCheckpoint, save_checkpoint
from app.orchestration.executor import streaming_executor
from app.orchestration.resolver import resolve_node_input
from app.orchestration.state import assert_pipeline_transition
from app.repositories.execution_repository import ExecutionRepository
from app.repositories.skill_repository import SkillRepository
from app.services.provider_service import ProviderService
from app.skills.parser import parse_skill_markdown

NODE_RUNTIMES: dict[str, BaseNodeRuntime] = {
    "prompt": PromptNodeRuntime(),
    "skill": SkillNodeRuntime(),
    "agent": AgentNodeRuntime(),
    "script": ScriptNodeRuntime(),
    "approval": ApprovalNodeRuntime(),
    "condition": ConditionNodeRuntime(),
    "merge": MergeNodeRuntime(),
}


class ExecutionScheduler:
    """Coordinates live async DAG runs, checkpoints, cancellations, and resumes."""

    def __init__(self) -> None:
        self._loop: asyncio.AbstractEventLoop | None = None
        self._tasks: dict[str, asyncio.Task[None]] = {}
        self._cancel_events: dict[str, asyncio.Event] = {}

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def is_running(self, execution_id: str) -> bool:
        task = self._tasks.get(execution_id)
        return task is not None and not task.done()

    def launch(self, execution_id: str, max_concurrency: int = 4) -> None:
        if self.is_running(execution_id):
            return

        def _spawn() -> None:
            if self.is_running(execution_id):
                return
            cancel_event = asyncio.Event()
            self._cancel_events[execution_id] = cancel_event
            task = asyncio.create_task(
                self._run_execution(
                    execution_id, max_concurrency=max_concurrency, cancel_event=cancel_event
                )
            )
            self._tasks[execution_id] = task

        loop = self._loop
        if loop is None or loop.is_closed():
            loop = asyncio.get_running_loop()
            self._loop = loop

        try:
            running = asyncio.get_running_loop()
            if running is loop:
                _spawn()
            else:
                loop.call_soon_threadsafe(_spawn)
        except RuntimeError:
            loop.call_soon_threadsafe(_spawn)

    async def shutdown_all(self) -> None:
        for execution_id in list(self._tasks.keys()):
            await self.cancel(execution_id)

    async def cancel(self, execution_id: str) -> None:
        cancel_event = self._cancel_events.get(execution_id)
        if cancel_event is not None:
            cancel_event.set()
        await streaming_executor.cancel_execution_processes(execution_id)

        task = self._tasks.get(execution_id)
        if task is not None and not task.done():
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await asyncio.wait_for(task, timeout=5.0)

    async def _run_execution(
        self,
        execution_id: str,
        *,
        max_concurrency: int,
        cancel_event: asyncio.Event,
    ) -> None:
        factory = get_session_factory()
        try:
            with factory() as db:
                repo = ExecutionRepository(db)
                execution = repo.get(execution_id)
                if not execution or not execution.pipeline:
                    return
                pipeline = execution.pipeline
                project = db.get(Project, pipeline.project_id)
                if not project:
                    return

                assert_pipeline_transition(execution.status, "running")
                execution.status = "running"
                if execution.started_at is None:
                    execution.started_at = utc_now()
                execution.error_message = None
                db.commit()

                project_id = project.id
                project_root = project.root_path
                pipeline_id = pipeline.id
                pipeline_input = dict(execution.input_data or {})

                exec_nodes = [n for n in pipeline.nodes if n.node_type != "group"]
                edges = list(pipeline.edges)

                # Ensure NodeExecution rows exist for every execution node
                existing_by_node = {ne.node_id: ne for ne in execution.node_executions}
                for node in exec_nodes:
                    if node.id not in existing_by_node:
                        ne = repo.create_node_execution(execution_id, node.id)
                        existing_by_node[node.id] = ne
                db.commit()

            await event_bus.publish(
                "execution.status",
                execution_id,
                {"status": "running", "pipeline_id": pipeline_id},
            )

            await self._drive_dag(
                execution_id=execution_id,
                pipeline_id=pipeline_id,
                project_id=project_id,
                project_root=project_root,
                pipeline_input=pipeline_input,
                exec_nodes=exec_nodes,
                edges=edges,
                max_concurrency=max_concurrency,
                cancel_event=cancel_event,
            )
        finally:
            self._tasks.pop(execution_id, None)
            self._cancel_events.pop(execution_id, None)

    async def _drive_dag(
        self,
        *,
        execution_id: str,
        pipeline_id: str,
        project_id: str,
        project_root: str,
        pipeline_input: dict[str, Any],
        exec_nodes: list[PipelineNode],
        edges: list[PipelineEdge],
        max_concurrency: int,
        cancel_event: asyncio.Event,
    ) -> None:
        factory = get_session_factory()
        node_map = {n.id: n for n in exec_nodes}
        incoming_map: dict[str, list[PipelineEdge]] = defaultdict(list)
        for edge in edges:
            if edge.source_node_id in node_map and edge.target_node_id in node_map:
                incoming_map[edge.target_node_id].append(edge)

        semaphore = asyncio.Semaphore(max(1, max_concurrency))
        in_flight: dict[str, asyncio.Task[tuple[str, str, dict[str, Any], str | None]]] = {}

        pause_reason: str | None = None
        pause_requested = False

        def _snapshot_states() -> tuple[dict[str, str], dict[str, dict[str, Any]], dict[str, str | None]]:
            with factory() as db:
                repo = ExecutionRepository(db)
                ex = repo.get(execution_id)
                statuses: dict[str, str] = {}
                outputs: dict[str, dict[str, Any]] = {}
                branches: dict[str, str | None] = {}
                if not ex:
                    return statuses, outputs, branches
                for ne in ex.node_executions:
                    statuses[ne.node_id] = ne.status
                    outputs[ne.node_id] = dict(ne.output_data or {})
                    branches[ne.node_id] = (
                        str(ne.output_data.get("branch"))
                        if isinstance(ne.output_data, dict) and ne.output_data.get("branch")
                        else None
                    )
                return statuses, outputs, branches

        def _write_checkpoint(pipeline_status: str, reason: str | None = None) -> None:
            statuses, outputs, _ = _snapshot_states()
            cp = ExecutionCheckpoint(
                execution_id=execution_id,
                pipeline_id=pipeline_id,
                status=pipeline_status,
                pause_reason=reason,
                node_states={
                    nid: {"status": statuses.get(nid, "pending"), "output_data": outputs.get(nid, {})}
                    for nid in node_map
                },
            )
            save_checkpoint(project_root, cp)

        async def _mark_node_status(
            node_id: str,
            new_status: str,
            *,
            output_data: dict[str, Any] | None = None,
        ) -> None:
            with factory() as db:
                repo = ExecutionRepository(db)
                ex = repo.get(execution_id)
                if not ex:
                    return
                for ne in ex.node_executions:
                    if ne.node_id == node_id:
                        ne.status = new_status
                        if new_status in {"running", "queued"} and ne.started_at is None:
                            ne.started_at = utc_now()
                        if new_status in {"succeeded", "failed", "skipped", "cancelled"}:
                            ne.finished_at = utc_now()
                        if output_data is not None:
                            ne.output_data = output_data
                        break
                db.commit()
            _write_checkpoint("running")
            await event_bus.publish(
                "node.status",
                execution_id,
                {"node_id": node_id, "status": new_status},
            )

        while True:
            if cancel_event.is_set():
                break

            statuses, outputs, branches = _snapshot_states()

            # Check whether all nodes have reached terminal or paused states
            if not pause_requested:
                # 1. Propagate skipped nodes & identify newly ready nodes
                for node in exec_nodes:
                    st = statuses.get(node.id, "pending")
                    if st != "pending":
                        continue

                    in_edges = incoming_map.get(node.id, [])
                    if not in_edges:
                        # Root node is ready immediately
                        await _mark_node_status(node.id, "queued")
                        statuses[node.id] = "queued"
                        continue

                    edge_states: list[str] = []
                    for edge in in_edges:
                        src_node = node_map[edge.source_node_id]
                        src_st = statuses.get(src_node.id, "pending")
                        if src_st == "skipped":
                            edge_states.append("skipped")
                        elif src_st == "succeeded":
                            if src_node.node_type == "condition":
                                selected = branches.get(src_node.id)
                                if selected and selected != edge.source_handle:
                                    edge_states.append("skipped")
                                else:
                                    edge_states.append("active")
                            else:
                                edge_states.append("active")
                        elif src_st == "failed":
                            if bool((src_node.config or {}).get("continue_on_error", False)):
                                edge_states.append("active")
                            else:
                                edge_states.append("blocked")
                        elif src_st == "cancelled":
                            edge_states.append("blocked")
                        else:
                            edge_states.append("waiting")

                    if "blocked" in edge_states:
                        await _mark_node_status(node.id, "skipped")
                        statuses[node.id] = "skipped"
                        continue

                    is_wait_any = (
                        node.node_type == "merge"
                        and str((node.config or {}).get("strategy") or "wait_all") == "wait_any"
                    )
                    if is_wait_any:
                        if "active" in edge_states:
                            await _mark_node_status(node.id, "queued")
                            statuses[node.id] = "queued"
                        elif all(es == "skipped" for es in edge_states):
                            await _mark_node_status(node.id, "skipped")
                            statuses[node.id] = "skipped"
                        continue

                    if "waiting" in edge_states:
                        continue

                    if all(es == "skipped" for es in edge_states):
                        await _mark_node_status(node.id, "skipped")
                        statuses[node.id] = "skipped"
                    else:
                        await _mark_node_status(node.id, "queued")
                        statuses[node.id] = "queued"

                # 2. Launch queued nodes up to max_concurrency
                for node in exec_nodes:
                    if statuses.get(node.id) == "queued" and node.id not in in_flight:
                        in_flight[node.id] = asyncio.create_task(
                            self._execute_single_node(
                                execution_id=execution_id,
                                project_id=project_id,
                                project_root=project_root,
                                node=node,
                                incoming_edges=incoming_map.get(node.id, []),
                                upstream_outputs=outputs,
                                pipeline_input=pipeline_input,
                                semaphore=semaphore,
                                cancel_event=cancel_event,
                            )
                        )

            if not in_flight:
                break

            done_tasks, _ = await asyncio.wait(
                in_flight.values(),
                return_when=asyncio.FIRST_COMPLETED,
            )
            for done_task in done_tasks:
                finished_nid = next(nid for nid, t in in_flight.items() if t is done_task)
                in_flight.pop(finished_nid)
                nid, outcome_status, _out, err_msg = done_task.result()

                if outcome_status == "waiting_approval":
                    pause_requested = True
                    pause_reason = err_msg or "Waiting for human approval."
                elif outcome_status == "failed":
                    node_obj = node_map[nid]
                    if not bool((node_obj.config or {}).get("continue_on_error", False)):
                        # SRS 15 #3: pause parallel execution on failure when continue_on_error=False
                        pause_requested = True
                        pause_reason = err_msg or f"Node '{node_obj.name}' failed."

            _write_checkpoint("paused" if pause_requested else "running", pause_reason)

        # Finalize execution status after loop exits
        with factory() as db:
            repo = ExecutionRepository(db)
            ex = repo.get(execution_id)
            if not ex:
                return

            if cancel_event.is_set() or ex.status == "cancelling":
                for ne in ex.node_executions:
                    if ne.status in {"pending", "queued", "running", "retrying", "waiting_approval"}:
                        ne.status = "cancelled"
                        ne.finished_at = utc_now()
                ex.status = "cancelled"
                ex.finished_at = utc_now()
                ex.error_message = "Execution cancelled by user."
                final_status = "cancelled"
            elif pause_requested:
                ex.status = "paused"
                ex.error_message = pause_reason
                final_status = "paused"
            else:
                failed_nodes = [ne for ne in ex.node_executions if ne.status == "failed"]
                # Check if any failure wasn't covered by continue_on_error
                blocking_fail = any(
                    not bool((node_map[ne.node_id].config or {}).get("continue_on_error", False))
                    for ne in failed_nodes
                    if ne.node_id in node_map
                )
                if blocking_fail:
                    ex.status = "failed"
                    ex.finished_at = utc_now()
                    final_status = "failed"
                else:
                    ex.status = "succeeded"
                    ex.finished_at = utc_now()
                    ex.error_message = None
                    final_status = "succeeded"

            db.commit()

        _write_checkpoint(final_status, pause_reason)
        await event_bus.publish(
            "execution.status",
            execution_id,
            {"status": final_status, "error_message": pause_reason},
        )

    async def _execute_single_node(
        self,
        *,
        execution_id: str,
        project_id: str,
        project_root: str,
        node: PipelineNode,
        incoming_edges: list[PipelineEdge],
        upstream_outputs: dict[str, dict[str, Any]],
        pipeline_input: dict[str, Any],
        semaphore: asyncio.Semaphore,
        cancel_event: asyncio.Event,
    ) -> tuple[str, str, dict[str, Any], str | None]:
        factory = get_session_factory()
        cfg = node.config or {}
        max_retries = max(0, int(cfg.get("retry_count") or 0))
        retry_delay = max(0.0, float(cfg.get("retry_delay_seconds") or 5.0))

        async with semaphore:
            if cancel_event.is_set():
                return node.id, "cancelled", {}, "Cancelled before start"

            node_input = resolve_node_input(
                node_config=cfg,
                incoming_edges=incoming_edges,
                upstream_outputs=upstream_outputs,
                pipeline_input=pipeline_input,
            )

            with factory() as db:
                repo = ExecutionRepository(db)
                ex = repo.get(execution_id)
                assert ex is not None
                ne = next(item for item in ex.node_executions if item.node_id == node.id)
                ne.status = "running"
                ne.input_data = node_input
                ne.started_at = ne.started_at or utc_now()
                node_exec_id = ne.id
                db.commit()

            await event_bus.publish(
                "node.status",
                execution_id,
                {"node_id": node.id, "node_execution_id": node_exec_id, "status": "running"},
            )

            runtime = NODE_RUNTIMES[node.node_type]
            base_dir = Path(project_root).resolve() / "workspace" / "executions" / execution_id / node.id
            log_dir = base_dir / "logs"
            artifact_dir = base_dir / "artifacts"

            def _resolve_provider(pid: str) -> dict[str, Any]:
                with factory() as db:
                    ps = ProviderService(db)
                    providers = {p.id: p for p in ps.list_providers(project_id)}
                    p = providers.get(pid)
                    if not p:
                        raise ValueError(f"Provider '{pid}' not found.")
                    return {
                        "id": p.id,
                        "name": p.name,
                        "adapter_type": p.adapter_type,
                        "executable": p.executable,
                        "permission_profile": p.permission_profile,
                        "timeout_seconds": p.timeout_seconds,
                        "default_args": p.default_args,
                        "model": p.model,
                        "effort": p.effort,
                        "config": {
                            "args_template": p.args_template,
                            "use_stdin": p.use_stdin,
                        },
                    }

            def _read_skill(sid: str) -> tuple[str, str, str]:
                with factory() as db:
                    sr = SkillRepository(db)
                    skill = sr.get(project_id, sid)
                    if not skill:
                        raise ValueError(f"Skill '{sid}' not found.")
                    path = resolve_within_root(project_root, skill.path)
                    parsed = parse_skill_markdown(path.read_text(encoding="utf-8"), skill.name)
                    return parsed.name, parsed.version, parsed.body

            async def _on_pid(pid: int) -> None:
                with factory() as db:
                    ne_row = db.get(NodeExecution, node_exec_id)
                    if ne_row:
                        ne_row.process_id = pid
                        db.commit()
                await event_bus.publish(
                    "node.pid",
                    execution_id,
                    {"node_id": node.id, "process_id": pid},
                )

            async def _on_log(stream_name: str, line: str) -> None:
                await event_bus.publish(
                    "node.log",
                    execution_id,
                    {
                        "node_id": node.id,
                        "node_execution_id": node_exec_id,
                        "stream": stream_name,
                        "line": line,
                    },
                )

            attempt = 0
            last_result = None
            while True:
                if cancel_event.is_set():
                    return node.id, "cancelled", {}, "Cancelled"

                with factory() as db:
                    proj = db.get(Project, project_id)
                    assert proj is not None

                ctx = NodeExecutionContext(
                    execution_id=execution_id,
                    project=proj,
                    node=node,
                    node_input=node_input,
                    upstream_outputs={
                        e.source_node_id: upstream_outputs[e.source_node_id]
                        for e in incoming_edges
                        if e.source_node_id in upstream_outputs
                    },
                    work_dir=Path(project_root).resolve(),
                    log_dir=log_dir,
                    artifact_dir=artifact_dir,
                    executor=streaming_executor,
                    cancel_event=cancel_event,
                    provider_resolver=_resolve_provider,
                    skill_reader=_read_skill,
                    on_pid=_on_pid,
                    on_log=_on_log,
                )

                try:
                    last_result = await runtime.execute(ctx)
                except Exception as exc:
                    from app.nodes.base import NodeRunResult

                    last_result = NodeRunResult(status="failed", error_message=str(exc))

                if last_result.status != "failed" or attempt >= max_retries or cancel_event.is_set():
                    break

                attempt += 1
                with factory() as db:
                    ne_row = db.get(NodeExecution, node_exec_id)
                    if ne_row:
                        ne_row.status = "retrying"
                        db.commit()
                await event_bus.publish(
                    "node.status",
                    execution_id,
                    {"node_id": node.id, "status": "retrying", "attempt": attempt},
                )
                try:
                    await asyncio.wait_for(cancel_event.wait(), timeout=retry_delay)
                    break
                except TimeoutError:
                    with factory() as db:
                        ne_row = db.get(NodeExecution, node_exec_id)
                        if ne_row:
                            ne_row.status = "running"
                            db.commit()
                    await event_bus.publish(
                        "node.status",
                        execution_id,
                        {"node_id": node.id, "status": "running", "attempt": attempt + 1},
                    )

            assert last_result is not None

            with factory() as db:
                repo = ExecutionRepository(db)
                ne_row = db.get(NodeExecution, node_exec_id)
                assert ne_row is not None
                ne_row.status = last_result.status
                ne_row.stdout_path = last_result.stdout_path
                ne_row.stderr_path = last_result.stderr_path
                ne_row.output_data = last_result.output_data
                if last_result.error_message:
                    ne_row.output_data = {**ne_row.output_data, "error": last_result.error_message}
                if last_result.status in {"succeeded", "failed", "cancelled"}:
                    ne_row.finished_at = utc_now()

                existing_art_paths = {a.file_path for a in ne_row.artifacts}
                for art_path, mime in last_result.artifacts:
                    if art_path not in existing_art_paths:
                        repo.add_artifact(ne_row.id, art_path, mime)

                if last_result.status == "waiting_approval":
                    pending_existing = [a for a in ne_row.approvals if a.status == "pending"]
                    approval = pending_existing[0] if pending_existing else repo.create_approval(ne_row.id)
                    approval_id = approval.id
                else:
                    approval_id = None
                db.commit()

            await event_bus.publish(
                "node.status",
                execution_id,
                {
                    "node_id": node.id,
                    "node_execution_id": node_exec_id,
                    "status": last_result.status,
                    "error": last_result.error_message,
                },
            )
            if approval_id is not None:
                await event_bus.publish(
                    "approval.requested",
                    execution_id,
                    {
                        "approval_id": approval_id,
                        "node_id": node.id,
                        "node_name": node.name,
                        "message": last_result.approval_message,
                    },
                )

            return node.id, last_result.status, last_result.output_data, last_result.error_message


execution_scheduler = ExecutionScheduler()
