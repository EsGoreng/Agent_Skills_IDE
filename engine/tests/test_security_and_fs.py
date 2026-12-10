"""Tests for local API token auth, strict CORS, path traversal guard, and atomic write."""

from __future__ import annotations

from pathlib import Path

import pytest

from app.core.filesystem import PathTraversalError, atomic_write_text, resolve_within_root
from app.core.security import redact_sensitive_text


def test_auth_required_on_protected_routes(client) -> None:
    test_client, headers, _ = client

    health = test_client.get("/api/v1/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    unauth = test_client.get("/api/v1/projects")
    assert unauth.status_code == 401

    wrong = test_client.get("/api/v1/projects", headers={"Authorization": "Bearer wrong"})
    assert wrong.status_code == 401

    ok = test_client.get("/api/v1/projects", headers=headers)
    assert ok.status_code == 200
    assert ok.json() == []


def test_cors_blocks_unknown_origin(client) -> None:
    test_client, _, _ = client
    resp = test_client.options(
        "/api/v1/projects",
        headers={
            "Origin": "https://evil.example.com",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert "access-control-allow-origin" not in resp.headers


def test_path_traversal_blocked(tmp_path: Path) -> None:
    root = tmp_path / "project"
    root.mkdir()
    inside = resolve_within_root(root, "skills/demo/SKILL.md")
    assert inside == (root / "skills" / "demo" / "SKILL.md").resolve()

    with pytest.raises(PathTraversalError):
        resolve_within_root(root, "../../etc/passwd")


def test_atomic_write_and_redaction(tmp_path: Path) -> None:
    target = tmp_path / "nested" / "SKILL.md"
    atomic_write_text(target, "hello\nworld\n")
    assert target.read_text(encoding="utf-8") == "hello\nworld\n"

    masked = redact_sensitive_text(
        "Connecting with sk-secret-value-99",
        {"ANTHROPIC_API_KEY": "sk-secret-value-99", "PATH": "/usr/bin"},
    )
    assert "sk-secret-value-99" not in masked
    assert "***REDACTED***" in masked
