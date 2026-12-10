"""Antigravity CLI adapter (optional provider; verified against agy 1.5.26)."""

from __future__ import annotations

import json
import sys
from typing import Any

from app.adapters.base import (
    AdapterCapabilities,
    BaseProviderAdapter,
    BuiltCommand,
    DetectionResult,
    ExecutionRequest,
    ParsedOutput,
    resolve_executable,
    windows_or_posix_paths,
)

# Windows CreateProcess caps argv at ~32KB (and .cmd wrappers at ~8KB).
# Prompts above this threshold switch automatically to stream-json stdin delivery.
_WINDOWS_SAFE_ARGV_PROMPT_LIMIT = 4000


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
        use_stream_stdin = bool(request.config.get("use_stdin")) or (
            sys.platform == "win32" and len(request.prompt) > _WINDOWS_SAFE_ARGV_PROMPT_LIMIT
        ) or len(request.prompt) > 24000

        if use_stream_stdin:
            argv = [
                executable,
                "--print=",
                "--input-format",
                "stream-json",
                "--output-format",
                "stream-json",
            ]
            stdin_text: str | None = (
                json.dumps({"event": "user", "message": {"content": request.prompt}}) + "\n"
            )
        else:
            argv = [executable, "-p", request.prompt]
            stdin_text = None

        if request.permission_profile == "read-only":
            argv.extend(["--mode", "plan", "--sandbox"])
        elif request.permission_profile == "workspace-write":
            argv.extend(["--mode", "accept-edits"])
        elif request.permission_profile == "full-access":
            argv.extend(["--mode", "auto", "--dangerously-skip-permissions"])

        if not use_stream_stdin and request.output_format in {"json", "stream-json"}:
            argv.extend(["--output-format", request.output_format])
        if request.model:
            argv.extend(["--model", request.model])
        if request.effort:
            argv.extend(["--effort", request.effort])
        if request.session_id:
            argv.extend(["--resume", request.session_id])
        if request.extra_args:
            argv.extend(request.extra_args)

        return BuiltCommand(argv=argv, stdin_text=stdin_text)

    def parse_output(self, stdout: str, stderr: str) -> ParsedOutput:
        stripped = stdout.strip()
        if not stripped:
            return ParsedOutput(text=stderr.strip(), structured_json=None)

        events: list[dict[str, Any]] = []
        delta_chunks: list[str] = []
        final_response: str | None = None
        session_id: str | None = None

        for line in stripped.splitlines():
            line_str = line.strip()
            if not line_str.startswith("{"):
                continue
            try:
                obj = json.loads(line_str)
            except json.JSONDecodeError:
                continue
            if not isinstance(obj, dict) or "event" not in obj:
                continue

            events.append(obj)
            if isinstance(obj.get("conversation_id"), str) and not session_id:
                session_id = obj["conversation_id"]

            event_name = obj.get("event")
            if event_name == "result" and isinstance(obj.get("result"), dict):
                res = obj["result"]
                if isinstance(res.get("conversation_id"), str):
                    session_id = res["conversation_id"]
                if isinstance(res.get("response"), str) and res["response"].strip():
                    final_response = res["response"].strip()
            elif event_name == "step_update" and isinstance(obj.get("step_update"), dict):
                su = obj["step_update"]
                if su.get("step_type") == "agent_response" and isinstance(su.get("text_delta"), str):
                    delta_chunks.append(su["text_delta"])

        if events:
            text = final_response or "".join(delta_chunks).strip() or stderr.strip()
            return ParsedOutput(text=text, structured_json=events, session_id=session_id)

        return super().parse_output(stdout, stderr)
