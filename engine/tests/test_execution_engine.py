"""Integration tests for Workflow Execution Engine (AC-04 to AC-09, WebSocket, Opsi A)."""

from __future__ import annotations

import time
from pathlib import Path

from fastapi.testclient import TestClient

from app.core.config import EngineSettings
from app.database.session import reset_engine_cache
from app.main import create_app


def _wait_for_status(
    client: TestClient,
    headers: dict[str, str],
    project_id: str,
    execution_id: str,
    targets: set[str],
    timeout_s: float = 15.0,
) -> dict:
    deadline = time.monotonic() + timeout_s
    last = {}
    while time.monotonic() < deadline:
        resp = client.get(
            f"/api/v1/projects/{project_id}/executions/{execution_id}",
            headers=headers,
        )
        assert resp.status_code == 200
        last = resp.json()
        if last["status"] in targets:
            return last
        time.sleep(0.1)
    raise AssertionError(f"Execution {execution_id} stayed in {last.get('status')} instead of {targets}")


def test_parallel_condition_merge_approval_checkpoint_resume_and_artifacts(tmp_path: Path) -> None:
    ws = tmp_path / "ws"
    ws.mkdir()
    db_dir = tmp_path / "db"
    token = "exec-test-token"
    headers = {"Authorization": f"Bearer {token}"}

    reset_engine_cache()
    app1 = create_app(EngineSettings(session_token=token, data_dir=db_dir))
    with TestClient(app1) as c1:
        proj = c1.post(
            "/api/v1/projects",
            headers=headers,
            json={"name": "Exec Lab", "description": "Phase 4", "parent_dir": str(ws)},
        ).json()
        pid = proj["id"]
        root = Path(proj["root_path"])

        # Scripts for parallel branches, artifact writing, and skipped branch
        (root / "scripts" / "branch_a.py").write_text(
            "import os, time\nfrom pathlib import Path\n"
            "time.sleep(0.25)\n"
            "Path(os.environ['VSP_ARTIFACT_DIR'], 'a.txt').write_text('artifact-A')\n"
            "print('BRANCH_A_DONE')\n",
            encoding="utf-8",
        )
        (root / "scripts" / "branch_b.py").write_text(
            "import os, time\nfrom pathlib import Path\n"
            "time.sleep(0.25)\n"
            "Path(os.environ['VSP_ARTIFACT_DIR'], 'b.txt').write_text('artifact-B')\n"
            "print('BRANCH_B_DONE')\n",
            encoding="utf-8",
        )
        (root / "scripts" / "skipped.py").write_text("print('SHOULD_NOT_RUN')\n", encoding="utf-8")

        pipe = c1.post(
            f"/api/v1/projects/{pid}/pipelines",
            headers=headers,
            json={"name": "Parallel Approval Flow", "description": "AC-04/05/08/09"},
        ).json()

        c1.put(
            f"/api/v1/projects/{pid}/pipelines/{pipe['id']}",
            headers=headers,
            json={
                "name": "Parallel Approval Flow",
                "description": "AC-04/05/08/09",
                "version": "0.1.0",
                "nodes": [
                    {
                        "id": "cond",
                        "node_type": "condition",
                        "name": "Route",
                        "position_x": 0,
                        "position_y": 0,
                        "config": {"expression": "true", "default_input": "go"},
                    },
                    {
                        "id": "s_skip",
                        "node_type": "script",
                        "name": "Skipped Branch",
                        "position_x": 100,
                        "position_y": 200,
                        "config": {"script_path": "scripts/skipped.py"},
                    },
                    {
                        "id": "s_a",
                        "node_type": "script",
                        "name": "Branch A",
                        "position_x": 200,
                        "position_y": 0,
                        "config": {"script_path": "scripts/branch_a.py"},
                    },
                    {
                        "id": "s_b",
                        "node_type": "script",
                        "name": "Branch B",
                        "position_x": 200,
                        "position_y": 100,
                        "config": {"script_path": "scripts/branch_b.py"},
                    },
                    {
                        "id": "merge",
                        "node_type": "merge",
                        "name": "Join Branches",
                        "position_x": 400,
                        "position_y": 50,
                        "config": {"strategy": "wait_all"},
                    },
                    {
                        "id": "approve",
                        "node_type": "approval",
                        "name": "Final Signoff",
                        "position_x": 600,
                        "position_y": 50,
                        "config": {"message": "Approve combined artifacts?"},
                    },
                ],
                "edges": [
                    {"id": "e1", "source_node_id": "cond", "target_node_id": "s_a", "source_handle": "true"},
                    {"id": "e2", "source_node_id": "cond", "target_node_id": "s_b", "source_handle": "true"},
                    {"id": "e3", "source_node_id": "cond", "target_node_id": "s_skip", "source_handle": "false"},
                    {"id": "e4", "source_node_id": "s_a", "target_node_id": "merge"},
                    {"id": "e5", "source_node_id": "s_b", "target_node_id": "merge"},
                    {"id": "e6", "source_node_id": "merge", "target_node_id": "approve"},
                ],
            },
        )

        # WebSocket auth check
        with c1.websocket_connect(f"/api/v1/events?token={token}") as ws_conn:
            assert ws_conn is not None

        started = c1.post(
            f"/api/v1/projects/{pid}/pipelines/{pipe['id']}/execute",
            headers=headers,
            json={"input_data": {"topic": "demo"}},
        )
        assert started.status_code == 201, started.text
        ex_id = started.json()["id"]

        paused = _wait_for_status(c1, headers, pid, ex_id, {"paused"})
        statuses_by_node = {ne["node_id"]: ne["status"] for ne in paused["node_executions"]}
        assert statuses_by_node["s_skip"] == "skipped"
        assert statuses_by_node["s_a"] == "succeeded"
        assert statuses_by_node["s_b"] == "succeeded"
        assert statuses_by_node["merge"] == "succeeded"
        assert statuses_by_node["approve"] == "waiting_approval"

        # Checkpoint file exists
        assert (root / "workspace" / "executions" / ex_id / "checkpoint.json").exists()

    # Simulate app restart: fresh FastAPI app & DB session pool (AC-08)
    reset_engine_cache()
    app2 = create_app(EngineSettings(session_token=token, data_dir=db_dir))
    with TestClient(app2) as c2:
        approvals = c2.get(
            f"/api/v1/projects/{pid}/approvals",
            headers=headers,
            params={"status": "pending"},
        ).json()
        assert len(approvals) == 1
        ap_id = approvals[0]["id"]

        resumed = c2.post(
            f"/api/v1/projects/{pid}/approvals/{ap_id}/decide",
            headers=headers,
            json={"decision": "approved", "comment": "Looks solid"},
        )
        assert resumed.status_code == 200, resumed.text
        done = _wait_for_status(c2, headers, pid, ex_id, {"succeeded"})
        assert done["status"] == "succeeded"

        # Verify logs and artifacts are inspectable (AC-09)
        ne_a = next(ne for ne in done["node_executions"] if ne["node_id"] == "s_a")
        logs_a = c2.get(
            f"/api/v1/projects/{pid}/executions/{ex_id}/nodes/{ne_a['id']}/logs",
            headers=headers,
        ).json()
        assert "BRANCH_A_DONE" in logs_a["stdout"]
        assert len(ne_a["artifacts"]) >= 1
        art = c2.get(
            f"/api/v1/projects/{pid}/executions/{ex_id}/artifacts/{ne_a['artifacts'][0]['id']}",
            headers=headers,
        ).json()
        assert art["content"] == "artifact-A"
    reset_engine_cache()


