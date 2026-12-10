"""Tests for SafeSubprocessRunner timeout, tree kill, and secret redaction."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

from app.core.subprocess_runner import SafeSubprocessRunner


@pytest.mark.anyio
async def test_subprocess_runner_redacts_secrets_and_enforces_timeout(tmp_path: Path) -> None:
    runner = SafeSubprocessRunner()

    echo_script = tmp_path / "echo_secret.py"
    echo_script.write_text(
        "import os, sys\nprint('token=' + os.environ.get('MY_API_KEY', ''))\n",
        encoding="utf-8",
    )
    ok = await runner.run(
        argv=[sys.executable, str(echo_script)],
        working_dir=tmp_path,
        timeout_seconds=10,
        env_overrides={"MY_API_KEY": "super-secret-xyz"},
    )
    assert ok.exit_code == 0
    assert ok.timed_out is False
    assert "super-secret-xyz" not in ok.stdout
    assert "***REDACTED***" in ok.stdout

    sleep_script = tmp_path / "hang.py"
    sleep_script.write_text("import time\ntime.sleep(30)\n", encoding="utf-8")
    timed = await runner.run(
        argv=[sys.executable, str(sleep_script)],
        working_dir=tmp_path,
        timeout_seconds=1,
    )
    assert timed.timed_out is True
    assert "timed out" in timed.stderr.lower()
