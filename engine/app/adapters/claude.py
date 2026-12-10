"""Claude Code CLI adapter."""

from __future__ import annotations

import sys
from typing import Any

from app.adapters.base import (
    AdapterCapabilities,
    AuthStatusResult,
    BaseProviderAdapter,
    BuiltCommand,
    DetectionResult,
    ExecutionRequest,
    resolve_executable,
    windows_or_posix_paths,
)

_WINDOWS_SAFE_ARGV_PROMPT_LIMIT = 4000


class ClaudeAdapter(BaseProviderAdapter):
    adapter_type = "claude"
    display_name = "Claude Code"
    default_executable = "claude"

    def capabilities(self) -> AdapterCapabilities:
        return AdapterCapabilities(
            non_interactive=True,
            structured_output=True,
            session_resume=True,
            tool_restriction=True,
            auth_check=True,
            stdin_prompt=True,
        )

    def detect(self, configured_executable: str | None = None) -> DetectionResult:
        common = windows_or_posix_paths(
            win_paths=[
                r"%USERPROFILE%\.local\bin\claude.exe",
                r"%USERPROFILE%\.claude\local\claude.exe",
                r"%APPDATA%\npm\claude.cmd",
            ],
            posix_paths=[
                "~/.local/bin/claude",
                "~/.claude/local/claude",
                "/usr/local/bin/claude",
            ],
        )
        return resolve_executable(configured_executable, ("claude",), common)

    def version_command(self, executable: str) -> list[str]:
        return [executable, "--version"]

    async def check_auth(self, executable: str, runner: Any) -> AuthStatusResult:
        res = await runner.run(
            argv=[executable, "auth", "status"],
            working_dir=None,
            timeout_seconds=10,
        )
        output = (res.stdout or res.stderr).strip()
        if res.exit_code == 0:
            return AuthStatusResult(
                supported=True,
                authenticated=True,
                details=output.splitlines()[0] if output else "Authenticated",
            )
        if "unknown command" in output.lower() or "unrecognized" in output.lower():
            return AuthStatusResult(
                supported=False,
                authenticated=None,
                details="Installed Claude Code version does not expose 'auth status'.",
            )
        return AuthStatusResult(
            supported=True,
            authenticated=False,
            details=output.splitlines()[0] if output else "Not authenticated",
        )

    def build_command(self, executable: str, request: ExecutionRequest) -> BuiltCommand:
        use_stdin = bool(request.config.get("use_stdin")) or (
            sys.platform == "win32" and len(request.prompt) > _WINDOWS_SAFE_ARGV_PROMPT_LIMIT
        ) or len(request.prompt) > 24000

        if use_stdin:
            argv = [executable, "-p"]
            stdin_text: str | None = request.prompt
        else:
            argv = [executable, "-p", request.prompt]
            stdin_text = None

        if request.permission_profile == "read-only":
            argv.extend(["--permission-mode", "plan"])
        elif request.permission_profile == "workspace-write":
            argv.extend(["--permission-mode", "acceptEdits"])
        elif request.permission_profile == "full-access":
            argv.append("--dangerously-skip-permissions")

        if request.output_format in {"json", "stream-json"}:
            argv.extend(["--output-format", request.output_format])
        if request.model:
            argv.extend(["--model", request.model])
        if request.session_id:
            argv.extend(["--resume", request.session_id])
        if request.extra_args:
            argv.extend(request.extra_args)

        return BuiltCommand(argv=argv, stdin_text=stdin_text)
