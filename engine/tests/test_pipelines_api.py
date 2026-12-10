"""Integration tests for Pipeline CRUD, YAML persistence, import/export, and portability."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from app.core.config import EngineSettings
from app.database.session import reset_engine_cache
from app.main import create_app


def test_pipeline_crud_validation_export_import_and_skill_delete_warning(client) -> None:
    test_client, headers, tmp_path = client
    ws = tmp_path / "ws"
    ws.mkdir()

    project = test_client.post(
        "/api/v1/projects",
        headers=headers,
        json={"name": "Flow Lab", "description": "Phase 3", "parent_dir": str(ws)},
    ).json()
    pid = project["id"]

    skill = test_client.post(
        f"/api/v1/projects/{pid}/skills",
        headers=headers,
        json={"name": "Draft Article", "description": "Writes draft", "template_id": "blank"},
    ).json()

    created = test_client.post(
        f"/api/v1/projects/{pid}/pipelines",
        headers=headers,
        json={"name": "Content Flow", "description": "Draft and review", "version": "0.1.0"},
    )
    assert created.status_code == 201, created.text
    pipe = created.json()
    assert Path(pipe["definition_path"]).exists()

    # Save nodes & edges atomically to YAML + SQLite
    save_resp = test_client.put(
        f"/api/v1/projects/{pid}/pipelines/{pipe['id']}",
        headers=headers,
        json={
            "name": "Content Flow",
            "description": "Draft and review",
            "version": "0.2.0",
            "nodes": [
                {
                    "id": "node-draft",
                    "node_type": "skill",
                    "name": "Draft Node",
                    "skill_id": skill["id"],
                    "provider_id": "global-kiro",
                    "position_x": 100,
                    "position_y": 120,
                    "config": {"timeout_seconds": 90, "retry_count": 1},
                },
                {
                    "id": "node-approve",
                    "node_type": "approval",
                    "name": "Editorial Sign-off",
                    "position_x": 420,
                    "position_y": 120,
                    "config": {"message": "Approve draft?"},
                },
            ],
            "edges": [
                {
                    "id": "edge-1",
                    "source_node_id": "node-draft",
                    "target_node_id": "node-approve",
                    "source_handle": "output",
                    "target_handle": "input",
                    "mapping": {"text": "text"},
                }
            ],
        },
    )
    assert save_resp.status_code == 200, save_resp.text
    saved = save_resp.json()
    assert saved["validation"]["valid"] is True
    assert len(saved["nodes"]) == 2
    assert saved["nodes"][0]["provider_id"] == "global-kiro"

    # Deleting referenced skill triggers pipeline warning (FR-02.4)
    del_probe = test_client.delete(
        f"/api/v1/projects/{pid}/skills/{skill['id']}",
        headers=headers,
    )
    assert del_probe.status_code == 200
    assert del_probe.json()["deleted"] is False
    assert "Content Flow" in del_probe.json()["referenced_by_pipelines"]

    # Export YAML & JSON (FR-03.10)
    exp_json = test_client.get(
        f"/api/v1/projects/{pid}/pipelines/{pipe['id']}/export",
        headers=headers,
        params={"format": "json"},
    )
    assert exp_json.status_code == 200
    json_content = exp_json.json()["content"]

    imp = test_client.post(
        f"/api/v1/projects/{pid}/pipelines/import",
        headers=headers,
        json={"format": "json", "content": json_content, "slug": "cloned-flow"},
    )
    assert imp.status_code == 201, imp.text
    assert len(imp.json()["nodes"]) == 2
    assert len(imp.json()["edges"]) == 1

    # Portability: re-import project into fresh DB restores pipeline nodes & edges (AC-10)
    project_root = project["root_path"]
    reset_engine_cache()
    app2 = create_app(EngineSettings(session_token="test-session-token-123", data_dir=tmp_path / "db2"))
    with TestClient(app2) as c2:
        reimp = c2.post(
            "/api/v1/projects/import",
            headers=headers,
            json={"root_path": project_root},
        )
        assert reimp.status_code == 200
        pipes = c2.get(f"/api/v1/projects/{reimp.json()['project']['id']}/pipelines", headers=headers).json()
        assert len(pipes) == 2
        assert pipes[0]["node_count"] == 2
        assert pipes[0]["edge_count"] == 1
    reset_engine_cache()
