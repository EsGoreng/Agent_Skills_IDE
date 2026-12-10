"""Background workspace file watcher for detecting external edits (FR-07)."""

from __future__ import annotations

import asyncio
import contextlib
from concurrent.futures import Future
from pathlib import Path

from watchfiles import awatch

from app.database.session import get_session_factory
from app.services.project_service import ProjectService


class WorkspaceWatcherManager:
    """Watches registered project directories and refreshes metadata on disk edits."""

    def __init__(self) -> None:
        self._loop: asyncio.AbstractEventLoop | None = None
        self._task: asyncio.Task[None] | Future[None] | None = None
        self._stop_event: asyncio.Event | None = None
        self._watched_project_id: str | None = None
        self._watched_path: Path | None = None

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def watch_project(self, project_id: str, root_path: str) -> None:
        target = Path(root_path).resolve()
        if self._watched_project_id == project_id and self._watched_path == target:
            return
        self.stop()
        self._watched_project_id = project_id
        self._watched_path = target

        loop = self._loop
        if loop is None or loop.is_closed():
            try:
                loop = asyncio.get_running_loop()
                self._loop = loop
            except RuntimeError:
                return

        def _start_on_loop() -> None:
            stop_event = asyncio.Event()
            self._stop_event = stop_event
            self._task = asyncio.create_task(self._run_watch(project_id, target, stop_event))

        try:
            running = asyncio.get_running_loop()
            if running is loop:
                _start_on_loop()
            else:
                loop.call_soon_threadsafe(_start_on_loop)
        except RuntimeError:
            loop.call_soon_threadsafe(_start_on_loop)

    def stop(self) -> None:
        loop = self._loop
        stop_event = self._stop_event
        task = self._task

        def _stop_on_loop() -> None:
            if stop_event is not None:
                stop_event.set()
            if task is not None and not task.done():
                task.cancel()

        if loop is not None and not loop.is_closed():
            try:
                running = asyncio.get_running_loop()
                if running is loop:
                    _stop_on_loop()
                else:
                    loop.call_soon_threadsafe(_stop_on_loop)
            except RuntimeError:
                loop.call_soon_threadsafe(_stop_on_loop)

        self._task = None
        self._stop_event = None
        self._watched_project_id = None
        self._watched_path = None

    async def _run_watch(
        self, project_id: str, root_path: Path, stop_event: asyncio.Event
    ) -> None:
        if not root_path.exists():
            return
        try:
            async for changes in awatch(root_path, stop_event=stop_event):
                relevant = any(
                    "skills" in Path(path).parts or "pipelines" in Path(path).parts
                    for _, path in changes
                )
                if not relevant:
                    continue
                factory = get_session_factory()
                with factory() as session:
                    service = ProjectService(session)
                    with contextlib.suppress(Exception):
                        service.reindex_project(project_id)
        except asyncio.CancelledError:
            return


watcher_manager = WorkspaceWatcherManager()
