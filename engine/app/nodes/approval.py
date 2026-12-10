"""Human Approval node runtime: pauses execution for human decision."""

from __future__ import annotations

from app.nodes.base import BaseNodeRuntime, NodeExecutionContext, NodeRunResult


class ApprovalNodeRuntime(BaseNodeRuntime):
    node_type = "approval"

    async def execute(self, ctx: NodeExecutionContext) -> NodeRunResult:
        cfg = ctx.node.config or {}
        message = str(cfg.get("message") or "Review upstream output before continuing.").strip()
        return NodeRunResult(
            status="waiting_approval",
            approval_message=message,
            output_data={
                "upstream": ctx.upstream_outputs,
                "text": str(ctx.node_input.get("text") or ""),
            },
        )