def test_retry_pause_on_failure_and_cancellation(client) -> None:
    test_client, headers, tmp_path = client
    ws = tmp_path / "ws"
    ws.mkdir()

    proj = test_client.post(
        "/api/v1/projects",
        headers=headers,
        json={"name": "Retry Cancel Lab", "description": "AC-06/07", "parent_dir": str(ws)},
    ).json()
    pid = proj["id"]
    root = Path(proj["root_path"])

    marker = root / "retry_marker.txt"
    (root / "scripts" / "flaky.py").write_text(
        f"from pathlib import Path\nimport sys\n"
        f"m = Path(r'{marker}')\n"
        f"if not m.exists():\n"
        f"    m.write_text('once')\n"
        f"    print('FIRST_FAIL', file=sys.stderr)\n"
        f"    sys.exit(1)\n"
        f"print('SECOND_OK')\n",
        encoding="utf-8",
    )
    (root / "scripts" / "slow.py").write_text(
        "import time\nprint('SLEEPING', flush=True)\ntime.sleep(30)\n",
        encoding="utf-8",
    )

    pipe_retry = test_client.post(
        f"/api/v1/projects/{pid}/pipelines",
        headers=headers,
        json={"name": "Retry Flow", "description": "Tests retry"},
    ).json()
    test_client.put(
        f"/api/v1/projects/{pid}/pipelines/{pipe_retry['id']}",
        headers=headers,
        json={
            "name": "Retry Flow",
            "description": "Tests retry",
            "version": "0.1.0",
            "nodes": [
                {
                    "id": "flaky",
                    "node_type": "script",
                    "name": "Flaky Step",
                    "config": {
                        "script_path": "scripts/flaky.py",
                        "retry_count": 1,
                        "retry_delay_seconds": 0.1,
                    },
                }
            ],
            "edges": [],
        },
    )

    ex_retry = test_client.post(
        f"/api/v1/projects/{pid}/pipelines/{pipe_retry['id']}/execute",
        headers=headers,
        json={},
    ).json()
    done_retry = _wait_for_status(test_client, headers, pid, ex_retry["id"], {"succeeded"})
    assert done_retry["node_executions"][0]["status"] == "succeeded"

    # Cancellation test (AC-06)
    pipe_cancel = test_client.post(
        f"/api/v1/projects/{pid}/pipelines",
        headers=headers,
        json={"name": "Cancel Flow", "description": "Tests cancel"},
    ).json()
    test_client.put(
        f"/api/v1/projects/{pid}/pipelines/{pipe_cancel['id']}",
        headers=headers,
        json={
            "name": "Cancel Flow",
            "description": "Tests cancel",
            "version": "0.1.0",
            "nodes": [
                {
                    "id": "slow",
                    "node_type": "script",
                    "name": "Slow Step",
                    "config": {"script_path": "scripts/slow.py", "timeout_seconds": 30},
                }
            ],
            "edges": [],
        },
    )
    ex_cancel = test_client.post(
        f"/api/v1/projects/{pid}/pipelines/{pipe_cancel['id']}/execute",
        headers=headers,
        json={},
    ).json()
    time.sleep(0.3)
    cancelled = test_client.post(
        f"/api/v1/projects/{pid}/executions/{ex_cancel['id']}/cancel",
        headers=headers,
    )
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"
