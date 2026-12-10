"""Loop node runtime: prepares bounded iterative loop metadata for scheduler execution."""

from __future__ import annotations

from app.nodes.base import BaseNodeRuntime, NodeExecutionContext, NodeRunResult


class LoopNodeRuntime(BaseNodeRuntime):
    node_type = "loop"

    async def execute(self, ctx: NodeExecutionContext) -> NodeRunResult:
        cfg = ctx.node.config or {}
        max_iterations = max(1, min(50, int(cfg.get("max_iterations") or 3)))
        until_expression = str(cfg.get("until_expression") or "").strip()
        return NodeRunResult(
            status="succeeded",
            output_data={
                "iteration": 0,
                "iterations_run": 0,
                "max_iterations": max_iterations,
                "until_expression": until_expression,
                "converged": False,
                "history": [],
                "text": str(ctx.node_input.get("text") or ""),
                "json": ctx.node_input.get("json"),
                "artifacts": list(ctx.node_input.get("artifacts") or []),
                "result": ctx.node_input.get("result") or ctx.node_input.get("text"),
            },
        )
