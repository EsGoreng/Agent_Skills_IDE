"""Antigravity CLI adapter (optional provider; verified against agy 1.5.26)."""

from __future__ import annotations

from app.adapters.base import (
    AdapterCapabilities,
    BaseProviderAdapter,
    BuiltCommand,
    DetectionResult,
    ExecutionRequest,
    resolve_executable,
    windows_or_posix_paths,
)


class AntigravityAdapter(BaseProviderAdapter):
    adapter_type = "antigravity"
    display_name = "Antigravity CLI"
    default_executable = "agy"
    optional = True

    def capabilities(self) -> AdapterCapabilities:
        return AdapterCapabilities(
            non_interactive=True,
            structured_output=True,
            session_resume=True,
            tool_restriction=True,
            auth_check=False,
            stdin_prompt=True,
        )

    def detect(self, configured_executable: str | None = None) -> DetectionResult:
        common = windows_or_posix_paths(
            win_paths=[
                r"%LOCALAPPDATA%\agy\bin\agy.exe",
                r"%USERPROFILE%\.local\bin\agy.exe",
            ],
            posix_paths=[
                "~/.local/bin/agy",
                "/usr/local/bin/agy",
            ],
        )
        return resolve_executable(configured_executable, ("agy", "antigravity"), common)

    def version_command(self, executable: str) -> list[str]:
        return [executable, "--version"]

    def build_command(self, executable: str, request: ExecutionRequest) -> BuiltCommand:
        argv = [executable, "-p", request.prompt]

        if request.permission_profile == "read-only":
            argv.extend(["--mode", "plan", "--sandbox"])
        elif request.permission_profile == "workspace-write":
            argv.extend(["--mode", "accept-edits"])
        elif request.permission_profile == "full-access":
            argv.extend(["--mode", "auto", "--dangerously-skip-permissions"])

        if request.output_format in {"json", "stream-json"}:
            argv.extend(["--output-format", request.output_format])
        if request.model:
            argv.extend(["--model", request.model])
        if request.session_id:
            argv.extend(["--resume", request.session_id])
        if request.extra_args:
            argv.extend(request.extra_args)

        return BuiltCommand(argv=argv)
