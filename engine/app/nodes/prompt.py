"""Prompt node runtime: emits static or template-interpolated prompt text downstream."""

from __future__ import annotations

import re
from typing import Any

from app.nodes.base import (
    BaseNodeRuntime,
    NodeExecutionContext,
    NodeRunResult,
    write_text_artifact,
)

_PLACEHOLDER_RE = re.compile(r"\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}")


def _lookup_path(data: dict[str, Any], path: str) -> Any:
    cur: Any = data
    for part in path.split("."):
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            return None
    return cur


def _render_prompt(template: str, node_input: dict[str, Any]) -> str:
    if not node_input:
        return template

    def _replace(match: re.Match[str]) -> str:
        key = match.group(1)
        if key == "input" and "text" in node_input and isinstance(node_input["text"], str):
            return node_input["text"]
        val = _lookup_path(node_input, key)
        if val is None:
            return match.group(0)
        return str(val)

    return _PLACEHOLDER_RE.sub(_replace, template)


class PromptNodeRuntime(BaseNodeRuntime):
    node_type = "prompt"

    async def execute(self, ctx: NodeExecutionContext) -> NodeRunResult:
        cfg = ctx.node.config or {}
        raw_template = str(cfg.get("prompt") or cfg.get("template") or "")
        rendered = _render_prompt(raw_template, ctx.node_input).strip()
        if not rendered:
            return NodeRunResult(
                status="failed",
                error_message="Prompt node requires non-empty prompt text.",
            )

        art_path, art_mime = write_text_artifact(ctx.artifact_dir, "prompt.md", rendered)
        return NodeRunResult(
            status="succeeded",
            output_data={
                "text": rendered,
                "prompt": rendered,
                "result": rendered,
                "artifacts": [art_path],
            },
            artifacts=[(art_path, art_mime)],
        )
