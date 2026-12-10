"""Async DAG workflow scheduler supporting parallel, conditional, foreach, loop, cache, retry, approval, and cancel."""

from __future__ import annotations

import asyncio
import contextlib
import json
from collections import defaultdict, deque
from pathlib import Path
from typing import Any

from app.core.events import event_bus
from app.core.filesystem import atomic_write_text, resolve_within_root
from app.database.session import get_session_factory
from app.models import NodeExecution, PipelineEdge, PipelineNode, Project
from app.models.base import utc_now
from app.nodes.agent import AgentNodeRuntime
from app.nodes.approval import ApprovalNodeRuntime
from app.nodes.base import BaseNodeRuntime, NodeExecutionContext, NodeRunResult
from app.nodes.condition import ConditionNodeRuntime
from app.nodes.foreach import ForEachNodeRuntime
from app.nodes.loop import LoopNodeRuntime
from app.nodes.merge import MergeNodeRuntime
from app.nodes.prompt import PromptNodeRuntime
from app.nodes.script import ScriptNodeRuntime
from app.nodes.skill import SkillNodeRuntime
from app.orchestration.cache import (
    CACHEABLE_NODE_TYPES,
    compute_node_cache_key,
    load_cached_node_result,
    save_cached_node_result,
)
from app.orchestration.checkpoint import ExecutionCheckpoint, save_checkpoint
from app.orchestration.context import (
    load_execution_context,
    record_node_context,
    shared_media_dir_path,
)
from app.orchestration.executor import streaming_executor
from app.orchestration.resolver import (
    evaluate_condition_expression,
    merge_upstream_outputs,
    resolve_node_input,
)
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
    "foreach": ForEachNodeRuntime(),
    "loop": LoopNodeRuntime(),
}


def _compute_managed_scopes(
    exec_nodes: list[PipelineNode],
    edges: list[PipelineEdge],
) -> tuple[dict[str, set[str]], dict[str, set[str]], set[str]]:
    """Identify body subgraphs owned by foreach and loop controller nodes."""
    node_map = {n.id: n for n in exec_nodes}
    outgoing: dict[str, list[PipelineEdge]] = defaultdict(list)
    for edge in edges:
        if edge.source_node_id in node_map and edge.target_node_id in node_map:
            outgoing[edge.source_node_id].append(edge)

    foreach_scopes: dict[str, set[str]] = {}
    loop_scopes: dict[str, set[str]] = {}

    for node in exec_nodes:
        if node.node_type == "foreach":
            scope: set[str] = set()
            dq: deque[str] = deque(e.target_node_id for e in outgoing.get(node.id, []))
            while dq:
                nid = dq.popleft()
                if nid in scope or nid == node.id:
                    continue
                target = node_map.get(nid)
                if not target or target.node_type == "merge":
                    continue
                scope.add(nid)
                for oe in outgoing.get(nid, []):
                    dq.append(oe.target_node_id)
            foreach_scopes[node.id] = scope
        elif node.node_type == "loop":
            scope = set()
            dq = deque(
                e.target_node_id
                for e in outgoing.get(node.id, [])
                if e.source_handle == "body"
            )
            while dq:
                nid = dq.popleft()
                if nid in scope or nid == node.id:
                    continue
                target = node_map.get(nid)
                if not target:
                    continue
                scope.add(nid)
                for oe in outgoing.get(nid, []):
                    dq.append(oe.target_node_id)
            loop_scopes[node.id] = scope

    managed: set[str] = set()
    for s in foreach_scopes.values():
        managed.update(s)
    for s in loop_scopes.values():
        managed.update(s)
    return foreach_scopes, loop_scopes, managed


