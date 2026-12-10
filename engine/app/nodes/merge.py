"""Merge node runtime: aggregates parallel upstream branches."""

from __future__ import annotations

from app.nodes.base import (
    BaseNodeRuntime,
    NodeExecutionContext,
    NodeRunResult,
    write_text_artifact,
)
from app.orchestration.resolver import merge_upstream_outputs


class MergeNodeRuntime(BaseNodeRuntime):
    node_type = "merge"

    async def execute(self, ctx: NodeExecutionContext) -> NodeRunResult:
        cfg = ctx.node.config or {}
        strategy = str(cfg.get("strategy") or "wait_all")
        merged = merge_upstream_outputs(strategy, ctx.upstream_outputs)
        artifacts: list[tuple[str, str]] = []
        if str(merged.get("text") or "").strip():
            artifacts.append(write_text_artifact(ctx.artifact_dir, "merged.md", str(merged["text"])))
            merged["artifacts"] = [a[0] for a in artifacts] + list(merged.get("artifacts") or [])

        return NodeRunResult(
            status="succeeded",
            output_data=merged,
            artifacts=artifacts,
        )
