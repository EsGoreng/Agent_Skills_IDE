"""Generic Custom CLI adapter (SRS Section 3.4 & 14)."""

from __future__ import annotations

from app.adapters.base import (
    AdapterCapabilities,
    BaseProviderAdapter,
    BuiltCommand,
    DetectionResult,
    ExecutionRequest,
    resolve_executable,
)


class GenericAdapter(BaseProviderAdapter):
    adapter_type = "generic"
    display_name = "Custom CLI"
    default_executable = ""

    def capabilities(self) -> AdapterCapabilities:
        return AdapterCapabilities(
            non_interactive=True,
            structured_output=False,
            session_resume=False,
            tool_restriction=False,
            auth_check=False,
            stdin_prompt=True,
        )

    def detect(self, configured_executable: str | None = None) -> DetectionResult:
        if not configured_executable or not configured_executable.strip():
            return DetectionResult(installed=False, executable_path=None, source="missing")
        return resolve_executable(configured_executable, (), ())

    def version_command(self, executable: str) -> list[str]:
        return [executable, "--version"]

    def build_command(self, executable: str, request: ExecutionRequest) -> BuiltCommand:
        template = request.config.get("args_template")
        use_stdin = bool(request.config.get("use_stdin", False))
        argv: list[str] = [executable]

        if isinstance(template, list) and template:
            replaced_prompt = False
            for item in template:
                text = str(item)
                if "{prompt}" in text:
                    argv.append(text.replace("{prompt}", request.prompt))
                    replaced_prompt = True
                else:
                    argv.append(text)
            if request.extra_args:
                argv.extend(request.extra_args)
            if not replaced_prompt and not use_stdin:
                argv.append(request.prompt)
            return BuiltCommand(argv=argv, stdin_text=request.prompt if use_stdin else None)

        if request.extra_args:
            argv.extend(request.extra_args)
        if use_stdin:
            return BuiltCommand(argv=argv, stdin_text=request.prompt)
        argv.append(request.prompt)
        return BuiltCommand(argv=argv)
