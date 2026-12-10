"""Tests for Skill Management API (FR-02.1 to FR-02.8)."""

from __future__ import annotations

from pathlib import Path


def test_skill_crud_search_import_and_pipeline_reference_warning(client) -> None:
    test_client, headers, tmp_path = client
    parent = tmp_path / "ws"
    parent.mkdir()

    project = test_client.post(
        "/api/v1/projects",
        headers=headers,
        json={"name": "Skill Lab", "description": "Test", "parent_dir": str(parent)},
    ).json()
    pid = project["id"]

    templates = test_client.get("/api/v1/skills/templates", headers=headers)
    assert templates.status_code == 200
    assert len(templates.json()) >= 3

    created = test_client.post(
        f"/api/v1/projects/{pid}/skills",
        headers=headers,
        json={
            "name": "Code Reviewer",
            "description": "Inspects Python diffs.",
            "version": "0.2.0",
            "template_id": "code-review",
        },
    )
    assert created.status_code == 201, created.text
    skill = created.json()
    sid = skill["id"]
    assert skill["validation"]["valid"] is True

    # Search by body text
    search_resp = test_client.get(
        f"/api/v1/projects/{pid}/skills",
        headers=headers,
        params={"q": "prioritized review checklist"},
    )
    assert search_resp.status_code == 200
    assert len(search_resp.json()) == 1

    # Update with malformed frontmatter must succeed and keep raw text intact
    broken_md = "---\nname: [broken\n---\n\n## Role\nStill here\n"
    updated = test_client.put(
        f"/api/v1/projects/{pid}/skills/{sid}",
        headers=headers,
        json={"raw_markdown": broken_md},
    )
    assert updated.status_code == 200
    assert updated.json()["parse_status"] == "invalid_frontmatter"
    assert updated.json()["raw_markdown"] == broken_md
    assert updated.json()["validation"]["valid"] is False

    # Pipeline YAML referencing this skill triggers warning on delete
    pipe_path = Path(project["root_path"]) / "pipelines" / "review.yaml"
    pipe_path.write_text(
        f"name: Review Flow\nnodes:\n  - id: n1\n    type: skill\n    skill_id: {sid}\n",
        encoding="utf-8",
    )
    del_warn = test_client.delete(f"/api/v1/projects/{pid}/skills/{sid}", headers=headers)
    assert del_warn.status_code == 200
    assert del_warn.json()["deleted"] is False
    assert "Review Flow" in del_warn.json()["referenced_by_pipelines"]

    del_force = test_client.delete(
        f"/api/v1/projects/{pid}/skills/{sid}",
        headers=headers,
        params={"force": True},
    )
    assert del_force.status_code == 200
    assert del_force.json()["deleted"] is True

    # Import external skill folder with security review preview
    ext_dir = tmp_path / "external_skill"
    ext_dir.mkdir()
    (ext_dir / "SKILL.md").write_text(
        "---\nname: Imported Skill\ndescription: From outside\nversion: 1.0.0\n---\n\n## Role\nExternal role.\n",
        encoding="utf-8",
    )
    (ext_dir / "notes.txt").write_text("extra", encoding="utf-8")

    preview = test_client.post(
        f"/api/v1/projects/{pid}/skills/import/preview",
        headers=headers,
        json={"source_path": str(ext_dir)},
    )
    assert preview.status_code == 200
    assert preview.json()["extra_files"] == ["notes.txt"]

    imported = test_client.post(
        f"/api/v1/projects/{pid}/skills/import",
        headers=headers,
        json={"source_path": str(ext_dir), "confirmed_review": True},
    )
    assert imported.status_code == 201
    assert imported.json()["name"] == "Imported Skill"
