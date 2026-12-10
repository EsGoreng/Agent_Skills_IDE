"""DAG construction and validation for Visual Skill Pipelines (SRS 3.3 & 9.3)."""

from __future__ import annotations

from collections import defaultdict, deque
from dataclasses import dataclass, field
from typing import Any, Literal

NodeType = Literal[
    "prompt",
    "skill",
    "agent",
    "script",
    "approval",
    "condition",
    "merge",
    "foreach",
    "loop",
    "group",
]

VALID_NODE_TYPES: set[str] = {
    "prompt",
    "skill",
    "agent",
    "script",
    "approval",
    "condition",
    "merge",
    "foreach",
    "loop",
    "group",
}

EXECUTION_NODE_TYPES: set[str] = {
    "prompt",
    "skill",
    "agent",
    "script",
    "approval",
    "condition",
    "merge",
    "foreach",
    "loop",
}

VALID_OUTPUT_PORTS: dict[str, set[str]] = {
    "prompt": {"output"},
    "skill": {"output"},
    "agent": {"output"},
    "script": {"output"},
    "approval": {"output"},
    "condition": {"true", "false"},
    "merge": {"output"},
    "foreach": {"output"},
    "loop": {"body", "done"},
}

VALID_OUTPUT_FIELDS: dict[str, set[str]] = {
    "prompt": {"text", "prompt", "result", "artifacts", "*"},
    "skill": {"text", "json", "exit_code", "artifacts", "stdout", "result", "summary", "session_id", "shared", "*"},
    "agent": {"text", "json", "exit_code", "artifacts", "stdout", "result", "summary", "session_id", "shared", "*"},
    "script": {"text", "json", "exit_code", "artifacts", "stdout", "stderr", "result", "shared", "*"},
    "approval": {"approved", "decision", "comment", "text", "result", "*"},
    "condition": {"matched", "branch", "result", "text", "json", "*"},
    "merge": {"merged", "items", "text", "json", "artifacts", "result", "*"},
    "foreach": {"items", "count", "results", "text", "json", "artifacts", "result", "item", "index", "total", "*"},
    "loop": {"iteration", "iterations_run", "converged", "history", "text", "json", "artifacts", "result", "*"},
}

BLACKBOARD_MAPPING_ROOTS: set[str] = {"nodes", "shared", "pipeline_input"}


@dataclass(frozen=True)
class GraphNodeInput:
    id: str
    node_type: str
    name: str
    skill_id: str | None = None
    provider_id: str | None = None
    config: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class GraphEdgeInput:
    id: str
    source_node_id: str
    target_node_id: str
    source_handle: str = "output"
    target_handle: str = "input"
    mapping: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class GraphIssue:
    severity: Literal["error", "warning"]
    code: str
    message: str
    node_id: str | None = None
    edge_id: str | None = None


@dataclass(frozen=True)
class GraphValidationResult:
    valid: bool
    errors: list[GraphIssue] = field(default_factory=list)
    warnings: list[GraphIssue] = field(default_factory=list)
    topological_order: list[str] = field(default_factory=list)


