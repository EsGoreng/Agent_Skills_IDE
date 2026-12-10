"""Tests for Project & Workspace Management (FR-01, FR-07, AC-01, AC-10)."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from app.core.config import EngineSettings
from app.database.session import reset_engine_cache
from app.main import create_app


def test_create_rename_settings_and_safe_delete(client) -> None:
    test_client, headers, tmp_path = client
    workspace_parent = tmp_path / "workspaces"
    workspace_parent.mkdir()

    create_resp = test_client.post(
        "/api/v1/projects",
        headers=headers,
        json={
            "name": "Alpha Agents",
            "description": "Multi-CLI test workspace",
            "parent_dir": str(workspace_parent),
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    project = create_resp.json()
    root = Path(project["root_path"])

    for rel in (
        ".vsp/config.yaml",
        ".vsp/database",
        ".vsp/cache",
        "skills",
        "pipelines",
        "scripts",
        "references",
        "workspace/executions",
        "README.md",
    ):
        assert (root / rel).exists(), f"Missing {rel}"

    rename_resp = test_client.patch(
        f"/api/v1/projects/{project['id']}/rename",
        headers=headers,
        json={"name": "Alpha Renamed"},
    )
    assert rename_resp.status_code == 200
    assert rename_resp.json()["name"] == "Alpha Renamed"
    assert "Alpha Renamed" in (root / ".vsp/config.yaml").read_text(encoding="utf-8")

    settings_resp = test_client.put(
        f"/api/v1/projects/{project['id']}/settings",
        headers=headers,
        json={
            "name": "Alpha Renamed",
            "description": "Updated config",
            "default_provider": "claude",
            "max_concurrency": 6,
        },
    )
    assert settings_resp.status_code == 200
    assert settings_resp.json()["max_concurrency"] == 6

    del_resp = test_client.delete(f"/api/v1/projects/{project['id']}", headers=headers)
    assert del_resp.status_code == 200
    assert del_resp.json() == {"deleted": True, "files_deleted": False}
    assert root.exists()


def test_portability_import_without_original_db_and_external_edit_detection(tmp_path: Path) -> None:
    workspace_parent = tmp_path / "workspaces"
    workspace_parent.mkdir()
    headers = {"Authorization": "Bearer portable-token"}

    reset_engine_cache()
    app1 = create_app(
        EngineSettings(session_token="portable-token", data_dir=tmp_path / "db1")
    )
    with TestClient(app1) as c1:
        p = c1.post(
            "/api/v1/projects",
            headers=headers,
            json={"name": "Portable", "description": "", "parent_dir": str(workspace_parent)},
        ).json()
        s = c1.post(
            f"/api/v1/projects/{p['id']}/skills",
            headers=headers,
            json={"name": "Summarizer", "description": "Summarizes docs", "template_id": "blank"},
        ).json()
        project_root = Path(p["root_path"])
        skill_file = Path(s["path"])

    # Simulate external script file and external edit to SKILL.md on disk
    (project_root / "scripts" / "helper.py").write_text("print('hi')\n", encoding="utf-8")
    skill_file.write_text(
        skill_file.read_text(encoding="utf-8").replace("Summarizes docs", "External edit docs"),
        encoding="utf-8",
    )

    # New machine / fresh SQLite database imports the existing project directory
    reset_engine_cache()
    app2 = create_app(
        EngineSettings(session_token="portable-token", data_dir=tmp_path / "db2")
    )
    with TestClient(app2) as c2:
        imp = c2.post(
            "/api/v1/projects/import",
            headers=headers,
            json={"root_path": str(project_root)},
        )
        assert imp.status_code == 200, imp.text
        body = imp.json()
        assert body["indexed_skills"] == 1
        assert "scripts/helper.py" in body["discovered_scripts"]
        assert len(body["security_warnings"]) >= 1

        skills = c2.get(f"/api/v1/projects/{body['project']['id']}/skills", headers=headers).json()
        assert len(skills) == 1
        assert skills[0]["description"] == "External edit docs"
    reset_engine_cache()
