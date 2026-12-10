"""ForEach node runtime: extracts an iterable list for batch fan-out execution."""

from __future__ import annotations

import json
from typing import Any

from app.nodes.base import BaseNodeRuntime, NodeExecutionContext, NodeRunResult
from app.orchestration.resolver import extract_field


def resolve_foreach_items(node_input: dict[str, Any], cfg: dict[str, Any]) -> list[Any]:
    """Extract a list of items from node config, items_path, or upstream output."""
    explicit_items = cfg.get("items")
    if isinstance(explicit_items, list):
        return list(explicit_items)

    items_path = str(cfg.get("items_path") or "").strip()
    if items_path:
        cleaned = items_path[6:] if items_path.startswith("input.") else items_path
        found = extract_field(node_input, cleaned)
        if found is None:
            found = extract_field(node_input, items_path)
        if isinstance(found, list):
            return list(found)
        if isinstance(found, str) and found.strip():
            return _parse_text_items(found)

    # Automatic fallback order: json.items -> json (if list) -> items -> artifacts -> text lines/JSON array
    json_val = node_input.get("json")
    if isinstance(json_val, list):
        return list(json_val)
    if isinstance(json_val, dict):
        for candidate in ("items", "clips", "segments", "slides", "tasks", "results"):
            if isinstance(json_val.get(candidate), list):
                return list(json_val[candidate])

    if isinstance(node_input.get("items"), list):
        return list(node_input["items"])
    if isinstance(node_input.get("artifacts"), list) and node_input["artifacts"]:
        return list(node_input["artifacts"])

    text_val = str(node_input.get("text") or "").strip()
    if text_val:
        return _parse_text_items(text_val)
    return []


def _parse_text_items(text_val: str) -> list[Any]:
    stripped = text_val.strip()
    if stripped.startswith("["):
        try:
            parsed = json.loads(stripped)
            if isinstance(parsed, list):
                return list(parsed)
        except json.JSONDecodeError:
            pass
    return [line.strip() for line in stripped.splitlines() if line.strip()]


class ForEachNodeRuntime(BaseNodeRuntime):
    node_type = "foreach"

    async def execute(self, ctx: NodeExecutionContext) -> NodeRunResult:
        cfg = ctx.node.config or {}
        items = resolve_foreach_items(ctx.node_input, cfg)
        return NodeRunResult(
            status="succeeded",
            output_data={
                "items": items,
                "count": len(items),
                "results": [],
                "artifacts": [],
                "text": json.dumps(items, ensure_ascii=False, default=str),
                "json": items,
                "result": items,
            },
        )
