"""Integration tests for CLI Provider Management (FR-04) and Skill Testing (FR-02.9)."""

from __future__ import annotations

import sys
from pathlib import Path


def _create_mock_cli_wrapper(tmp_path: Path) -> Path:
    script = tmp_path / "mock_cli.py"
    script.write_text(
        """import json
import sys

args = sys.argv[1:]
if args == ["--version"]:
    print("mock-cli 2.1.0")
    sys.exit(0)
if args == ["auth", "status"]:
    print("Authenticated as mock@local")
    sys.exit(0)

if "-p" in args:
    prompt = args[args.index("-p") + 1]
elif not args:
    prompt = sys.stdin.read()
else:
    prompt = args[-1]
print(json.dumps({"result": f"MOCK_OUTPUT::{prompt[:80]}"}))
""",
        encoding="utf-8",
    )

    if sys.platform == "win32":
        wrapper = tmp_path / "mock_cli.cmd"
        wrapper.write_text(f'@echo off\n"{sys.executable}" "{script}" %*\n', encoding="utf-8")
        return wrapper

    wrapper = tmp_path / "mock_cli.sh"
    wrapper.write_text(f'#!/usr/bin/env sh\n"{sys.executable}" "{script}" "$@"\n', encoding="utf-8")
    wrapper.chmod(0o755)
    return wrapper


def test_provider_crud_detect_test_logs_and_isolated_skill_test(client) -> None:
    test_client, headers, tmp_path = client
    ws_parent = tmp_path / "ws"
    ws_parent.mkdir()

    project = test_client.post(
        "/api/v1/projects",
        headers=headers,
        json={"name": "Provider Lab", "description": "Phase 2", "parent_dir": str(ws_parent)},
    ).json()
    pid = project["id"]

    # List initial built-in providers
    listed = test_client.get(f"/api/v1/projects/{pid}/providers", headers=headers)
    assert listed.status_code == 200
    types = {p["adapter_type"] for p in listed.json()}
    assert {"claude", "gemini", "kiro", "antigravity"}.issubset(types)

    # Detect endpoint runs cleanly
    detected = test_client.post(f"/api/v1/projects/{pid}/providers/detect", headers=headers)
    assert detected.status_code == 200
    assert len(detected.json()) >= 4

    # Override global Claude entry for this project with mock CLI
    mock_cli = _create_mock_cli_wrapper(tmp_path)
    updated = test_client.put(
        f"/api/v1/projects/{pid}/providers/global-claude",
        headers=headers,
        json={
            "scope": "project",
            "executable": str(mock_cli),
            "permission_profile": "read-only",
            "timeout_seconds": 30,
        },
    )
    assert updated.status_code == 200, updated.text
    prov = updated.json()
    assert prov["scope"] == "project_override"
    assert prov["status"]["installed"] is True

    # Check version and auth via mock CLI
    checked = test_client.post(
        f"/api/v1/projects/{pid}/providers/{prov['id']}/check",
        headers=headers,
    )
    assert checked.status_code == 200
    assert checked.json()["status"]["version"] == "mock-cli 2.1.0"
    assert checked.json()["status"]["authenticated"] is True

    # Test provider (FR-04.9)
    test_resp = test_client.post(
        f"/api/v1/projects/{pid}/providers/{prov['id']}/test",
        headers=headers,
        json={"prompt": "Hello Provider", "permission_profile": "read-only"},
    )
    assert test_resp.status_code == 200, test_resp.text
    test_body = test_resp.json()
    assert test_body["success"] is True
    assert "MOCK_OUTPUT::Hello Provider" in test_body["parsed_text"]

    # Create a custom Generic CLI provider (use stdin)
    custom = test_client.post(
        f"/api/v1/projects/{pid}/providers/custom",
        headers=headers,
        json={
            "scope": "project",
            "name": "Local Mock Generic",
            "executable": str(mock_cli),
            "permission_profile": "read-only",
            "args_template": [],
            "use_stdin": True,
        },
    )
    assert custom.status_code == 201, custom.text
    custom_id = custom.json()["id"]

    # Create a skill and test it via the custom provider (FR-02.9)
    skill = test_client.post(
        f"/api/v1/projects/{pid}/skills",
        headers=headers,
        json={
            "name": "Log Summarizer",
            "description": "Summarizes log errors",
            "template_id": "blank",
        },
    ).json()

    skill_test = test_client.post(
        f"/api/v1/projects/{pid}/skills/{skill['id']}/test",
        headers=headers,
        json={
            "provider_id": custom_id,
            "user_input": "Check line 42 NullError",
            "permission_profile": "read-only",
        },
    )
    assert skill_test.status_code == 200, skill_test.text
    st_body = skill_test.json()
    assert st_body["success"] is True
    assert st_body["permission_profile"] == "read-only"
    assert "MOCK_OUTPUT::" in st_body["parsed_text"]

    # View execution logs (FR-04.10)
    logs = test_client.get(
        f"/api/v1/projects/{pid}/providers/{prov['id']}/logs",
        headers=headers,
        params={"all_providers": True},
    )
    assert logs.status_code == 200
    assert len(logs.json()) >= 2
    kinds = {entry["kind"] for entry in logs.json()}
    assert {"provider_test", "skill_test"}.issubset(kinds)

    # Update Antigravity model and effort, then clear back to CLI default (null)
    agy_updated = test_client.put(
        f"/api/v1/projects/{pid}/providers/global-antigravity",
        headers=headers,
        json={
            "scope": "project",
            "model": "gemini-4-neon-high",
            "effort": "xhigh",
        },
    )
    assert agy_updated.status_code == 200, agy_updated.text
    assert agy_updated.json()["model"] == "gemini-4-neon-high"
    assert agy_updated.json()["effort"] == "xhigh"

    agy_cleared = test_client.put(
        f"/api/v1/projects/{pid}/providers/global-antigravity",
        headers=headers,
        json={
            "scope": "project",
            "model": None,
            "effort": None,
        },
    )
    assert agy_cleared.status_code == 200, agy_cleared.text
    assert agy_cleared.json()["model"] is None
    assert agy_cleared.json()["effort"] is None
