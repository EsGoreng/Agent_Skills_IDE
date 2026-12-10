"""Streaming async subprocess executor with file logging, PID tracking, and tree cancel."""

from __future__ import annotations

import asyncio
import contextlib
import os
import subprocess
import sys
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path

from app.core.security import redact_sensitive_text
from app.core.subprocess_runner import _prepare_platform_argv, _terminate_process_tree


@dataclass(frozen=True)
class StreamingExecResult:
    exit_code: int
    stdout: str
    stderr: str
    stdout_path: str
    stderr_path: str
    duration_ms: int
    timed_out: bool
    cancelled: bool


LogCallback = Callable[[str, str], Awaitable[None]]
PidCallback = Callable[[int], Awaitable[None]]


def build_restricted_env(extra_env: dict[str, str] | None = None) -> dict[str, str]:
    """Build a minimal environment for Script nodes (SRS Section 11)."""
    allow_keys = (
        "PATH",
        "PATHEXT",
        "SYSTEMROOT",
        "COMSPEC",
        "WINDIR",
        "TEMP",
        "TMP",
        "HOME",
        "USERPROFILE",
        "LANG",
        "LC_ALL",
        "PYTHONPATH",
    )
    restricted = {k: os.environ[k] for k in allow_keys if k in os.environ}
    if extra_env:
        restricted.update(extra_env)
    return restricted


class StreamingNodeExecutor:
    """Executes node subprocesses asynchronously with live log streaming and cancellation."""

    def __init__(self) -> None:
        self._active_processes: dict[str, set[asyncio.subprocess.Process]] = {}

    async def cancel_execution_processes(self, execution_id: str) -> None:
        procs = list(self._active_processes.get(execution_id, ()))
        for proc in procs:
            with contextlib.suppress(Exception):
                await _terminate_process_tree(proc)

    async def run(
        self,
        *,
        execution_id: str,
        argv: list[str],
        working_dir: Path,
        log_dir: Path,
        timeout_seconds: int = 120,
        stdin_text: str | None = None,
        env: dict[str, str] | None = None,
        cancel_event: asyncio.Event | None = None,
        on_pid: PidCallback | None = None,
        on_log: LogCallback | None = None,
    ) -> StreamingExecResult:
        log_dir.mkdir(parents=True, exist_ok=True)
        stdout_file = log_dir / "stdout.log"
        stderr_file = log_dir / "stderr.log"

        exec_argv = _prepare_platform_argv(argv)
        run_env = env if env is not None else os.environ.copy()

        kwargs: dict[str, object] = {
            "stdin": asyncio.subprocess.PIPE if stdin_text is not None else asyncio.subprocess.DEVNULL,
            "stdout": asyncio.subprocess.PIPE,
            "stderr": asyncio.subprocess.PIPE,
            "cwd": str(working_dir.resolve()),
            "env": run_env,
        }
        if sys.platform == "win32":
            kwargs["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW
        else:
            kwargs["start_new_session"] = True

        started = time.monotonic()
        process = await asyncio.create_subprocess_exec(*exec_argv, **kwargs)  # type: ignore[arg-type]
        self._active_processes.setdefault(execution_id, set()).add(process)

        if on_pid is not None:
            await on_pid(process.pid)

        if stdin_text is not None and process.stdin is not None:
            process.stdin.write(stdin_text.encode("utf-8"))
            await process.stdin.drain()
            process.stdin.close()

        stdout_chunks: list[str] = []
        stderr_chunks: list[str] = []

        async def _drain_stream(
            stream: asyncio.StreamReader | None,
            target_file: Path,
            stream_name: str,
            collector: list[str],
        ) -> None:
            if stream is None:
                target_file.write_text("", encoding="utf-8")
                return
            with target_file.open("w", encoding="utf-8", newline="\n") as handle:
                while True:
                    raw_line = await stream.readline()
                    if not raw_line:
                        break
                    decoded = raw_line.decode("utf-8", errors="replace")
                    masked = redact_sensitive_text(decoded, run_env)
                    handle.write(masked)
                    handle.flush()
                    collector.append(masked)
                    if on_log is not None:
                        await on_log(stream_name, masked)

        timed_out = False
        cancelled = False

        drain_out = asyncio.create_task(
            _drain_stream(process.stdout, stdout_file, "stdout", stdout_chunks)
        )
        drain_err = asyncio.create_task(
            _drain_stream(process.stderr, stderr_file, "stderr", stderr_chunks)
        )

        wait_proc = asyncio.create_task(process.wait())
        cancel_wait = (
            asyncio.create_task(cancel_event.wait()) if cancel_event is not None else None
        )

        try:
            tasks = [wait_proc]
            if cancel_wait is not None:
                tasks.append(cancel_wait)
            done, _ = await asyncio.wait(
                tasks,
                timeout=max(1, timeout_seconds),
                return_when=asyncio.FIRST_COMPLETED,
            )
            if not done:
                timed_out = True
                await _terminate_process_tree(process)
            elif cancel_wait is not None and cancel_wait in done:
                cancelled = True
                await _terminate_process_tree(process)
        finally:
            if cancel_wait is not None and not cancel_wait.done():
                cancel_wait.cancel()
            with contextlib.suppress(Exception):
                await asyncio.gather(drain_out, drain_err, wait_proc)
            self._active_processes.get(execution_id, set()).discard(process)
            if execution_id in self._active_processes and not self._active_processes[execution_id]:
                self._active_processes.pop(execution_id, None)

        if timed_out:
            timeout_note = f"\n[VSP] Node timed out after {timeout_seconds}s and was terminated.\n"
            with stderr_file.open("a", encoding="utf-8") as handle:
                handle.write(timeout_note)
            stderr_chunks.append(timeout_note)
            if on_log is not None:
                await on_log("stderr", timeout_note)

        duration_ms = int((time.monotonic() - started) * 1000)
        exit_code = process.returncode if process.returncode is not None else -1

        return StreamingExecResult(
            exit_code=exit_code,
            stdout="".join(stdout_chunks),
            stderr="".join(stderr_chunks),
            stdout_path=str(stdout_file),
            stderr_path=str(stderr_file),
            duration_ms=duration_ms,
            timed_out=timed_out,
            cancelled=cancelled,
        )


streaming_executor = StreamingNodeExecutor()
