"""Gemini CLI adapter."""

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


class GeminiAdapter(BaseProviderAdapter):
    adapter_type = "gemini"
    display_name = "Gemini CLI"
    default_executable = "gemini"

    def capabilities(self) -> AdapterCapabilities:
        return AdapterCapabilities(
            non_interactive=True,
            structured_output=True,
            session_resume=False,
            tool_restriction=True,
            auth_check=False,
            stdin_prompt=True,
        )

    def detect(self, configured_executable: str | None = None) -> DetectionResult:
        common = windows_or_posix_paths(
            win_paths=[
                r"%APPDATA%\npm\gemini.cmd",
                r"%USERPROFILE%\.local\bin\gemini.exe",
            ],
            posix_paths=[
                "~/.local/bin/gemini",
                "/usr/local/bin/gemini",
            ],
        )
        return resolve_executable(configured_executable, ("gemini",), common)

    def version_command(self, executable: str) -> list[str]:
        return [executable, "--version"]

    def build_command(self, executable: str, request: ExecutionRequest) -> BuiltCommand:
        argv = [executable, "-p", request.prompt]

        if request.permission_profile == "read-only":
            argv.append("--sandbox")
        elif request.permission_profile == "workspace-write":
            argv.extend(["--approval-mode", "auto_edit"])
        elif request.permission_profile == "full-access":
            argv.append("--yolo")

        if request.output_format in {"json", "stream-json"}:
            argv.extend(["--output-format", request.output_format])
        if request.model:
            argv.extend(["--model", request.model])
        if request.extra_args:
            argv.extend(request.extra_args)

        return BuiltCommand(argv=argv)
