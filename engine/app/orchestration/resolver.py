"""Dependency data resolver, safe condition evaluator, and merge aggregator (SRS 9.3)."""

from __future__ import annotations

import json
import re
from typing import Any

from app.models import PipelineEdge


def extract_field(data: Any, path: str) -> Any:
    """Safely extract a field or dotted path from node output."""
    if path == "*" or not path:
        return data
    current = data
    for part in path.split("."):
        if isinstance(current, dict) and part in current:
            current = current[part]
        else:
            return None
    return current


def resolve_node_input(
    *,
    node_config: dict[str, Any],
    incoming_edges: list[PipelineEdge],
    upstream_outputs: dict[str, dict[str, Any]],
    pipeline_input: dict[str, Any],
) -> dict[str, Any]:
    """Resolve effective node input from upstream outputs, edge mappings, and defaults."""
    resolved: dict[str, Any] = {
        "pipeline_input": pipeline_input,
        "upstream": {},
    }

    default_input = str(node_config.get("default_input") or "").strip()
    if default_input:
        resolved["default_input"] = default_input

    active_upstreams: dict[str, dict[str, Any]] = {}
    for edge in incoming_edges:
        out = upstream_outputs.get(edge.source_node_id)
        if out is None:
            continue
        active_upstreams[edge.source_node_id] = out
        if edge.mapping:
            for target_key, source_field in edge.mapping.items():
                resolved[str(target_key)] = extract_field(out, str(source_field))

    resolved["upstream"] = active_upstreams

    if len(active_upstreams) == 1:
        sole = next(iter(active_upstreams.values()))
        for key in ("text", "json", "exit_code", "artifacts", "stdout", "result", "approved"):
            if key not in resolved and key in sole:
                resolved[key] = sole[key]
    elif len(active_upstreams) > 1 and "text" not in resolved:
        texts = [str(v.get("text", "")).strip() for v in active_upstreams.values() if v.get("text")]
        if texts:
            resolved["text"] = "\n\n".join(texts)

    if "text" not in resolved and "input" not in resolved:
        if default_input:
            resolved["text"] = default_input
        elif isinstance(pipeline_input.get("prompt"), str):
            resolved["text"] = pipeline_input["prompt"]
        elif isinstance(pipeline_input.get("text"), str):
            resolved["text"] = pipeline_input["text"]
        elif pipeline_input:
            resolved["text"] = json.dumps(pipeline_input)

    return resolved


_COMPARE_RE = re.compile(
    r"^\s*(.+?)\s+(==|!=|>=|<=|>|<|contains|not\s+contains)\s+(.+?)\s*$",
    re.IGNORECASE,
)


def _lookup_operand(token: str, context: dict[str, Any]) -> Any:
    raw = token.strip()
    if (raw.startswith('"') and raw.endswith('"')) or (
        raw.startswith("'") and raw.endswith("'")
    ):
        return raw[1:-1]
    lower = raw.lower()
    if lower == "true":
        return True
    if lower == "false":
        return False
    if lower == "null" or lower == "none":
        return None
    try:
        if "." in raw:
            return float(raw)
        return int(raw)
    except ValueError:
        pass

    # Support `input.foo` as alias into resolved context
    cleaned = raw[6:] if raw.startswith("input.") else raw
    val = extract_field(context, cleaned)
    if val is not None:
        return val
    return extract_field(context, raw)


def evaluate_condition_expression(expression: str, context: dict[str, Any]) -> tuple[bool, str]:
    """Evaluate a safe boolean condition expression without Python eval()."""
    expr = expression.strip()
    if not expr:
        return False, "Empty expression evaluated to false."

    if expr.lower() == "true":
        return True, "Literal true"
    if expr.lower() == "false":
        return False, "Literal false"

    # Handle simple `and` / `or` combinators
    if " and " in expr.lower():
        parts = re.split(r"\s+and\s+", expr, flags=re.IGNORECASE)
        results = [evaluate_condition_expression(p, context) for p in parts]
        matched = all(r[0] for r in results)
        return matched, " AND ".join(r[1] for r in results)

    if " or " in expr.lower():
        parts = re.split(r"\s+or\s+", expr, flags=re.IGNORECASE)
        results = [evaluate_condition_expression(p, context) for p in parts]
        matched = any(r[0] for r in results)
        return matched, " OR ".join(r[1] for r in results)

    match = _COMPARE_RE.match(expr)
    if match:
        left_raw, op, right_raw = match.group(1), match.group(2).lower(), match.group(3)
        left = _lookup_operand(left_raw, context)
        right = _lookup_operand(right_raw, context)

        if op == "==":
            ok = left == right
        elif op == "!=":
            ok = left != right
        elif op == "contains":
            ok = str(right or "").lower() in str(left or "").lower()
        elif "not" in op and "contains" in op:
            ok = str(right or "").lower() not in str(left or "").lower()
        else:
            try:
                lf = float(left)  # type: ignore[arg-type]
                rf = float(right)  # type: ignore[arg-type]
                if op == ">":
                    ok = lf > rf
                elif op == "<":
                    ok = lf < rf
                elif op == ">=":
                    ok = lf >= rf
                else:
                    ok = lf <= rf
            except (TypeError, ValueError):
                ok = False
        return ok, f"{left!r} {op} {right!r} -> {ok}"

    val = _lookup_operand(expr, context)
    ok = bool(val)
    return ok, f"truthy({expr})={ok}"


def merge_upstream_outputs(
    strategy: str, upstream_outputs: dict[str, dict[str, Any]]
) -> dict[str, Any]:
    """Merge results from parallel branches into a unified output payload."""
    items = [
        {"node_id": nid, **payload}
        for nid, payload in upstream_outputs.items()
    ]
    texts = [str(payload.get("text", "")).strip() for payload in upstream_outputs.values() if payload.get("text")]
    combined_text = "\n\n---\n\n".join(texts)

    merged_json: dict[str, Any] = {}
    for nid, payload in upstream_outputs.items():
        if isinstance(payload.get("json"), dict):
            merged_json[nid] = payload["json"]
        else:
            merged_json[nid] = payload

    artifacts: list[str] = []
    for payload in upstream_outputs.values():
        arts = payload.get("artifacts")
        if isinstance(arts, list):
            artifacts.extend(str(a) for a in arts)

    return {
        "strategy": strategy,
        "branch_count": len(items),
        "items": items,
        "merged": combined_text,
        "text": combined_text,
        "json": merged_json,
        "artifacts": artifacts,
        "result": combined_text or merged_json,
    }
