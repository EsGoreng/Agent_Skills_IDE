"""Provider adapter interface and shared detection/command helpers (SRS 10.2)."""

from __future__ import annotations

import asyncio
import json
import os
import shutil
import sys
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

PermissionProfile = Literal["read-only", "workspace-write", "full-access"]
OutputFormat = Literal["text", "json", "stream-json"]
EffortLevel = Literal["none", "low", "medium", "high", "xhigh", "max"]


@dataclass(frozen=True)
class AdapterCapabilities:
    non_interactive: bool
    structured_output: bool
    session_resume: bool
    tool_restriction: bool
    auth_check: bool
    stdin_prompt: bool

    def to_dict(self) -> dict[str, bool]:
        return {
            "non_interactive": self.non_interactive,
            "structured_output": self.structured_output,
            "session_resume": self.session_resume,
            "tool_restriction": self.tool_restriction,
            "auth_check": self.auth_check,
            "stdin_prompt": self.stdin_prompt,
        }


@dataclass(frozen=True)
class DetectionResult:
    installed: bool
    executable_path: str | None
    source: Literal["configured", "path", "common_location", "missing"]


@dataclass(frozen=True)
class AuthStatusResult:
    supported: bool
    authenticated: bool | None
    details: str


@dataclass(frozen=True)
class ExecutionRequest:
    prompt: str
    working_dir: str
    permission_profile: PermissionProfile = "read-only"
    extra_args: list[str] = field(default_factory=list)
    model: str | None = None
    effort: EffortLevel | None = None
    output_format: OutputFormat = "text"
    session_id: str | None = None
    config: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class BuiltCommand:
    argv: list[str]
    stdin_text: str | None = None
    env_overrides: dict[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class ParsedOutput:
    text: str
    structured_json: dict[str, Any] | list[Any] | None = None
    artifacts: list[str] = field(default_factory=list)
    session_id: str | None = None


def resolve_executable(
    configured_path: str | None,
    command_names: tuple[str, ...],
    common_paths: tuple[Path, ...],
) -> DetectionResult:
    """Locate an executable by configured path, PATH lookup, or common OS locations."""
    if configured_path and configured_path.strip():
        candidate = Path(configured_path.strip()).expanduser()
        if candidate.is_file():
            return DetectionResult(
                installed=True,
                executable_path=str(candidate.resolve()),
                source="configured",
            )
        which_hit = shutil.which(configured_path.strip())
        if which_hit:
            return DetectionResult(
                installed=True,
                executable_path=str(Path(which_hit).resolve()),
                source="configured",
            )

    for cmd in command_names:
        which_hit = shutil.which(cmd)
        if which_hit:
            return DetectionResult(
                installed=True,
                executable_path=str(Path(which_hit).resolve()),
                source="path",
            )

    for path in common_paths:
        expanded = path.expanduser()
        if expanded.is_file():
            return DetectionResult(
                installed=True,
                executable_path=str(expanded.resolve()),
                source="common_location",
            )

    return DetectionResult(installed=False, executable_path=None, source="missing")


def windows_or_posix_paths(win_paths: list[str], posix_paths: list[str]) -> tuple[Path, ...]:
    raw = win_paths if sys.platform == "win32" else posix_paths
    return tuple(Path(os.path.expandvars(p)) for p in raw)


def try_parse_json_or_ndjson(stdout: str) -> tuple[str, dict[str, Any] | list[Any] | None]:
    """Parse JSON object/array or NDJSON lines if present; otherwise return raw text."""
    stripped = stdout.strip()
    if not stripped:
        return "", None

    try:
        parsed = json.loads(stripped)
        if isinstance(parsed, (dict, list)):
            text = _extract_text_from_json(parsed) or stripped
            return text, parsed
    except json.JSONDecodeError:
        pass

    events: list[Any] = []
    text_chunks: list[str] = []
    for line in stripped.splitlines():
        line_s = line.strip()
        if not line_s.startswith("{"):
            continue
        try:
            obj = json.loads(line_s)
        except json.JSONDecodeError:
            continue
        events.append(obj)
        extracted = _extract_text_from_json(obj)
        if extracted:
            text_chunks.append(extracted)

    if events:
        combined = "\n".join(text_chunks).strip() if text_chunks else stripped
        return combined, events

    return stripped, None


def _extract_text_from_json(data: Any) -> str | None:
    if isinstance(data, dict):
        for key in ("result", "response", "text", "content", "message", "output"):
            val = data.get(key)
            if isinstance(val, str) and val.strip():
                return val.strip()
        delta = data.get("delta")
        if isinstance(delta, dict) and isinstance(delta.get("text"), str):
            return delta["text"]
    return None


class BaseProviderAdapter(ABC):
    """Contract implemented by every AI CLI provider adapter (SRS 10.2)."""

    adapter_type: str
    display_name: str
    default_executable: str
    optional: bool = False

    @abstractmethod
    def capabilities(self) -> AdapterCapabilities:
        """Return declared capability flags for this CLI."""

    @abstractmethod
    def detect(self, configured_executable: str | None = None) -> DetectionResult:
        """Detect whether the CLI executable is installed and return its path."""

    @abstractmethod
    def version_command(self, executable: str) -> list[str]:
        """Build the argument array used to query CLI version."""

    async def get_version(
        self,
        executable: str,
        runner: Any,
    ) -> str | None:
        """Invoke version command safely and parse a clean version string."""
        res = await runner.run(
            argv=self.version_command(executable),
            working_dir=None,
            timeout_seconds=10,
        )
        combined = (res.stdout or res.stderr).strip()
        if res.exit_code != 0 or not combined:
            return None
        return combined.splitlines()[0].strip()

    async def check_auth(
        self,
        executable: str,
        runner: Any,
    ) -> AuthStatusResult:
        """Check CLI authentication status when supported."""
        return AuthStatusResult(
            supported=False,
            authenticated=None,
            details="Authentication status check is not supported by this CLI.",
        )

    @abstractmethod
    def build_command(self, executable: str, request: ExecutionRequest) -> BuiltCommand:
        """Build an argument-array invocation for non-interactive execution."""

    def parse_output(self, stdout: str, stderr: str) -> ParsedOutput:
        """Parse CLI stdout/stderr into structured text, JSON, and artifact hints."""
        text, structured = try_parse_json_or_ndjson(stdout)
        if not text and stderr.strip():
            text = stderr.strip()
        session_id: str | None = None
        if isinstance(structured, dict):
            sid = structured.get("session_id") or structured.get("conversation_id")
            if isinstance(sid, str) and sid.strip():
                session_id = sid.strip()
        elif isinstance(structured, list):
            for item in structured:
                if isinstance(item, dict):
                    sid = item.get("session_id") or item.get("conversation_id")
                    if isinstance(sid, str) and sid.strip():
                        session_id = sid.strip()
                        break
        return ParsedOutput(text=text, structured_json=structured, session_id=session_id)

    async def terminate(self, process: asyncio.subprocess.Process) -> None:
        """Terminate a running subprocess safely."""
        if process.returncode is not None:
            return
        process.terminate()
        try:
            await asyncio.wait_for(process.wait(), timeout=3.0)
        except TimeoutError:
            process.kill()
            await process.wait()
