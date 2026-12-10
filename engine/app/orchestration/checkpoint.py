"""Atomic execution checkpoint persistence and recovery (SRS 7.3 & FR-05.11)."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from app.core.filesystem import atomic_write_text


@dataclass
class ExecutionCheckpoint:
    execution_id: str
    pipeline_id: str
    status: str
    pause_reason: str | None = None
    node_states: dict[str, dict[str, Any]] = field(default_factory=dict)
    updated_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())

    def to_dict(self) -> dict[str, Any]:
        return {
            "execution_id": self.execution_id,
            "pipeline_id": self.pipeline_id,
            "status": self.status,
            "pause_reason": self.pause_reason,
            "node_states": self.node_states,
            "updated_at": self.updated_at,
        }


def checkpoint_file_path(project_root: Path | str, execution_id: str) -> Path:
    return Path(project_root).resolve() / "workspace" / "executions" / execution_id / "checkpoint.json"


def save_checkpoint(project_root: Path | str, checkpoint: ExecutionCheckpoint) -> Path:
    checkpoint.updated_at = datetime.now(UTC).isoformat()
    path = checkpoint_file_path(project_root, checkpoint.execution_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_text(path, json.dumps(checkpoint.to_dict(), indent=2))
    return path


def load_checkpoint(project_root: Path | str, execution_id: str) -> ExecutionCheckpoint | None:
    path = checkpoint_file_path(project_root, execution_id)
    if not path.exists():
        return None
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if not isinstance(raw, dict):
        return None
    return ExecutionCheckpoint(
        execution_id=str(raw.get("execution_id") or execution_id),
        pipeline_id=str(raw.get("pipeline_id") or ""),
        status=str(raw.get("status") or "paused"),
        pause_reason=raw.get("pause_reason"),
        node_states=dict(raw.get("node_states") or {}),
        updated_at=str(raw.get("updated_at") or ""),
    )
