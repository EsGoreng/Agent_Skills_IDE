"""Kiro CLI adapter (verified against kiro-cli 3.9.0)."""

from __future__ import annotations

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


class KiroAdapter(BaseProviderAdapter):
    adapter_type = "kiro"
    display_name = "Kiro CLI"
    default_executable = "kiro-cli"

    def capabilities(self) -> AdapterCapabilities:
        return AdapterCapabilities(
            non_interactive=True,
            structured_output=True,
            session_resume=True,
            tool_restriction=True,
            auth_check=True,
            stdin_prompt=False,
        )

    def detect(self, configured_executable: str | None = None) -> DetectionResult:
        common = windows_or_posix_paths(
            win_paths=[
                r"%LOCALAPPDATA%\Kiro-Cli\kiro-cli.exe",
                r"%USERPROFILE%\.local\bin\kiro-cli.exe",
            ],
            posix_paths=[
                "~/.local/bin/kiro-cli",
                "/usr/local/bin/kiro-cli",
            ],
        )
        return resolve_executable(configured_executable, ("kiro-cli", "kiro"), common)

    def version_command(self, executable: str) -> list[str]:
        return [executable, "--version"]

    async def check_auth(self, executable: str, runner: Any) -> AuthStatusResult:
        res = await runner.run(
            argv=[executable, "whoami"],
            working_dir=None,
            timeout_seconds=10,
        )
        output = (res.stdout or res.stderr).strip()
        if res.exit_code == 0 and output:
            return AuthStatusResult(
                supported=True,
                authenticated=True,
                details=" | ".join(line.strip() for line in output.splitlines() if line.strip()),
            )
        return AuthStatusResult(
            supported=True,
            authenticated=False,
            details=output.splitlines()[0] if output else "Not logged in to Kiro CLI.",
        )

    def build_command(self, executable: str, request: ExecutionRequest) -> BuiltCommand:
        argv = [executable, "chat", "--no-interactive"]

        if request.permission_profile == "read-only":
            argv.append("--trust-tools=fs_read,grep,glob")
        elif request.permission_profile == "workspace-write":
            argv.extend(["--trust-workspace", "--trust-tools=fs_read,fs_write,grep,glob"])
        elif request.permission_profile == "full-access":
            argv.extend(["--trust-workspace", "--trust-all-tools"])

        if request.output_format == "stream-json":
            argv.extend(["--output-format", "stream-json"])
        if request.model:
            argv.extend(["--model", request.model])
        if request.effort and request.effort != "none":
            argv.extend(["--effort", request.effort])
        if request.session_id:
            argv.extend(["--resume-id", request.session_id])
        if request.extra_args:
            argv.extend(request.extra_args)

        argv.append(request.prompt)
        return BuiltCommand(argv=argv)
