"""Filesystem safety helpers: path traversal prevention, atomic writes, and hashing."""

from __future__ import annotations

import hashlib
import os
import re
import tempfile
from pathlib import Path


class PathTraversalError(ValueError):
    """Raised when a path escapes its authorized workspace root."""


def resolve_within_root(root_path: Path | str, target_path: Path | str) -> Path:
    """Resolve `target_path` and verify it remains strictly inside `root_path`."""
    root = Path(root_path).resolve()
    candidate = Path(target_path)
    if not candidate.is_absolute():
        candidate = root / candidate
    resolved = candidate.resolve()

    try:
        resolved.relative_to(root)
    except ValueError as exc:
        raise PathTraversalError(
            f"Path '{target_path}' escapes authorized project root '{root}'."
        ) from exc
    return resolved


def atomic_write_text(target_path: Path | str, content: str, encoding: str = "utf-8") -> Path:
    """Atomically write UTF-8 text via a temporary file in the target directory."""
    path = Path(target_path)
    path.parent.mkdir(parents=True, exist_ok=True)

    fd, tmp_name = tempfile.mkstemp(prefix=".vsp_tmp_", dir=str(path.parent))
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding=encoding, newline="\n") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_path, path)
    except Exception:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise
    return path


def compute_sha256_text(content: str) -> str:
    """Compute SHA-256 hex digest for UTF-8 text."""
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


def compute_sha256_file(path: Path | str) -> str:
    """Compute SHA-256 hex digest for a file on disk."""
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def slugify_name(name: str, fallback: str = "item") -> str:
    """Convert a display name into a filesystem-safe directory slug."""
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "-", name.strip().lower()).strip("-_")
    return cleaned or fallback
