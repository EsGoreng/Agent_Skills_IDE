"""Safe async subprocess execution with timeout, tree termination, and secret redaction."""

from __future__ import annotations

import asyncio
import os
import signal
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path

from app.core.security import redact_sensitive_text


@dataclass(frozen=True)
class SubprocessResult:
    exit_code: int
    stdout: str
    stderr: str
    duration_ms: int
    timed_out: bool
    command_preview: str


def _prepare_platform_argv(argv: list[str]) -> list[str]:
    if not argv:
        raise ValueError("Command argument list cannot be empty.")
    exe = argv[0]
    if sys.platform == "win32" and exe.lower().endswith((".cmd", ".bat")):
        return ["cmd.exe", "/d", "/c", *argv]
    return argv


async def _terminate_process_tree(process: asyncio.subprocess.Process) -> None:
    if process.returncode is not None:
        return
    pid = process.pid
    if sys.platform == "win32":
        kill_proc = await asyncio.create_subprocess_exec(
            "taskkill",
            "/PID",
            str(pid),
            "/T",
            "/F",
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        await kill_proc.wait()
        try:
            await asyncio.wait_for(process.wait(), timeout=2.0)
        except TimeoutError:
            process.kill()
            await process.wait()
        return

    try:
        os.killpg(os.getpgid(pid), signal.SIGTERM)
    except ProcessLookupError:
        return
    try:
        await asyncio.wait_for(process.wait(), timeout=2.0)
    except TimeoutError:
        try:
            os.killpg(os.getpgid(pid), signal.SIGKILL)
        except ProcessLookupError:
            return
        await process.wait()


class SafeSubprocessRunner:
    """Executes allowlisted CLI commands as argument arrays with strict timeout and redaction."""

    async def run(
        self,
        argv: list[str],
        working_dir: Path | str | None = None,
        timeout_seconds: int = 60,
        stdin_text: str | None = None,
        env_overrides: dict[str, str] | None = None,
    ) -> SubprocessResult:
        exec_argv = _prepare_platform_argv(argv)
        env = os.environ.copy()
        if env_overrides:
            env.update(env_overrides)

        cwd = str(Path(working_dir).resolve()) if working_dir else None
        preview_raw = subprocess.list2cmdline(argv) if sys.platform == "win32" else " ".join(argv)
        command_preview = redact_sensitive_text(preview_raw, env)

        kwargs: dict[str, object] = {
            "stdin": asyncio.subprocess.PIPE if stdin_text is not None else asyncio.subprocess.DEVNULL,
            "stdout": asyncio.subprocess.PIPE,
            "stderr": asyncio.subprocess.PIPE,
            "cwd": cwd,
            "env": env,
        }
        if sys.platform == "win32":
            kwargs["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW
        else:
            kwargs["start_new_session"] = True

        started = time.monotonic()
        process = await asyncio.create_subprocess_exec(*exec_argv, **kwargs)  # type: ignore[arg-type]

        timed_out = False
        stdin_bytes = stdin_text.encode("utf-8") if stdin_text is not None else None
        try:
            out_bytes, err_bytes = await asyncio.wait_for(
                process.communicate(input=stdin_bytes),
                timeout=max(1, timeout_seconds),
            )
        except TimeoutError:
            timed_out = True
            await _terminate_process_tree(process)
            out_bytes = b""
            err_bytes = f"Process timed out after {timeout_seconds}s and was terminated.".encode()

        duration_ms = int((time.monotonic() - started) * 1000)
        stdout = redact_sensitive_text(out_bytes.decode("utf-8", errors="replace"), env)
        stderr = redact_sensitive_text(err_bytes.decode("utf-8", errors="replace"), env)
        exit_code = process.returncode if process.returncode is not None else -1

        return SubprocessResult(
            exit_code=exit_code,
            stdout=stdout,
            stderr=stderr,
            duration_ms=duration_ms,
            timed_out=timed_out,
            command_preview=command_preview,
        )


subprocess_runner = SafeSubprocessRunner()
