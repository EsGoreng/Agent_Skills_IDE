"""Per-project concurrency lock for synchronizing file watcher and API mutations."""

from __future__ import annotations

import threading
from collections import defaultdict

_locks_guard = threading.Lock()
_project_locks: dict[str, threading.RLock] = defaultdict(threading.RLock)


def get_project_lock(project_id: str) -> threading.RLock:
    with _locks_guard:
        return _project_locks[project_id]