def validate_pipeline_graph(
    nodes: list[GraphNodeInput],
    edges: list[GraphEdgeInput],
    *,
    known_skill_ids: set[str],
    active_provider_ids: set[str],
    all_provider_ids: set[str] | None = None,
) -> GraphValidationResult:
    """Validate DAG acyclicity, required inputs, skill/provider refs, and edge port mappings."""
    errors: list[GraphIssue] = []
    warnings: list[GraphIssue] = []
    known_providers = all_provider_ids if all_provider_ids is not None else active_provider_ids

    node_map: dict[str, GraphNodeInput] = {}
    for node in nodes:
        if node.node_type not in VALID_NODE_TYPES:
            errors.append(
                GraphIssue(
                    severity="error",
                    code="invalid_node_type",
                    message=f"Node '{node.name}' has unsupported type '{node.node_type}'.",
                    node_id=node.id,
                )
            )
        if node.id in node_map:
            errors.append(
                GraphIssue(
                    severity="error",
                    code="duplicate_node_id",
                    message=f"Duplicate node ID '{node.id}'.",
                    node_id=node.id,
                )
            )
        node_map[node.id] = node

    exec_nodes = [n for n in nodes if n.node_type in EXECUTION_NODE_TYPES]
    if not exec_nodes:
        errors.append(
            GraphIssue(
                severity="error",
                code="empty_pipeline",
                message="Pipeline must contain at least one execution node.",
            )
        )

    incoming: dict[str, list[GraphEdgeInput]] = defaultdict(list)
    outgoing: dict[str, list[GraphEdgeInput]] = defaultdict(list)
    adjacency: dict[str, list[str]] = defaultdict(list)
    in_degree: dict[str, int] = {n.id: 0 for n in exec_nodes}

    seen_edges: set[tuple[str, str, str, str]] = set()
    for edge in edges:
        src = node_map.get(edge.source_node_id)
        tgt = node_map.get(edge.target_node_id)

        if src is None or src.node_type == "group":
            errors.append(
                GraphIssue(
                    severity="error",
                    code="invalid_edge_source",
                    message="Edge source must reference an execution node.",
                    edge_id=edge.id,
                )
            )
            continue
        if tgt is None or tgt.node_type == "group":
            errors.append(
                GraphIssue(
                    severity="error",
                    code="invalid_edge_target",
                    message="Edge target must reference an execution node.",
                    edge_id=edge.id,
                )
            )
            continue
        if src.id == tgt.id:
            errors.append(
                GraphIssue(
                    severity="error",
                    code="self_loop",
                    message=f"Node '{src.name}' cannot connect to itself.",
                    node_id=src.id,
                    edge_id=edge.id,
                )
            )
            continue

        sig = (src.id, tgt.id, edge.source_handle, edge.target_handle)
        if sig in seen_edges:
            warnings.append(
                GraphIssue(
                    severity="warning",
                    code="duplicate_edge",
                    message=f"Duplicate edge between '{src.name}' and '{tgt.name}'.",
                    edge_id=edge.id,
                )
            )
            continue
        seen_edges.add(sig)

        allowed_ports = VALID_OUTPUT_PORTS.get(src.node_type, {"output"})
        if edge.source_handle not in allowed_ports:
            errors.append(
                GraphIssue(
                    severity="error",
                    code="invalid_source_handle",
                    message=(
                        f"Handle '{edge.source_handle}' is invalid for '{src.node_type}' node "
                        f"'{src.name}' (allowed: {', '.join(sorted(allowed_ports))})."
                    ),
                    node_id=src.id,
                    edge_id=edge.id,
                )
            )

        if edge.target_handle != "input":
            errors.append(
                GraphIssue(
                    severity="error",
                    code="invalid_target_handle",
                    message=f"Target handle '{edge.target_handle}' is invalid; expected 'input'.",
                    node_id=tgt.id,
                    edge_id=edge.id,
                )
            )

        if edge.mapping:
            valid_fields = VALID_OUTPUT_FIELDS.get(src.node_type, {"*"})
            for target_key, source_field in edge.mapping.items():
                field_name = str(source_field).split(".", 1)[0].strip()
                if (
                    field_name
                    and field_name not in valid_fields
                    and field_name not in BLACKBOARD_MAPPING_ROOTS
                ):
                    errors.append(
                        GraphIssue(
                            severity="error",
                            code="invalid_edge_mapping",
                            message=(
                                f"Edge mapping '{target_key} <- {source_field}' references unknown "
                                f"output field '{field_name}' on '{src.node_type}' node '{src.name}'."
                            ),
                            edge_id=edge.id,
                        )
                    )

        incoming[tgt.id].append(edge)
        outgoing[src.id].append(edge)
        adjacency[src.id].append(tgt.id)
        in_degree[tgt.id] += 1

    # Kahn topological sort & cycle detection
    queue: deque[str] = deque(nid for nid, deg in in_degree.items() if deg == 0)
    topo: list[str] = []
    while queue:
        current = queue.popleft()
        topo.append(current)
        for nxt in adjacency.get(current, []):
            in_degree[nxt] -= 1
            if in_degree[nxt] == 0:
                queue.append(nxt)

    if len(topo) != len(exec_nodes):
        cyclic_names = [
            node_map[nid].name for nid, deg in in_degree.items() if deg > 0 and nid in node_map
        ]
        errors.append(
            GraphIssue(
                severity="error",
                code="cycle_detected",
                message=(
                    "Pipeline graph contains a cycle involving: "
                    + (", ".join(cyclic_names) if cyclic_names else "connected nodes")
                ),
            )
        )

    # Node-specific configuration & required input validation
    for node in exec_nodes:
        cfg = node.config or {}
        in_edges = incoming.get(node.id, [])
        has_default_input = bool(str(cfg.get("default_input", "")).strip())

        if node.node_type == "skill":
            if not node.skill_id or node.skill_id not in known_skill_ids:
                errors.append(
                    GraphIssue(
                        severity="error",
                        code="missing_skill",
                        message=f"Skill node '{node.name}' must reference an existing project skill.",
                        node_id=node.id,
                    )
                )
            _validate_provider_ref(node, active_provider_ids, known_providers, errors)
            if not in_edges and not has_default_input:
                warnings.append(
                    GraphIssue(
                        severity="warning",
                        code="no_default_input",
                        message=f"Root Skill node '{node.name}' has no incoming edge or default input; it will rely on pipeline run input.",
                        node_id=node.id,
                    )
                )

        elif node.node_type == "agent":
            if not str(cfg.get("prompt", "")).strip():
                errors.append(
                    GraphIssue(
                        severity="error",
                        code="missing_prompt",
                        message=f"Agent node '{node.name}' requires a non-empty prompt.",
                        node_id=node.id,
                    )
                )
            _validate_provider_ref(node, active_provider_ids, known_providers, errors)

        elif node.node_type == "script":
            has_script = bool(str(cfg.get("script_path", "")).strip()) or bool(
                str(cfg.get("inline_command", "")).strip()
            )
            if not has_script:
                errors.append(
                    GraphIssue(
                        severity="error",
                        code="missing_script",
                        message=f"Script node '{node.name}' requires a script path inside scripts/.",
                        node_id=node.id,
                    )
                )

        elif node.node_type == "condition":
            if not str(cfg.get("expression", "")).strip():
                errors.append(
                    GraphIssue(
                        severity="error",
                        code="missing_condition_expression",
                        message=f"Condition node '{node.name}' requires a branching expression.",
                        node_id=node.id,
                    )
                )
            if not in_edges and not has_default_input:
                errors.append(
                    GraphIssue(
                        severity="error",
                        code="missing_required_input",
                        message=f"Condition node '{node.name}' requires an incoming connection or default input.",
                        node_id=node.id,
                    )
                )

        elif node.node_type == "merge":
            if len(in_edges) < 2:
                warnings.append(
                    GraphIssue(
                        severity="warning",
                        code="merge_single_branch",
                        message=f"Merge node '{node.name}' typically combines 2 or more incoming branches.",
                        node_id=node.id,
                    )
                )

        elif node.node_type == "prompt":
            if not str(cfg.get("prompt") or cfg.get("template") or "").strip():
                errors.append(
                    GraphIssue(
                        severity="error",
                        code="missing_prompt_text",
                        message=f"Prompt node '{node.name}' requires non-empty prompt text.",
                        node_id=node.id,
                    )
                )

        elif node.node_type == "approval":
            if not str(cfg.get("message", "")).strip():
                warnings.append(
                    GraphIssue(
                        severity="warning",
                        code="missing_approval_message",
                        message=f"Approval node '{node.name}' has an empty prompt message.",
                        node_id=node.id,
                    )
                )

        elif node.node_type == "foreach":
            if (
                not in_edges
                and not has_default_input
                and not isinstance(cfg.get("items"), list)
            ):
                warnings.append(
                    GraphIssue(
                        severity="warning",
                        code="foreach_missing_source",
                        message=f"ForEach node '{node.name}' has no incoming edge, default input, or static items list.",
                        node_id=node.id,
                    )
                )

        elif node.node_type == "loop":
            max_iter = cfg.get("max_iterations", 3)
            try:
                max_iter_int = int(max_iter)
            except (TypeError, ValueError):
                max_iter_int = 0
            if max_iter_int < 1 or max_iter_int > 50:
                errors.append(
                    GraphIssue(
                        severity="error",
                        code="invalid_loop_max_iterations",
                        message=f"Loop node '{node.name}' max_iterations must be between 1 and 50.",
                        node_id=node.id,
                    )
                )
            body_starts = [e.target_node_id for e in outgoing.get(node.id, []) if e.source_handle == "body"]
            done_starts = [e.target_node_id for e in outgoing.get(node.id, []) if e.source_handle == "done"]
            if body_starts and done_starts:
                def _reachable(starts: list[str]) -> set[str]:
                    seen: set[str] = set()
                    dq = deque(starts)
                    while dq:
                        cur = dq.popleft()
                        if cur in seen:
                            continue
                        seen.add(cur)
                        for oe in outgoing.get(cur, []):
                            dq.append(oe.target_node_id)
                    return seen

                overlap = _reachable(body_starts) & _reachable(done_starts)
                if overlap:
                    errors.append(
                        GraphIssue(
                            severity="error",
                            code="loop_body_done_overlap",
                            message=f"Loop node '{node.name}' body branch cannot connect into its done branch.",
                            node_id=node.id,
                        )
                    )

    return GraphValidationResult(
        valid=len(errors) == 0,
        errors=errors,
        warnings=warnings,
        topological_order=topo if len(topo) == len(exec_nodes) else [],
    )


def _validate_provider_ref(
    node: GraphNodeInput,
    active_provider_ids: set[str],
    known_providers: set[str],
    errors: list[GraphIssue],
) -> None:
    if not node.provider_id:
        errors.append(
            GraphIssue(
                severity="error",
                code="missing_provider",
                message=f"{node.node_type.title()} node '{node.name}' requires an active CLI provider.",
                node_id=node.id,
            )
        )
    elif node.provider_id not in known_providers:
        errors.append(
            GraphIssue(
                severity="error",
                code="unknown_provider",
                message=f"Node '{node.name}' references missing provider '{node.provider_id}'.",
                node_id=node.id,
            )
        )
    elif node.provider_id not in active_provider_ids:
        errors.append(
            GraphIssue(
                severity="error",
                code="disabled_provider",
                message=f"Node '{node.name}' references disabled provider '{node.provider_id}'.",
                node_id=node.id,
            )
        )
