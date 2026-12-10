"""End-to-end MVP acceptance & NFR verification suite (AC-03, AC-04, AC-11, NFR-01..03, NFR-07)."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path


def _create_provider_mock(tmp_path: Path, filename: str, tag: str) -> Path:
    script = tmp_path / f"{filename}.py"
    script.write_text(
        f"""import json, sys
args = sys.argv[1:]
if "--version" in args:
    print("{tag}-cli 1.0.0")
    sys.exit(0)
if "whoami" in args:
    print("Logged in as {tag}@local")
    sys.exit(0)
print(json.dumps({{"result": "{tag}_DONE", "args_count": len(args)}}))
""",
        encoding="utf-8",
    )
    if sys.platform == "win32":
        wrapper = tmp_path / f"{filename}.cmd"
        wrapper.write_text(f'@echo off\n"{sys.executable}" "{script}" %*\n', encoding="utf-8")
        return wrapper
    wrapper = tmp_path / f"{filename}.sh"
    wrapper.write_text(f'#!/usr/bin/env sh\n"{sys.executable}" "{script}" "$@"\n', encoding="utf-8")
    wrapper.chmod(0o755)
    return wrapper


def test_mvp_multi_provider_pipeline_and_nonblocking_responsiveness(client) -> None:
    test_client, headers, tmp_path = client
    ws = tmp_path / "ws"
    ws.mkdir()

    proj = test_client.post(
        "/api/v1/projects",
        headers=headers,
        json={"name": "MVP Acceptance", "description": "AC-03/04/11", "parent_dir": str(ws)},
    ).json()
    pid = proj["id"]
    root = Path(proj["root_path"])

    # Configure two distinct providers (AC-03): kiro override + generic custom CLI
    kiro_mock = _create_provider_mock(tmp_path, "mock_kiro", "KIRO")
    generic_mock = _create_provider_mock(tmp_path, "mock_generic", "GENERIC")

    p_kiro = test_client.put(
        f"/api/v1/projects/{pid}/providers/global-kiro",
        headers=headers,
        json={"scope": "project", "executable": str(kiro_mock), "permission_profile": "read-only"},
    ).json()
    p_generic = test_client.post(
        f"/api/v1/projects/{pid}/providers/custom",
        headers=headers,
        json={
            "scope": "project",
            "name": "Custom Mock",
            "executable": str(generic_mock),
            "permission_profile": "read-only",
            "args_template": ["{prompt}"],
        },
    ).json()

    # Create skill & large-log / env-check script (NFR-03, NFR-07)
    skill = test_client.post(
        f"/api/v1/projects/{pid}/skills",
        headers=headers,
        json={"name": "Plan Skill", "description": "Plans task", "template_id": "blank"},
    ).json()

    (root / "scripts" / "large_and_slow.py").write_text(
        "import os, time\n"
        "assert 'VSP_UNRELATED_HOST_SECRET' not in os.environ\n"
        "time.sleep(0.2)\n"
        "chunk = 'X' * 1024 + '\\n'\n"
        "for _ in range(600):\n"
        "    print(chunk, end='')\n",
        encoding="utf-8",
    )

    pipe = test_client.post(
        f"/api/v1/projects/{pid}/pipelines",
        headers=headers,
        json={"name": "Full MVP Flow", "description": "AC-03 + AC-04"},
    ).json()

    save_resp = test_client.put(
        f"/api/v1/projects/{pid}/pipelines/{pipe['id']}",
        headers=headers,
        json={
            "name": "Full MVP Flow",
            "description": "AC-03 + AC-04",
            "version": "1.0.0",
            "nodes": [
                {
                    "id": "n_skill",
                    "node_type": "skill",
                    "name": "Skill via Kiro",
                    "skill_id": skill["id"],
                    "provider_id": p_kiro["id"],
                    "config": {"default_input": "Analyze workspace"},
                },
                {
                    "id": "n_cond",
                    "node_type": "condition",
                    "name": "Check Exit",
                    "config": {"expression": "input.exit_code == 0"},
                },
                {
                    "id": "n_agent",
                    "node_type": "agent",
                    "name": "Agent via Generic",
                    "provider_id": p_generic["id"],
                    "config": {"prompt": "Summarize findings"},
                },
                {
                    "id": "n_script",
                    "node_type": "script",
                    "name": "Large Log Script",
                    "config": {"script_path": "scripts/large_and_slow.py"},
                },
                {
                    "id": "n_merge",
                    "node_type": "merge",
                    "name": "Merge Results",
                    "config": {"strategy": "wait_all"},
                },
                {
                    "id": "n_approve",
                    "node_type": "approval",
                    "name": "Release Gate",
                    "config": {"message": "Approve release?"},
                },
            ],
            "edges": [
                {"id": "e1", "source_node_id": "n_skill", "target_node_id": "n_cond"},
                {"id": "e2", "source_node_id": "n_cond", "target_node_id": "n_agent", "source_handle": "true"},
                {"id": "e3", "source_node_id": "n_cond", "target_node_id": "n_script", "source_handle": "true"},
                {"id": "e4", "source_node_id": "n_agent", "target_node_id": "n_merge"},
                {"id": "e5", "source_node_id": "n_script", "target_node_id": "n_merge"},
                {"id": "e6", "source_node_id": "n_merge", "target_node_id": "n_approve"},
            ],
        },
    )
    assert save_resp.status_code == 200
    assert save_resp.json()["validation"]["valid"] is True

    os.environ["VSP_UNRELATED_HOST_SECRET"] = "do-not-leak-to-script"
    try:
        ex = test_client.post(
            f"/api/v1/projects/{pid}/pipelines/{pipe['id']}/execute",
            headers=headers,
            json={},
        ).json()

        # Verify API stays responsive while execution runs (AC-11 / NFR-01)
        t0 = time.monotonic()
        health = test_client.get("/api/v1/health")
        assert health.status_code == 200
        assert (time.monotonic() - t0) < 1.0

        deadline = time.monotonic() + 20.0
        detail = ex
        while time.monotonic() < deadline:
            detail = test_client.get(
                f"/api/v1/projects/{pid}/executions/{ex['id']}", headers=headers
            ).json()
            if detail["status"] == "paused":
                break
            time.sleep(0.1)
        assert detail["status"] == "paused"

        # Approve and complete
        approvals = test_client.get(
            f"/api/v1/projects/{pid}/approvals", headers=headers, params={"status": "pending"}
        ).json()
        assert len(approvals) == 1
        test_client.post(
            f"/api/v1/projects/{pid}/approvals/{approvals[0]['id']}/decide",
            headers=headers,
            json={"decision": "approved", "comment": "Ship MVP"},
        )

        deadline = time.monotonic() + 15.0
        while time.monotonic() < deadline:
            detail = test_client.get(
                f"/api/v1/projects/{pid}/executions/{ex['id']}", headers=headers
            ).json()
            if detail["status"] == "succeeded":
                break
            time.sleep(0.1)
        assert detail["status"] == "succeeded"

        # Large log (> 512 KB) is persisted on disk and truncated safely in memory response (NFR-03)
        ne_script = next(ne for ne in detail["node_executions"] if ne["node_id"] == "n_script")
        logs = test_client.get(
            f"/api/v1/projects/{pid}/executions/{ex['id']}/nodes/{ne_script['id']}/logs",
            headers=headers,
        ).json()
        assert "showing last 500 KB" in logs["stdout"]
        assert Path(ne_script["stdout_path"]).stat().st_size > 600_000
    finally:
        os.environ.pop("VSP_UNRELATED_HOST_SECRET", None)


def test_engine_cold_start_under_five_seconds() -> None:
    """Measure sidecar cold start to VSP_ENGINE_READY (NFR-02)."""
    engine_dir = Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as td:
        started = time.monotonic()
        proc = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "app.main",
                "--host",
                "127.0.0.1",
                "--port",
                "0",
                "--token",
                "nfr02-token",
                "--data-dir",
                td,
            ],
            cwd=str(engine_dir),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        try:
            ready = None
            for _ in range(40):
                line = proc.stdout.readline() if proc.stdout else ""
                if line.startswith("VSP_ENGINE_READY "):
                    ready = json.loads(line.split(" ", 1)[1])
                    break
            elapsed = time.monotonic() - started
            assert ready is not None
            assert elapsed < 5.0, f"Engine cold start took {elapsed:.2f}s (> 5s)"
        finally:
            proc.terminate()
            proc.wait(timeout=10)
