"""Script node runtime: runs scripts in project working dir with restricted env."""

from __future__ import annotations

import json
import sys
from pathlib import Path

from app.nodes.base import (
    BaseNodeRuntime,
    NodeExecutionContext,
    NodeRunResult,
    collect_artifacts,
    write_text_artifact,
)
from app.orchestration.executor import build_restricted_env


def _resolve_interpreter(interpreter: str) -> str:
    cleaned = interpreter.strip().lower()
    if cleaned == "python":
        return sys.executable
    if cleaned == "powershell" and sys.platform == "win32":
        return "powershell.exe"
    return cleaned or sys.executable


class ScriptNodeRuntime(BaseNodeRuntime):
    node_type = "script"

    async def execute(self, ctx: NodeExecutionContext) -> NodeRunResult:
        cfg = ctx.node.config or {}
        raw_script = str(cfg.get("script_path") or "").strip()
        if not raw_script:
            return NodeRunResult(status="failed", error_message="Script node has no script_path.")

        candidate = Path(raw_script)
        script_path = (
            candidate.resolve()
            if candidate.is_absolute()
            else (Path(ctx.project.root_path).resolve() / candidate).resolve()
        )
        if not script_path.exists() or not script_path.is_file():
            return NodeRunResult(
                status="failed",
                error_message=f"Script file not found: {script_path}",
            )

        interpreter = _resolve_interpreter(str(cfg.get("interpreter") or "python"))
        extra_args = cfg.get("args") if isinstance(cfg.get("args"), list) else []

        if interpreter.endswith("powershell.exe"):
            argv = [interpreter, "-ExecutionPolicy", "Bypass", "-File", str(script_path), *[str(a) for a in extra_args]]
        else:
            argv = [interpreter, str(script_path), *[str(a) for a in extra_args]]

        ctx.artifact_dir.mkdir(parents=True, exist_ok=True)
        env = build_restricted_env(
            {
                "VSP_PROJECT_ROOT": str(Path(ctx.project.root_path).resolve()),
                "VSP_EXECUTION_ID": ctx.execution_id,
                "VSP_NODE_ID": ctx.node.id,
                "VSP_ARTIFACT_DIR": str(ctx.artifact_dir),
                "VSP_NODE_INPUT_JSON": json.dumps(ctx.node_input, default=str),
            }
        )

        timeout = int(cfg.get("timeout_seconds") or 60)
        res = await ctx.executor.run(
            execution_id=ctx.execution_id,
            argv=argv,
            working_dir=ctx.work_dir,
            log_dir=ctx.log_dir,
            timeout_seconds=timeout,
            env=env,
            cancel_event=ctx.cancel_event,
            on_pid=ctx.on_pid,
            on_log=ctx.on_log,
        )

        if res.cancelled:
            return NodeRunResult(
                status="cancelled",
                stdout_path=res.stdout_path,
                stderr_path=res.stderr_path,
                error_message="Script cancelled by user.",
            )

        parsed_json = None
        stripped = res.stdout.strip()
        if stripped.startswith("{") or stripped.startswith("["):
            try:
                parsed_json = json.loads(stripped)
            except json.JSONDecodeError:
                parsed_json = None

        artifacts = collect_artifacts(ctx.artifact_dir)
        if stripped and not artifacts:
            artifacts.append(write_text_artifact(ctx.artifact_dir, "stdout.txt", res.stdout))

        output_data = {
            "text": stripped,
            "json": parsed_json,
            "exit_code": res.exit_code,
            "stdout": res.stdout,
            "stderr": res.stderr,
            "artifacts": [a[0] for a in artifacts],
            "result": parsed_json if parsed_json is not None else stripped,
        }

        if res.timed_out or res.exit_code != 0:
            return NodeRunResult(
                status="failed",
                output_data=output_data,
                stdout_path=res.stdout_path,
                stderr_path=res.stderr_path,
                artifacts=artifacts,
                error_message=(
                    f"Script timed out after {timeout}s"
                    if res.timed_out
                    else f"Script exited with code {res.exit_code}"
                ),
            )

        return NodeRunResult(
            status="succeeded",
            output_data=output_data,
            stdout_path=res.stdout_path,
            stderr_path=res.stderr_path,
            artifacts=artifacts,
        )
