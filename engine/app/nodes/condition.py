"""Condition node runtime: evaluates branch expression to select true or false."""

from __future__ import annotations

from app.nodes.base import BaseNodeRuntime, NodeExecutionContext, NodeRunResult
from app.orchestration.resolver import evaluate_condition_expression


class ConditionNodeRuntime(BaseNodeRuntime):
    node_type = "condition"

    async def execute(self, ctx: NodeExecutionContext) -> NodeRunResult:
        cfg = ctx.node.config or {}
        expression = str(cfg.get("expression") or "").strip()
        matched, details = evaluate_condition_expression(expression, ctx.node_input)
        branch = "true" if matched else "false"

        return NodeRunResult(
            status="succeeded",
            selected_branch=branch,
            output_data={
                "matched": matched,
                "branch": branch,
                "details": details,
                "text": str(ctx.node_input.get("text") or ""),
                "json": ctx.node_input.get("json"),
                "result": branch,
            },
        )
