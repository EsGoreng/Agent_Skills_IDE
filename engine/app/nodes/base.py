"""Base node runtime contract and artifact discovery helpers (SRS 9.3)."""

from __future__ import annotations

import asyncio
import mimetypes
from abc import ABC, abstractmethod
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from app.core.filesystem import atomic_write_text
from app.models import PipelineNode, Project
from app.orchestration.executor import StreamingNodeExecutor


@dataclass
class NodeExecutionContext:
    execution_id: str
    project: Project
    node: PipelineNode
    node_input: dict[str, Any]
    upstream_outputs: dict[str, dict[str, Any]]
    work_dir: Path
    log_dir: Path
    artifact_dir: Path
    executor: StreamingNodeExecutor
    cancel_event: asyncio.Event
    provider_resolver: Callable[[str], dict[str, Any]]
    skill_reader: Callable[[str], tuple[str, str, str]]
    on_pid: Callable[[int], Awaitable[None]]
    on_log: Callable[[str, str], Awaitable[None]]
    all_upstream_outputs: dict[str, dict[str, Any]] = field(default_factory=dict)
    shared_state: dict[str, Any] = field(default_factory=dict)
    input_file_path: Path | None = None
    shared_media_dir: Path | None = None
    skill_meta_reader: Callable[[str], dict[str, Any]] | None = None


@dataclass
class NodeRunResult:
    status: str  # succeeded | failed | waiting_approval | cancelled
    output_data: dict[str, Any] = field(default_factory=dict)
    stdout_path: str | None = None
    stderr_path: str | None = None
    artifacts: list[tuple[str, str]] = field(default_factory=list)
    selected_branch: str | None = None
    approval_message: str | None = None
    error_message: str | None = None


def collect_artifacts(artifact_dir: Path) -> list[tuple[str, str]]:
    """Scan a node's artifact directory and return (file_path, mime_type) pairs."""
    if not artifact_dir.exists():
        return []
    found: list[tuple[str, str]] = []
    for item in sorted(artifact_dir.rglob("*")):
        if item.is_file():
            mime, _ = mimetypes.guess_type(str(item))
            found.append((str(item.resolve()), mime or "application/octet-stream"))
    return found


def write_text_artifact(artifact_dir: Path, filename: str, content: str) -> tuple[str, str]:
    artifact_dir.mkdir(parents=True, exist_ok=True)
    target = artifact_dir / filename
    atomic_write_text(target, content)
    mime, _ = mimetypes.guess_type(str(target))
    return str(target.resolve()), mime or "text/plain"


class BaseNodeRuntime(ABC):
    node_type: str

    @abstractmethod
    async def execute(self, ctx: NodeExecutionContext) -> NodeRunResult:
        """Execute this node and return its normalized outcome."""
