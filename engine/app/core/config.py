"""Application configuration for the local VSP workflow engine."""

from __future__ import annotations

import os
import sys
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def default_app_data_dir() -> Path:
    """Return the OS-appropriate local application data directory."""
    if sys.platform == "win32":
        base = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
        return base / "VSP"
    xdg_data = os.environ.get("XDG_DATA_HOME")
    if xdg_data:
        return Path(xdg_data) / "vsp"
    return Path.home() / ".local" / "share" / "vsp"


class EngineSettings(BaseSettings):
    """Runtime settings for the local FastAPI engine."""

    model_config = SettingsConfigDict(env_prefix="VSP_", extra="ignore")

    host: str = Field(default="127.0.0.1")
    port: int = Field(default=0)
    session_token: str = Field(default="vsp-dev-token")
    data_dir: Path = Field(default_factory=default_app_data_dir)
    database_url: str | None = Field(default=None)
    allowed_origins: list[str] = Field(
        default_factory=lambda: [
            "tauri://localhost",
            "http://tauri.localhost",
            "https://tauri.localhost",
            "http://localhost:3000",
            "http://127.0.0.1:3000",
        ]
    )

    def resolved_data_dir(self) -> Path:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        return self.data_dir

    def resolved_database_url(self) -> str:
        if self.database_url:
            return self.database_url
        db_path = self.resolved_data_dir() / "vsp.db"
        return f"sqlite:///{db_path.as_posix()}"


_runtime_settings: EngineSettings | None = None


def get_settings() -> EngineSettings:
    global _runtime_settings
    if _runtime_settings is None:
        _runtime_settings = EngineSettings()
    return _runtime_settings


def configure_settings(settings: EngineSettings) -> EngineSettings:
    global _runtime_settings
    _runtime_settings = settings
    return _runtime_settings