class ExecutionScheduler:
    """Coordinates live async DAG runs, checkpoints, blackboards, loops, caches, and cancels."""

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
        outgoing_map: dict[str, list[PipelineEdge]] = defaultdict(list)
        for edge in edges:
            if edge.source_node_id in node_map and edge.target_node_id in node_map:
                incoming_map[edge.target_node_id].append(edge)
                outgoing_map[edge.source_node_id].append(edge)

        foreach_scopes, loop_scopes, managed_scope_nodes = _compute_managed_scopes(
            exec_nodes, edges
        )

        ctx_store = load_execution_context(
            project_root,
            execution_id,
            pipeline_id=pipeline_id,
            pipeline_input=pipeline_input,
        )
        shared_state: dict[str, Any] = dict(ctx_store.shared)
        shared_lock = asyncio.Lock()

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

        async def _skip_node_and_owned_scope(node_id: str, statuses: dict[str, str]) -> None:
            await _mark_node_status(node_id, "skipped")
            statuses[node_id] = "skipped"
            owned = foreach_scopes.get(node_id) or loop_scopes.get(node_id)
            if owned:
                for sub_id in owned:
                    if statuses.get(sub_id, "pending") != "skipped":
                        await _mark_node_status(sub_id, "skipped")
                        statuses[sub_id] = "skipped"

        while True:
            if cancel_event.is_set():
                break

            statuses, outputs, branches = _snapshot_states()

            if not pause_requested:
                # 1. Propagate skipped nodes & identify newly ready nodes
                for node in exec_nodes:
                    if node.id in managed_scope_nodes:
                        continue
                    st = statuses.get(node.id, "pending")
                    if st != "pending":
                        continue

                    in_edges = incoming_map.get(node.id, [])
                    if not in_edges:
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
                            elif src_node.node_type == "loop":
                                if edge.source_handle == "done":
                                    edge_states.append("active")
                                else:
                                    edge_states.append("skipped")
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
                        await _skip_node_and_owned_scope(node.id, statuses)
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
                            await _skip_node_and_owned_scope(node.id, statuses)
                        continue

                    if "waiting" in edge_states:
                        continue

                    if all(es == "skipped" for es in edge_states):
                        await _skip_node_and_owned_scope(node.id, statuses)
                    else:
                        await _mark_node_status(node.id, "queued")
                        statuses[node.id] = "queued"

                # 2. Launch queued nodes up to max_concurrency
                for node in exec_nodes:
                    if node.id in managed_scope_nodes:
                        continue
                    if statuses.get(node.id) == "queued" and node.id not in in_flight:
                        in_flight[node.id] = asyncio.create_task(
                            self._execute_node_with_scope(
                                execution_id=execution_id,
                                pipeline_id=pipeline_id,
                                project_id=project_id,
                                project_root=project_root,
                                node=node,
                                node_map=node_map,
                                incoming_map=incoming_map,
                                outgoing_map=outgoing_map,
                                foreach_scope=foreach_scopes.get(node.id, set()),
                                loop_scope=loop_scopes.get(node.id, set()),
                                upstream_outputs=outputs,
                                pipeline_input=pipeline_input,
                                shared_state=shared_state,
                                shared_lock=shared_lock,
                                semaphore=semaphore,
                                max_concurrency=max_concurrency,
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

    async def _execute_node_with_scope(
        self,
        *,
        execution_id: str,
        pipeline_id: str,
        project_id: str,
        project_root: str,
        node: PipelineNode,
        node_map: dict[str, PipelineNode],
        incoming_map: dict[str, list[PipelineEdge]],
        outgoing_map: dict[str, list[PipelineEdge]],
        foreach_scope: set[str],
        loop_scope: set[str],
        upstream_outputs: dict[str, dict[str, Any]],
        pipeline_input: dict[str, Any],
        shared_state: dict[str, Any],
        shared_lock: asyncio.Lock,
        semaphore: asyncio.Semaphore,
        max_concurrency: int,
        cancel_event: asyncio.Event,
    ) -> tuple[str, str, dict[str, Any], str | None]:
        nid, status, out, err = await self._execute_single_node(
            execution_id=execution_id,
            pipeline_id=pipeline_id,
            project_id=project_id,
            project_root=project_root,
            node=node,
            incoming_edges=incoming_map.get(node.id, []),
            upstream_outputs=upstream_outputs,
            pipeline_input=pipeline_input,
            shared_state=shared_state,
            shared_lock=shared_lock,
            semaphore=semaphore,
            cancel_event=cancel_event,
        )
        if status != "succeeded":
            return nid, status, out, err

        if node.node_type == "foreach" and foreach_scope:
            return await self._drive_foreach_scope(
                execution_id=execution_id,
                pipeline_id=pipeline_id,
                project_id=project_id,
                project_root=project_root,
                controller_node=node,
                controller_output=out,
                scope_ids=foreach_scope,
                node_map=node_map,
                incoming_map=incoming_map,
                outgoing_map=outgoing_map,
                global_outputs={**upstream_outputs, node.id: out},
                pipeline_input=pipeline_input,
                shared_state=shared_state,
                shared_lock=shared_lock,
                semaphore=semaphore,
                max_concurrency=max_concurrency,
                cancel_event=cancel_event,
            )

        if node.node_type == "loop" and loop_scope:
            return await self._drive_loop_scope(
                execution_id=execution_id,
                pipeline_id=pipeline_id,
                project_id=project_id,
                project_root=project_root,
                controller_node=node,
                controller_output=out,
                scope_ids=loop_scope,
                node_map=node_map,
                incoming_map=incoming_map,
                outgoing_map=outgoing_map,
                global_outputs={**upstream_outputs, node.id: out},
                pipeline_input=pipeline_input,
                shared_state=shared_state,
                shared_lock=shared_lock,
                semaphore=semaphore,
                cancel_event=cancel_event,
            )

        return nid, status, out, err

    def _build_helpers(
        self,
        *,
        execution_id: str,
        project_id: str,
        project_root: str,
        node_id: str,
        node_exec_id: str | None,
    ):
        factory = get_session_factory()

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

        def _read_skill_meta(sid: str) -> dict[str, Any]:
            with factory() as db:
                sr = SkillRepository(db)
                skill = sr.get(project_id, sid)
                if not skill:
                    return {}
                return {
                    "id": skill.id,
                    "name": skill.name,
                    "version": skill.version,
                    "checksum": skill.checksum,
                }

        async def _on_pid(pid: int) -> None:
            if node_exec_id:
                with factory() as db:
                    ne_row = db.get(NodeExecution, node_exec_id)
                    if ne_row:
                        ne_row.process_id = pid
                        db.commit()
            await event_bus.publish(
                "node.pid",
                execution_id,
                {"node_id": node_id, "process_id": pid},
            )

        async def _on_log(stream_name: str, line: str) -> None:
            await event_bus.publish(
                "node.log",
                execution_id,
                {
                    "node_id": node_id,
                    "node_execution_id": node_exec_id,
                    "stream": stream_name,
                    "line": line,
                },
            )

        return _resolve_provider, _read_skill, _read_skill_meta, _on_pid, _on_log

    async def _run_node_runtime(
        self,
        *,
        execution_id: str,
        pipeline_id: str,
        project_id: str,
        project_root: str,
        node: PipelineNode,
        node_input: dict[str, Any],
        direct_upstreams: dict[str, dict[str, Any]],
        all_upstreams: dict[str, dict[str, Any]],
        shared_state: dict[str, Any],
        base_dir: Path,
        node_exec_id: str | None,
        cancel_event: asyncio.Event,
    ) -> NodeRunResult:
        factory = get_session_factory()
        cfg = node.config or {}
        max_retries = max(0, int(cfg.get("retry_count") or 0))
        retry_delay = max(0.0, float(cfg.get("retry_delay_seconds") or 5.0))

        log_dir = base_dir / "logs"
        artifact_dir = base_dir / "artifacts"
        input_file_path = base_dir / "input.json"
        base_dir.mkdir(parents=True, exist_ok=True)
        atomic_write_text(
            input_file_path,
            json.dumps(node_input, indent=2, ensure_ascii=False, default=str),
        )

        resolve_provider, read_skill, read_skill_meta, on_pid, on_log = self._build_helpers(
            execution_id=execution_id,
            project_id=project_id,
            project_root=project_root,
            node_id=node.id,
            node_exec_id=node_exec_id,
        )

        cache_enabled = bool(cfg.get("cache_enabled", False)) and node.node_type in CACHEABLE_NODE_TYPES
        cache_key: str | None = None
        if cache_enabled:
            skill_checksum = None
            if node.skill_id:
                skill_checksum = read_skill_meta(node.skill_id).get("checksum")
            cache_key = compute_node_cache_key(
                node_type=node.node_type,
                node_config=cfg,
                node_input=node_input,
                skill_id=node.skill_id,
                skill_checksum=skill_checksum,
                provider_id=node.provider_id,
            )
            cached = load_cached_node_result(project_root, pipeline_id, node.id, cache_key)
            if cached is not None:
                cached_output, cached_artifacts = cached
                await on_log("stdout", f"[VSP] Cache hit ({cache_key[:12]}) — skipping re-execution.\n")
                return NodeRunResult(
                    status="succeeded",
                    output_data=cached_output,
                    artifacts=cached_artifacts,
                )

        runtime = NODE_RUNTIMES[node.node_type]
        attempt = 0
        last_result: NodeRunResult | None = None
        media_dir = shared_media_dir_path(project_root)

        while True:
            if cancel_event.is_set():
                return NodeRunResult(status="cancelled", error_message="Cancelled")

            with factory() as db:
                proj = db.get(Project, project_id)
                assert proj is not None

            ctx = NodeExecutionContext(
                execution_id=execution_id,
                project=proj,
                node=node,
                node_input=node_input,
                upstream_outputs=direct_upstreams,
                all_upstream_outputs=all_upstreams,
                shared_state=dict(shared_state),
                input_file_path=input_file_path,
                shared_media_dir=media_dir,
                work_dir=Path(project_root).resolve(),
                log_dir=log_dir,
                artifact_dir=artifact_dir,
                executor=streaming_executor,
                cancel_event=cancel_event,
                provider_resolver=resolve_provider,
                skill_reader=read_skill,
                skill_meta_reader=read_skill_meta,
                on_pid=on_pid,
                on_log=on_log,
            )

            try:
                last_result = await runtime.execute(ctx)
            except Exception as exc:
                last_result = NodeRunResult(status="failed", error_message=str(exc))

            if last_result.status != "failed" or attempt >= max_retries or cancel_event.is_set():
                break

            attempt += 1
            if node_exec_id:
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
                if node_exec_id:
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
        if cache_enabled and cache_key and last_result.status == "succeeded":
            save_cached_node_result(
                project_root,
                pipeline_id,
                node.id,
                cache_key,
                last_result.output_data,
                last_result.artifacts,
            )
            last_result = NodeRunResult(
                status=last_result.status,
                output_data={**last_result.output_data, "cached": False, "cache_key": cache_key},
                stdout_path=last_result.stdout_path,
                stderr_path=last_result.stderr_path,
                artifacts=last_result.artifacts,
                selected_branch=last_result.selected_branch,
                approval_message=last_result.approval_message,
                error_message=last_result.error_message,
            )
        return last_result

    async def _execute_single_node(
        self,
        *,
        execution_id: str,
        pipeline_id: str,
        project_id: str,
        project_root: str,
        node: PipelineNode,
        incoming_edges: list[PipelineEdge],
        upstream_outputs: dict[str, dict[str, Any]],
        pipeline_input: dict[str, Any],
        shared_state: dict[str, Any],
        shared_lock: asyncio.Lock,
        semaphore: asyncio.Semaphore,
        cancel_event: asyncio.Event,
    ) -> tuple[str, str, dict[str, Any], str | None]:
        factory = get_session_factory()
        cfg = node.config or {}

        async with semaphore:
            if cancel_event.is_set():
                return node.id, "cancelled", {}, "Cancelled before start"

            async with shared_lock:
                current_shared = dict(shared_state)

            node_input = resolve_node_input(
                node_config=cfg,
                incoming_edges=incoming_edges,
                upstream_outputs=upstream_outputs,
                pipeline_input=pipeline_input,
                all_upstream_outputs=upstream_outputs,
                shared_state=current_shared,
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

            base_dir = Path(project_root).resolve() / "workspace" / "executions" / execution_id / node.id
            direct_upstreams = {
                e.source_node_id: upstream_outputs[e.source_node_id]
                for e in incoming_edges
                if e.source_node_id in upstream_outputs
            }
            last_result = await self._run_node_runtime(
                execution_id=execution_id,
                pipeline_id=pipeline_id,
                project_id=project_id,
                project_root=project_root,
                node=node,
                node_input=node_input,
                direct_upstreams=direct_upstreams,
                all_upstreams=upstream_outputs,
                shared_state=current_shared,
                base_dir=base_dir,
                node_exec_id=node_exec_id,
                cancel_event=cancel_event,
            )

            output_payload = dict(last_result.output_data)
            if last_result.error_message:
                output_payload["error"] = last_result.error_message

            with factory() as db:
                repo = ExecutionRepository(db)
                ne_row = db.get(NodeExecution, node_exec_id)
                assert ne_row is not None
                ne_row.status = last_result.status
                ne_row.stdout_path = last_result.stdout_path
                ne_row.stderr_path = last_result.stderr_path
                ne_row.output_data = output_payload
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

            async with shared_lock:
                ctx_store = record_node_context(
                    project_root,
                    execution_id=execution_id,
                    pipeline_id=pipeline_id,
                    pipeline_input=pipeline_input,
                    node_id=node.id,
                    node_name=node.name,
                    node_type=node.node_type,
                    status=last_result.status,
                    output_data=output_payload,
                    artifacts=last_result.artifacts,
                )
                shared_state.clear()
                shared_state.update(ctx_store.shared)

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

            return node.id, last_result.status, output_payload, last_result.error_message

    async def _execute_subdag_once(
        self,
        *,
        execution_id: str,
        pipeline_id: str,
        project_id: str,
        project_root: str,
        scope_ids: set[str],
        controller_id: str,
        seed_output: dict[str, Any],
        subdir_name: str,
        node_map: dict[str, PipelineNode],
        incoming_map: dict[str, list[PipelineEdge]],
        global_outputs: dict[str, dict[str, Any]],
        pipeline_input: dict[str, Any],
        shared_state: dict[str, Any],
        shared_lock: asyncio.Lock,
        cancel_event: asyncio.Event,
    ) -> tuple[bool, dict[str, dict[str, Any]], dict[str, list[tuple[str, str]]], str | None]:
        """Execute a scoped subgraph (used for one ForEach item or one Loop iteration)."""
        local_statuses: dict[str, str] = {nid: "pending" for nid in scope_ids}
        local_outputs: dict[str, dict[str, Any]] = {controller_id: seed_output}
        local_branches: dict[str, str | None] = {}
        local_artifacts: dict[str, list[tuple[str, str]]] = {nid: [] for nid in scope_ids}
        exec_base = Path(project_root).resolve() / "workspace" / "executions" / execution_id

        while True:
            if cancel_event.is_set():
                return False, local_outputs, local_artifacts, "Cancelled"

            progressed = False
            for nid in scope_ids:
                if local_statuses[nid] != "pending":
                    continue
                node = node_map[nid]
                in_edges = [
                    e
                    for e in incoming_map.get(nid, [])
                    if e.source_node_id in scope_ids or e.source_node_id == controller_id
                ]
                if not in_edges:
                    in_edges = incoming_map.get(nid, [])

                edge_states: list[str] = []
                for edge in in_edges:
                    src_id = edge.source_node_id
                    if src_id == controller_id or src_id not in scope_ids:
                        src_st = "succeeded"
                    else:
                        src_st = local_statuses.get(src_id, "pending")

                    if src_st == "skipped":
                        edge_states.append("skipped")
                    elif src_st == "succeeded":
                        src_node = node_map.get(src_id)
                        if src_node and src_node.node_type == "condition":
                            sel = local_branches.get(src_id)
                            edge_states.append("skipped" if sel and sel != edge.source_handle else "active")
                        else:
                            edge_states.append("active")
                    elif src_st == "failed":
                        if bool((node_map[src_id].config or {}).get("continue_on_error", False)):
                            edge_states.append("active")
                        else:
                            edge_states.append("blocked")
                    else:
                        edge_states.append("waiting")

                if "blocked" in edge_states or (edge_states and all(s == "skipped" for s in edge_states)):
                    local_statuses[nid] = "skipped"
                    progressed = True
                    continue
                if "waiting" in edge_states:
                    continue

                progressed = True
                combined_outputs = {**global_outputs, **local_outputs}
                async with shared_lock:
                    cur_shared = dict(shared_state)

                node_input = resolve_node_input(
                    node_config=node.config or {},
                    incoming_edges=incoming_map.get(nid, []),
                    upstream_outputs=combined_outputs,
                    pipeline_input=pipeline_input,
                    all_upstream_outputs=combined_outputs,
                    shared_state=cur_shared,
                )
                for k in ("item", "index", "total", "iteration", "max_iterations", "history", "last_output"):
                    if k in seed_output and k not in node_input:
                        node_input[k] = seed_output[k]

                direct_ups = {
                    e.source_node_id: combined_outputs[e.source_node_id]
                    for e in incoming_map.get(nid, [])
                    if e.source_node_id in combined_outputs
                }
                res = await self._run_node_runtime(
                    execution_id=execution_id,
                    pipeline_id=pipeline_id,
                    project_id=project_id,
                    project_root=project_root,
                    node=node,
                    node_input=node_input,
                    direct_upstreams=direct_ups,
                    all_upstreams=combined_outputs,
                    shared_state=cur_shared,
                    base_dir=exec_base / nid / subdir_name,
                    node_exec_id=None,
                    cancel_event=cancel_event,
                )
                local_statuses[nid] = res.status
                local_outputs[nid] = dict(res.output_data)
                local_artifacts[nid] = list(res.artifacts)
                if res.selected_branch:
                    local_branches[nid] = res.selected_branch
                if res.status == "failed" and not bool((node.config or {}).get("continue_on_error", False)):
                    return False, local_outputs, local_artifacts, res.error_message or f"Node '{node.name}' failed."
                if res.status == "cancelled":
                    return False, local_outputs, local_artifacts, "Cancelled"

            if not progressed:
                break

        return True, local_outputs, local_artifacts, None

    async def _finalize_scope_node_records(
        self,
        *,
        execution_id: str,
        pipeline_id: str,
        project_root: str,
        pipeline_input: dict[str, Any],
        node_map: dict[str, PipelineNode],
        scope_ids: set[str],
        per_node_outputs: dict[str, list[dict[str, Any]]],
        per_node_artifacts: dict[str, list[tuple[str, str]]],
        shared_state: dict[str, Any],
        shared_lock: asyncio.Lock,
        status: str,
    ) -> dict[str, dict[str, Any]]:
        """Persist aggregated outputs & artifacts for managed ForEach/Loop body nodes."""
        factory = get_session_factory()
        aggregated_by_node: dict[str, dict[str, Any]] = {}

        with factory() as db:
            repo = ExecutionRepository(db)
            ex = repo.get(execution_id)
            assert ex is not None
            for nid in scope_ids:
                items_out = per_node_outputs.get(nid, [])
                arts = per_node_artifacts.get(nid, [])
                texts = [str(o.get("text") or "").strip() for o in items_out if o.get("text")]
                agg = {
                    "items": items_out,
                    "count": len(items_out),
                    "text": "\n\n---\n\n".join(texts),
                    "json": [o.get("json") if o.get("json") is not None else o for o in items_out],
                    "artifacts": [a[0] for a in arts],
                    "result": items_out[-1] if len(items_out) == 1 else items_out,
                }
                aggregated_by_node[nid] = agg
                ne_row = next((ne for ne in ex.node_executions if ne.node_id == nid), None)
                if ne_row:
                    ne_row.status = status
                    ne_row.started_at = ne_row.started_at or utc_now()
                    ne_row.finished_at = utc_now()
                    ne_row.output_data = agg
                    existing_paths = {a.file_path for a in ne_row.artifacts}
                    for apath, mime in arts:
                        if apath not in existing_paths:
                            repo.add_artifact(ne_row.id, apath, mime)
                            existing_paths.add(apath)
            db.commit()

        for nid, agg in aggregated_by_node.items():
            node = node_map[nid]
            async with shared_lock:
                ctx_store = record_node_context(
                    project_root,
                    execution_id=execution_id,
                    pipeline_id=pipeline_id,
                    pipeline_input=pipeline_input,
                    node_id=nid,
                    node_name=node.name,
                    node_type=node.node_type,
                    status=status,
                    output_data=agg,
                    artifacts=per_node_artifacts.get(nid, []),
                )
                shared_state.clear()
                shared_state.update(ctx_store.shared)
            await event_bus.publish("node.status", execution_id, {"node_id": nid, "status": status})

        return aggregated_by_node

    async def _drive_foreach_scope(
        self,
        *,
        execution_id: str,
        pipeline_id: str,
        project_id: str,
        project_root: str,
        controller_node: PipelineNode,
        controller_output: dict[str, Any],
        scope_ids: set[str],
        node_map: dict[str, PipelineNode],
        incoming_map: dict[str, list[PipelineEdge]],
        outgoing_map: dict[str, list[PipelineEdge]],
        global_outputs: dict[str, dict[str, Any]],
        pipeline_input: dict[str, Any],
        shared_state: dict[str, Any],
        shared_lock: asyncio.Lock,
        semaphore: asyncio.Semaphore,
        max_concurrency: int,
        cancel_event: asyncio.Event,
    ) -> tuple[str, str, dict[str, Any], str | None]:
        items: list[Any] = list(controller_output.get("items") or [])
        factory = get_session_factory()

        if not items:
            with factory() as db:
                ex = ExecutionRepository(db).get(execution_id)
                if ex:
                    for nid in scope_ids:
                        ne = next((n for n in ex.node_executions if n.node_id == nid), None)
                        if ne:
                            ne.status = "skipped"
                            ne.finished_at = utc_now()
                    db.commit()
            for nid in scope_ids:
                await event_bus.publish("node.status", execution_id, {"node_id": nid, "status": "skipped"})
            return controller_node.id, "succeeded", controller_output, None

        for nid in scope_ids:
            await event_bus.publish("node.status", execution_id, {"node_id": nid, "status": "running"})

        cfg = controller_node.config or {}
        max_parallel = max(1, int(cfg.get("max_parallel") or max_concurrency))
        item_sem = asyncio.Semaphore(max_parallel)

        async def _run_item(idx: int, item: Any):
            async with item_sem:
                seed = {
                    **controller_output,
                    "item": item,
                    "index": idx,
                    "total": len(items),
                    "text": item if isinstance(item, str) else json.dumps(item, ensure_ascii=False, default=str),
                    "json": item if isinstance(item, (dict, list)) else {"value": item},
                }
                return idx, await self._execute_subdag_once(
                    execution_id=execution_id,
                    pipeline_id=pipeline_id,
                    project_id=project_id,
                    project_root=project_root,
                    scope_ids=scope_ids,
                    controller_id=controller_node.id,
                    seed_output=seed,
                    subdir_name=f"item_{idx}",
                    node_map=node_map,
                    incoming_map=incoming_map,
                    global_outputs=global_outputs,
                    pipeline_input=pipeline_input,
                    shared_state=shared_state,
                    shared_lock=shared_lock,
                    cancel_event=cancel_event,
                )

        results = await asyncio.gather(*[_run_item(i, it) for i, it in enumerate(items)])
        results.sort(key=lambda pair: pair[0])

        per_node_outputs: dict[str, list[dict[str, Any]]] = {nid: [] for nid in scope_ids}
        per_node_artifacts: dict[str, list[tuple[str, str]]] = {nid: [] for nid in scope_ids}
        first_err: str | None = None
        all_ok = True

        for _idx, (ok, local_out, local_arts, err) in results:
            if not ok and first_err is None:
                all_ok = False
                first_err = err
            for nid in scope_ids:
                if nid in local_out:
                    per_node_outputs[nid].append(local_out[nid])
                if nid in local_arts:
                    per_node_artifacts[nid].extend(local_arts[nid])

        final_node_status = "succeeded" if all_ok else "failed"
        agg_by_node = await self._finalize_scope_node_records(
            execution_id=execution_id,
            pipeline_id=pipeline_id,
            project_root=project_root,
            pipeline_input=pipeline_input,
            node_map=node_map,
            scope_ids=scope_ids,
            per_node_outputs=per_node_outputs,
            per_node_artifacts=per_node_artifacts,
            shared_state=shared_state,
            shared_lock=shared_lock,
            status=final_node_status,
        )

        leaf_ids = [
            nid
            for nid in scope_ids
            if not any(e.target_node_id in scope_ids for e in outgoing_map.get(nid, []))
        ]
        all_arts: list[str] = []
        leaf_results: list[Any] = []
        for lid in leaf_ids:
            if lid in agg_by_node:
                all_arts.extend(agg_by_node[lid].get("artifacts") or [])
                leaf_results.extend(agg_by_node[lid].get("items") or [])

        updated_ctrl = {
            **controller_output,
            "results": leaf_results,
            "artifacts": all_arts,
            "result": leaf_results,
        }
        with factory() as db:
            ex = ExecutionRepository(db).get(execution_id)
            if ex:
                ctrl_ne = next((n for n in ex.node_executions if n.node_id == controller_node.id), None)
                if ctrl_ne:
                    ctrl_ne.output_data = updated_ctrl
                    if not all_ok:
                        ctrl_ne.status = "failed"
                db.commit()

        async with shared_lock:
            record_node_context(
                project_root,
                execution_id=execution_id,
                pipeline_id=pipeline_id,
                pipeline_input=pipeline_input,
                node_id=controller_node.id,
                node_name=controller_node.name,
                node_type=controller_node.node_type,
                status=final_node_status,
                output_data=updated_ctrl,
            )

        return controller_node.id, final_node_status, updated_ctrl, first_err

    async def _drive_loop_scope(
        self,
        *,
        execution_id: str,
        pipeline_id: str,
        project_id: str,
        project_root: str,
        controller_node: PipelineNode,
        controller_output: dict[str, Any],
        scope_ids: set[str],
        node_map: dict[str, PipelineNode],
        incoming_map: dict[str, list[PipelineEdge]],
        outgoing_map: dict[str, list[PipelineEdge]],
        global_outputs: dict[str, dict[str, Any]],
        pipeline_input: dict[str, Any],
        shared_state: dict[str, Any],
        shared_lock: asyncio.Lock,
        semaphore: asyncio.Semaphore,
        cancel_event: asyncio.Event,
    ) -> tuple[str, str, dict[str, Any], str | None]:
        cfg = controller_node.config or {}
        max_iterations = max(1, min(50, int(cfg.get("max_iterations") or 3)))
        until_expr = str(cfg.get("until_expression") or "").strip()
        factory = get_session_factory()

        for nid in scope_ids:
            await event_bus.publish("node.status", execution_id, {"node_id": nid, "status": "running"})

        leaf_ids = [
            nid
            for nid in scope_ids
            if not any(e.target_node_id in scope_ids for e in outgoing_map.get(nid, []))
        ]

        history: list[dict[str, Any]] = []
        last_body_output: dict[str, Any] = dict(controller_output)
        per_node_outputs: dict[str, list[dict[str, Any]]] = {nid: [] for nid in scope_ids}
        per_node_artifacts: dict[str, list[tuple[str, str]]] = {nid: [] for nid in scope_ids}
        converged = False
        first_err: str | None = None
        all_ok = True

        for iteration in range(1, max_iterations + 1):
            seed = {
                **last_body_output,
                "iteration": iteration,
                "max_iterations": max_iterations,
                "history": list(history),
                "last_output": last_body_output,
            }
            ok, local_out, local_arts, err = await self._execute_subdag_once(
                execution_id=execution_id,
                pipeline_id=pipeline_id,
                project_id=project_id,
                project_root=project_root,
                scope_ids=scope_ids,
                controller_id=controller_node.id,
                seed_output=seed,
                subdir_name=f"iter_{iteration}",
                node_map=node_map,
                incoming_map=incoming_map,
                global_outputs=global_outputs,
                pipeline_input=pipeline_input,
                shared_state=shared_state,
                shared_lock=shared_lock,
                cancel_event=cancel_event,
            )
            for nid in scope_ids:
                if nid in local_out:
                    per_node_outputs[nid].append(local_out[nid])
                if nid in local_arts:
                    per_node_artifacts[nid].extend(local_arts[nid])

            if not ok:
                all_ok = False
                first_err = err
                break

            leaf_map = {lid: local_out[lid] for lid in leaf_ids if lid in local_out}
            if len(leaf_map) == 1:
                last_body_output = dict(next(iter(leaf_map.values())))
            elif leaf_map:
                last_body_output = merge_upstream_outputs("wait_all", leaf_map)

            history.append({"iteration": iteration, "output": last_body_output})

            if until_expr:
                matched, _ = evaluate_condition_expression(until_expr, last_body_output)
                if matched:
                    converged = True
                    break

        final_node_status = "succeeded" if all_ok else "failed"
        await self._finalize_scope_node_records(
            execution_id=execution_id,
            pipeline_id=pipeline_id,
            project_root=project_root,
            pipeline_input=pipeline_input,
            node_map=node_map,
            scope_ids=scope_ids,
            per_node_outputs=per_node_outputs,
            per_node_artifacts=per_node_artifacts,
            shared_state=shared_state,
            shared_lock=shared_lock,
            status=final_node_status,
        )

        all_arts: list[str] = []
        for nid in scope_ids:
            all_arts.extend(a[0] for a in per_node_artifacts.get(nid, []))

        updated_ctrl = {
            **last_body_output,
            "iteration": len(history),
            "iterations_run": len(history),
            "converged": converged or (not until_expr and all_ok),
            "history": history,
            "artifacts": all_arts or list(last_body_output.get("artifacts") or []),
            "result": last_body_output.get("result") or last_body_output.get("text"),
        }
        with factory() as db:
            ex = ExecutionRepository(db).get(execution_id)
            if ex:
                ctrl_ne = next((n for n in ex.node_executions if n.node_id == controller_node.id), None)
                if ctrl_ne:
                    ctrl_ne.output_data = updated_ctrl
                    if not all_ok:
                        ctrl_ne.status = "failed"
                db.commit()

        async with shared_lock:
            record_node_context(
                project_root,
                execution_id=execution_id,
                pipeline_id=pipeline_id,
                pipeline_input=pipeline_input,
                node_id=controller_node.id,
                node_name=controller_node.name,
                node_type=controller_node.node_type,
                status=final_node_status,
                output_data=updated_ctrl,
            )

        return controller_node.id, final_node_status, updated_ctrl, first_err


execution_scheduler = ExecutionScheduler()
