"""Pytest fixtures for isolated SQLite database and FastAPI TestClient."""

from __future__ import annotations

from collections.abc import Generator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import EngineSettings
from app.database.session import reset_engine_cache
from app.main import create_app


@pytest.fixture()
def client(tmp_path: Path) -> Generator[tuple[TestClient, dict[str, str], Path], None, None]:
    reset_engine_cache()
    data_dir = tmp_path / "app_data"
    token = "test-session-token-123"
    settings = EngineSettings(
        host="127.0.0.1",
        port=0,
        session_token=token,
        data_dir=data_dir,
    )
    app = create_app(settings)
    headers = {"Authorization": f"Bearer {token}"}
    with TestClient(app) as test_client:
        yield test_client, headers, tmp_path
    reset_engine_cache()
