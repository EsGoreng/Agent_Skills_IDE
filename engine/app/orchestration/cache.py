"""Deterministic node-level step caching for idempotent partial pipeline runs."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

from app.core.filesystem import atomic_write_text

CACHEABLE_NODE_TYPES: set[str] = {"prompt", "skill", "agent", "script", "condition", "merge"}


def compute_node_cache_key(
    *,
    node_type: str,
    node_config: dict[str, Any],
    node_input: dict[str, Any],
    skill_id: str | None = None,
    skill_checksum: str | None = None,
    provider_id: str | None = None,
) -> str:
    """Compute a deterministic SHA-256 key for a node execution."""
    filtered_cfg = {
        k: v
        for k, v in (node_config or {}).items()
        if k not in {"retry_count", "retry_delay_seconds", "timeout_seconds", "cache_enabled"}
    }
    # Exclude internal ephemeral flags from input hash
    filtered_input = {
        k: v
        for k, v in (node_input or {}).items()
        if k not in {"_mapped_keys"}
    }
    payload = {
        "node_type": node_type,
        "skill_id": skill_id,
        "skill_checksum": skill_checksum,
        "provider_id": provider_id,
        "config": filtered_cfg,
        "input": filtered_input,
    }
    encoded = json.dumps(payload, sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def cache_entry_path(
    project_root: Path | str, pipeline_id: str, node_id: str, cache_key: str
) -> Path:
    return (
        Path(project_root).resolve()
        / "workspace"
        / "cache"
        / pipeline_id
        / node_id
        / f"{cache_key}.json"
    )


def load_cached_node_result(
    project_root: Path | str, pipeline_id: str, node_id: str, cache_key: str
) -> tuple[dict[str, Any], list[tuple[str, str]]] | None:
    """Load cached output and artifacts if present and all artifact files still exist."""
    path = cache_entry_path(project_root, pipeline_id, node_id, cache_key)
    if not path.exists():
        return None
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if not isinstance(raw, dict):
        return None
    output_data = raw.get("output_data")
    artifacts_raw = raw.get("artifacts")
    if not isinstance(output_data, dict) or not isinstance(artifacts_raw, list):
        return None

    artifacts: list[tuple[str, str]] = []
    for entry in artifacts_raw:
        if not isinstance(entry, (list, tuple)) or len(entry) != 2:
            return None
        art_path, mime = str(entry[0]), str(entry[1])
        if not Path(art_path).exists():
            return None
        artifacts.append((art_path, mime))

    return {**output_data, "cached": True, "cache_key": cache_key}, artifacts


def save_cached_node_result(
    project_root: Path | str,
    pipeline_id: str,
    node_id: str,
    cache_key: str,
    output_data: dict[str, Any],
    artifacts: list[tuple[str, str]],
) -> Path:
    path = cache_entry_path(project_root, pipeline_id, node_id, cache_key)
    path.parent.mkdir(parents=True, exist_ok=True)
    clean_output = {k: v for k, v in output_data.items() if k not in {"cached", "cache_key"}}
    payload = {
        "cache_key": cache_key,
        "output_data": clean_output,
        "artifacts": [[p, m] for p, m in artifacts],
    }
    atomic_write_text(path, json.dumps(payload, indent=2, ensure_ascii=False, default=str))
    return path
