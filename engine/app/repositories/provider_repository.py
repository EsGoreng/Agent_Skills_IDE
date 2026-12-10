"""Persistence for project provider overrides (SQLite) and global settings (JSON)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import EngineSettings, get_settings
from app.core.filesystem import atomic_write_text
from app.models import Provider


class ProviderRepository:
    def __init__(self, db: Session, settings: EngineSettings | None = None) -> None:
        self.db = db
        self.settings = settings or get_settings()

    def _global_file(self) -> Path:
        return self.settings.resolved_data_dir() / "providers.json"

    def load_global_configs(self) -> dict[str, dict[str, Any]]:
        path = self._global_file()
        if not path.exists():
            return {}
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {}
        if not isinstance(raw, dict):
            return {}
        return {str(k): v for k, v in raw.items() if isinstance(v, dict)}

    def save_global_configs(self, configs: dict[str, dict[str, Any]]) -> None:
        atomic_write_text(self._global_file(), json.dumps(configs, indent=2))

    def list_project_providers(self, project_id: str) -> list[Provider]:
        stmt = select(Provider).where(Provider.project_id == project_id).order_by(Provider.name.asc())
        return list(self.db.scalars(stmt).all())

    def get_project_provider(self, project_id: str, provider_id: str) -> Provider | None:
        stmt = select(Provider).where(Provider.id == provider_id, Provider.project_id == project_id)
        return self.db.scalar(stmt)

    def get_project_override_by_global_key(self, project_id: str, global_key: str) -> Provider | None:
        for row in self.list_project_providers(project_id):
            if isinstance(row.config, dict) and row.config.get("global_key") == global_key:
                return row
        return None

    def upsert_project_provider(
        self,
        project_id: str,
        name: str,
        executable: str,
        adapter_type: str,
        capabilities: dict[str, Any],
        config: dict[str, Any],
        enabled: bool,
        provider_id: str | None = None,
    ) -> Provider:
        existing = (
            self.get_project_provider(project_id, provider_id)
            if provider_id
            else None
        )
        if existing is None and isinstance(config.get("global_key"), str):
            existing = self.get_project_override_by_global_key(project_id, str(config["global_key"]))

        if existing is not None:
            existing.name = name
            existing.executable = executable
            existing.adapter_type = adapter_type
            existing.capabilities = capabilities
            existing.config = config
            existing.enabled = enabled
            self.db.flush()
            return existing

        row = Provider(
            project_id=project_id,
            name=name,
            executable=executable,
            adapter_type=adapter_type,
            capabilities=capabilities,
            config=config,
            enabled=enabled,
        )
        self.db.add(row)
        self.db.flush()
        return row

    def delete_project_provider(self, provider: Provider) -> None:
        self.db.delete(provider)
        self.db.flush()
