"""Execution-scoped Blackboard (context.json) and artifact manifest helpers."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from app.core.filesystem import atomic_write_text


@dataclass
class ExecutionContextStore:
    """Shared execution blackboard persisted alongside checkpoint.json."""

    execution_id: str
    pipeline_id: str
    pipeline_input: dict[str, Any] = field(default_factory=dict)
    nodes: dict[str, dict[str, Any]] = field(default_factory=dict)
    shared: dict[str, Any] = field(default_factory=dict)
    artifacts: list[dict[str, Any]] = field(default_factory=list)
    updated_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())

    def to_dict(self) -> dict[str, Any]:
        return {
            "execution_id": self.execution_id,
            "pipeline_id": self.pipeline_id,
            "pipeline_input": self.pipeline_input,
            "nodes": self.nodes,
            "shared": self.shared,
            "artifacts": self.artifacts,
            "updated_at": self.updated_at,
        }


def context_file_path(project_root: Path | str, execution_id: str) -> Path:
    return (
        Path(project_root).resolve()
        / "workspace"
        / "executions"
        / execution_id
        / "context.json"
    )


def shared_media_dir_path(project_root: Path | str) -> Path:
    return Path(project_root).resolve() / "workspace" / "media"


def load_execution_context(
    project_root: Path | str,
    execution_id: str,
    *,
    pipeline_id: str = "",
    pipeline_input: dict[str, Any] | None = None,
) -> ExecutionContextStore:
    path = context_file_path(project_root, execution_id)
    if path.exists():
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                return ExecutionContextStore(
                    execution_id=str(raw.get("execution_id") or execution_id),
                    pipeline_id=str(raw.get("pipeline_id") or pipeline_id),
                    pipeline_input=dict(raw.get("pipeline_input") or pipeline_input or {}),
                    nodes=dict(raw.get("nodes") or {}),
                    shared=dict(raw.get("shared") or {}),
                    artifacts=list(raw.get("artifacts") or []),
                    updated_at=str(raw.get("updated_at") or ""),
                )
        except (OSError, json.JSONDecodeError):
            pass

    return ExecutionContextStore(
        execution_id=execution_id,
        pipeline_id=pipeline_id,
        pipeline_input=dict(pipeline_input or {}),
    )


def save_execution_context(
    project_root: Path | str, store: ExecutionContextStore
) -> Path:
    store.updated_at = datetime.now(UTC).isoformat()
    path = context_file_path(project_root, store.execution_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_text(path, json.dumps(store.to_dict(), indent=2, ensure_ascii=False, default=str))
    return path


def summarize_output_for_blackboard(output_data: dict[str, Any]) -> str:
    """Produce a concise summary string for blackboard inspection without duplicating raw logs."""
    if not isinstance(output_data, dict):
        return ""
    explicit = output_data.get("summary")
    if isinstance(explicit, str) and explicit.strip():
        return explicit.strip()
    json_val = output_data.get("json")
    if isinstance(json_val, dict) and isinstance(json_val.get("summary"), str):
        return json_val["summary"].strip()
    text = str(output_data.get("text") or "").strip()
    if len(text) <= 600:
        return text
    return text[:600].rstrip() + "..."


def record_node_context(
    project_root: Path | str,
    *,
    execution_id: str,
    pipeline_id: str,
    pipeline_input: dict[str, Any],
    node_id: str,
    node_name: str,
    node_type: str,
    status: str,
    output_data: dict[str, Any],
    artifacts: list[tuple[str, str]] | None = None,
) -> ExecutionContextStore:
    """Upsert a node's compact state, shared updates, and artifact manifest into context.json."""
    store = load_execution_context(
        project_root,
        execution_id,
        pipeline_id=pipeline_id,
        pipeline_input=pipeline_input,
    )

    root = Path(project_root).resolve()
    compact_entry: dict[str, Any] = {
        "node_id": node_id,
        "node_name": node_name,
        "node_type": node_type,
        "status": status,
        "summary": summarize_output_for_blackboard(output_data),
        "text": output_data.get("text"),
        "json": output_data.get("json"),
        "artifacts": list(output_data.get("artifacts") or []),
    }
    if output_data.get("session_id"):
        compact_entry["session_id"] = output_data["session_id"]
    if output_data.get("exit_code") is not None:
        compact_entry["exit_code"] = output_data["exit_code"]
    if output_data.get("branch"):
        compact_entry["branch"] = output_data["branch"]

    store.nodes[node_id] = compact_entry

    # Merge explicit shared updates emitted by a node (`shared` key or `json.shared`)
    shared_patch = output_data.get("shared")
    if isinstance(shared_patch, dict):
        store.shared.update(shared_patch)
    json_payload = output_data.get("json")
    if isinstance(json_payload, dict) and isinstance(json_payload.get("shared"), dict):
        store.shared.update(json_payload["shared"])

    # Update artifact manifest without duplicate entries
    if artifacts:
        existing_paths = {item.get("path") for item in store.artifacts}
        for art_path, mime in artifacts:
            if art_path in existing_paths:
                continue
            try:
                rel = Path(art_path).resolve().relative_to(root).as_posix()
            except ValueError:
                rel = Path(art_path).name
            store.artifacts.append(
                {
                    "node_id": node_id,
                    "node_name": node_name,
                    "path": art_path,
                    "relative_path": rel,
                    "filename": Path(art_path).name,
                    "mime_type": mime,
                }
            )
            existing_paths.add(art_path)

    save_execution_context(project_root, store)
    return store
