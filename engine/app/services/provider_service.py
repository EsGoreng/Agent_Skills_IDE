"""CLI Provider management, detection, execution logs, and isolated skill testing."""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.adapters.base import (
    BaseProviderAdapter,
    ExecutionRequest,
    PermissionProfile,
)
from app.adapters.registry import adapter_registry
from app.core.config import EngineSettings, get_settings
from app.core.filesystem import PathTraversalError, atomic_write_text, resolve_within_root
from app.core.subprocess_runner import SafeSubprocessRunner, subprocess_runner
from app.models import Project, Provider
from app.repositories.project_repository import ProjectRepository
from app.repositories.provider_repository import ProviderRepository
from app.repositories.skill_repository import SkillRepository
from app.schemas import (
    ProviderCapabilitiesSchema,
    ProviderCreateCustomRequest,
    ProviderLogEntry,
    ProviderResponse,
    ProviderStatusSchema,
    ProviderTestRequest,
    ProviderTestResponse,
    ProviderUpdateRequest,
    SkillTestRequest,
    SkillTestResponse,
)
from app.skills.parser import parse_skill_markdown
from app.skills.validator import validate_skill_document


def _utc_iso() -> str:
    return datetime.now(UTC).isoformat()


def _parse_dt(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        return datetime.fromisoformat(value)
    except ValueError:
        return None


class ProviderService:
    def __init__(
        self,
        db: Session,
        runner: SafeSubprocessRunner | None = None,
        settings: EngineSettings | None = None,
    ) -> None:
        self.db = db
        self.settings = settings or get_settings()
        self.runner = runner or subprocess_runner
        self.projects = ProjectRepository(db)
        self.providers = ProviderRepository(db, self.settings)
        self.skills = SkillRepository(db)

    def _require_project(self, project_id: str) -> Project:
        project = self.projects.get(project_id)
        if not project:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
        return project

    def _logs_dir(self, project_id: str) -> Path:
        path = self.settings.resolved_data_dir() / "logs" / "providers" / project_id
        path.mkdir(parents=True, exist_ok=True)
        return path

    def _ensure_builtin_globals(self) -> dict[str, dict[str, Any]]:
        configs = self.providers.load_global_configs()
        changed = False
        for adapter in adapter_registry.builtin_non_generic():
            key = f"global-{adapter.adapter_type}"
            if key not in configs:
                configs[key] = {
                    "global_key": key,
                    "name": adapter.display_name,
                    "adapter_type": adapter.adapter_type,
                    "executable": "",
                    "enabled": True,
                    "permission_profile": "read-only",
                    "timeout_seconds": 120,
                    "working_dir": None,
                    "default_args": [],
                    "model": None,
                    "effort": None,
                    "args_template": [],
                    "use_stdin": False,
                    "status": {},
                }
                changed = True
        if changed:
            self.providers.save_global_configs(configs)
        return configs

    def _adapter_for(self, adapter_type: str) -> BaseProviderAdapter:
        try:
            return adapter_registry.get(adapter_type)
        except KeyError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            ) from exc

    def _build_response(
        self,
        *,
        provider_id: str,
        global_key: str,
        name: str,
        adapter_type: str,
        executable: str,
        enabled: bool,
        scope: str,
        config: dict[str, Any],
    ) -> ProviderResponse:
        adapter = self._adapter_for(adapter_type)
        caps = adapter.capabilities()
        status_raw = config.get("status") if isinstance(config.get("status"), dict) else {}
        detection = adapter.detect(executable or None)
        installed = bool(status_raw.get("installed", detection.installed))
        exec_path = status_raw.get("executable_path") or detection.executable_path
        source = status_raw.get("source") or detection.source

        return ProviderResponse(
            id=provider_id,
            global_key=global_key,
            name=name,
            adapter_type=adapter_type,
            executable=executable,
            enabled=enabled,
            optional=adapter.optional,
            scope=scope,  # type: ignore[arg-type]
            permission_profile=config.get("permission_profile", "read-only"),
            timeout_seconds=int(config.get("timeout_seconds") or 120),
            working_dir=config.get("working_dir"),
            default_args=list(config.get("default_args") or []),
            model=config.get("model"),
            effort=config.get("effort"),
            args_template=list(config.get("args_template") or []),
            use_stdin=bool(config.get("use_stdin", False)),
            capabilities=ProviderCapabilitiesSchema(**caps.to_dict()),
            status=ProviderStatusSchema(
                installed=installed,
                executable_path=exec_path,
                source=source,
                version=status_raw.get("version"),
                auth_supported=bool(status_raw.get("auth_supported", caps.auth_check)),
                authenticated=status_raw.get("authenticated"),
                auth_details=str(status_raw.get("auth_details") or ""),
                checked_at=_parse_dt(status_raw.get("checked_at")),
            ),
        )

    def list_providers(self, project_id: str) -> list[ProviderResponse]:
        self._require_project(project_id)
        globals_map = self._ensure_builtin_globals()
        project_rows = self.providers.list_project_providers(project_id)

        overrides_by_key: dict[str, Provider] = {}
        custom_rows: list[Provider] = []
        for row in project_rows:
            gkey = row.config.get("global_key") if isinstance(row.config, dict) else None
            if isinstance(gkey, str) and gkey in globals_map:
                overrides_by_key[gkey] = row
            else:
                custom_rows.append(row)

        results: list[ProviderResponse] = []
        for gkey, gcfg in globals_map.items():
            override = overrides_by_key.get(gkey)
            if override is not None:
                results.append(
                    self._build_response(
                        provider_id=override.id,
                        global_key=gkey,
                        name=override.name,
                        adapter_type=override.adapter_type,
                        executable=override.executable,
                        enabled=override.enabled,
                        scope="project_override",
                        config=override.config,
                    )
                )
            else:
                results.append(
                    self._build_response(
                        provider_id=gkey,
                        global_key=gkey,
                        name=str(gcfg.get("name") or gkey),
                        adapter_type=str(gcfg["adapter_type"]),
                        executable=str(gcfg.get("executable") or ""),
                        enabled=bool(gcfg.get("enabled", True)),
                        scope="global",
                        config=gcfg,
                    )
                )

        for row in custom_rows:
            results.append(
                self._build_response(
                    provider_id=row.id,
                    global_key=str(row.config.get("global_key") or row.id),
                    name=row.name,
                    adapter_type=row.adapter_type,
                    executable=row.executable,
                    enabled=row.enabled,
                    scope="project_custom",
                    config=row.config,
                )
            )
        return results

    def _resolve_provider_entry(
        self, project_id: str, provider_id: str
    ) -> tuple[str, dict[str, Any], Provider | None]:
        """Return (record_kind, dict_data, optional_orm_row)."""
        row = self.providers.get_project_provider(project_id, provider_id)
        if row is not None:
            return "project", {
                "id": row.id,
                "global_key": (row.config or {}).get("global_key") or row.id,
                "name": row.name,
                "adapter_type": row.adapter_type,
                "executable": row.executable,
                "enabled": row.enabled,
                "config": dict(row.config or {}),
            }, row

        globals_map = self._ensure_builtin_globals()
        if provider_id in globals_map:
            override = self.providers.get_project_override_by_global_key(project_id, provider_id)
            if override is not None:
                return "project", {
                    "id": override.id,
                    "global_key": provider_id,
                    "name": override.name,
                    "adapter_type": override.adapter_type,
                    "executable": override.executable,
                    "enabled": override.enabled,
                    "config": dict(override.config or {}),
                }, override
            gcfg = dict(globals_map[provider_id])
            return "global", {
                "id": provider_id,
                "global_key": provider_id,
                "name": str(gcfg.get("name") or provider_id),
                "adapter_type": str(gcfg["adapter_type"]),
                "executable": str(gcfg.get("executable") or ""),
                "enabled": bool(gcfg.get("enabled", True)),
                "config": gcfg,
            }, None

        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider not found.")

    async def _probe_adapter_status(
        self, adapter: BaseProviderAdapter, executable_hint: str | None
    ) -> dict[str, Any]:
        detection = adapter.detect(executable_hint or None)
        if not detection.installed or not detection.executable_path:
            return {
                "installed": False,
                "executable_path": None,
                "source": "missing",
                "version": None,
                "auth_supported": adapter.capabilities().auth_check,
                "authenticated": None,
                "auth_details": "Executable not found on PATH or common locations.",
                "checked_at": _utc_iso(),
            }

        version = await adapter.get_version(detection.executable_path, self.runner)
        auth = await adapter.check_auth(detection.executable_path, self.runner)
        return {
            "installed": True,
            "executable_path": detection.executable_path,
            "source": detection.source,
            "version": version,
            "auth_supported": auth.supported,
            "authenticated": auth.authenticated,
            "auth_details": auth.details,
            "checked_at": _utc_iso(),
        }

    async def detect_all_providers(self, project_id: str) -> list[ProviderResponse]:
        self._require_project(project_id)
        globals_map = self._ensure_builtin_globals()
        for gkey, gcfg in globals_map.items():
            adapter = self._adapter_for(str(gcfg["adapter_type"]))
            status_dict = await self._probe_adapter_status(adapter, gcfg.get("executable"))
            gcfg["status"] = status_dict
            if not gcfg.get("executable") and status_dict.get("executable_path"):
                gcfg["executable"] = status_dict["executable_path"]
            globals_map[gkey] = gcfg
        self.providers.save_global_configs(globals_map)

        for row in self.providers.list_project_providers(project_id):
            adapter = self._adapter_for(row.adapter_type)
            status_dict = await self._probe_adapter_status(adapter, row.executable)
            cfg = dict(row.config or {})
            cfg["status"] = status_dict
            if not row.executable and status_dict.get("executable_path"):
                row.executable = str(status_dict["executable_path"])
            row.config = cfg
        self.db.commit()
        return self.list_providers(project_id)

    async def check_provider(self, project_id: str, provider_id: str) -> ProviderResponse:
        self._require_project(project_id)
        kind, entry, row = self._resolve_provider_entry(project_id, provider_id)
        adapter = self._adapter_for(str(entry["adapter_type"]))
        status_dict = await self._probe_adapter_status(adapter, entry.get("executable"))
        cfg = dict(entry["config"])
        cfg["status"] = status_dict
        resolved_exec = entry["executable"] or status_dict.get("executable_path") or ""

        if kind == "project" and row is not None:
            row.config = cfg
            if not row.executable and resolved_exec:
                row.executable = resolved_exec
            self.db.commit()
            return self._build_response(
                provider_id=row.id,
                global_key=str(cfg.get("global_key") or row.id),
                name=row.name,
                adapter_type=row.adapter_type,
                executable=row.executable,
                enabled=row.enabled,
                scope="project_override" if cfg.get("global_key") in self._ensure_builtin_globals() else "project_custom",
                config=cfg,
            )

        globals_map = self._ensure_builtin_globals()
        gkey = str(entry["global_key"])
        gcfg = dict(globals_map[gkey])
        gcfg["status"] = status_dict
        if not gcfg.get("executable") and resolved_exec:
            gcfg["executable"] = resolved_exec
        globals_map[gkey] = gcfg
        self.providers.save_global_configs(globals_map)
        return self._build_response(
            provider_id=gkey,
            global_key=gkey,
            name=str(gcfg.get("name") or gkey),
            adapter_type=str(gcfg["adapter_type"]),
            executable=str(gcfg.get("executable") or ""),
            enabled=bool(gcfg.get("enabled", True)),
            scope="global",
            config=gcfg,
        )

    def create_custom_provider(
        self, project_id: str, req: ProviderCreateCustomRequest
    ) -> ProviderResponse:
        self._require_project(project_id)
        adapter = self._adapter_for("generic")
        detection = adapter.detect(req.executable)
        status_dict = {
            "installed": detection.installed,
            "executable_path": detection.executable_path,
            "source": detection.source,
            "version": None,
            "auth_supported": False,
            "authenticated": None,
            "auth_details": "Custom CLI configured manually.",
            "checked_at": _utc_iso(),
        }
        config = {
            "permission_profile": req.permission_profile,
            "timeout_seconds": req.timeout_seconds,
            "working_dir": req.working_dir,
            "default_args": req.default_args,
            "args_template": req.args_template,
            "use_stdin": req.use_stdin,
            "status": status_dict,
        }

        if req.scope == "global":
            globals_map = self._ensure_builtin_globals()
            gkey = f"global-custom-{uuid.uuid4().hex[:8]}"
            gcfg = {
                "global_key": gkey,
                "name": req.name.strip(),
                "adapter_type": "generic",
                "executable": req.executable.strip(),
                "enabled": True,
                **config,
            }
            globals_map[gkey] = gcfg
            self.providers.save_global_configs(globals_map)
            return self._build_response(
                provider_id=gkey,
                global_key=gkey,
                name=req.name.strip(),
                adapter_type="generic",
                executable=req.executable.strip(),
                enabled=True,
                scope="global",
                config=gcfg,
            )

        row = self.providers.upsert_project_provider(
            project_id=project_id,
            name=req.name.strip(),
            executable=req.executable.strip(),
            adapter_type="generic",
            capabilities=adapter.capabilities().to_dict(),
            config=config,
            enabled=True,
        )
        self.db.commit()
        return self._build_response(
            provider_id=row.id,
            global_key=row.id,
            name=row.name,
            adapter_type=row.adapter_type,
            executable=row.executable,
            enabled=row.enabled,
            scope="project_custom",
            config=row.config,
        )

    def update_provider(
        self, project_id: str, provider_id: str, req: ProviderUpdateRequest
    ) -> ProviderResponse:
        self._require_project(project_id)
        _, entry, row = self._resolve_provider_entry(project_id, provider_id)
        adapter_type = str(entry["adapter_type"])
        adapter = self._adapter_for(adapter_type)

        cfg = dict(entry["config"])
        name = req.name.strip() if req.name is not None else str(entry["name"])
        executable = req.executable.strip() if req.executable is not None else str(entry["executable"])
        enabled = req.enabled if req.enabled is not None else bool(entry["enabled"])

        for field_name in (
            "permission_profile",
            "timeout_seconds",
            "default_args",
            "args_template",
            "use_stdin",
        ):
            val = getattr(req, field_name)
            if val is not None:
                cfg[field_name] = val

        for nullable_field in ("working_dir", "model", "effort"):
            if nullable_field in req.model_fields_set:
                val = getattr(req, nullable_field)
                cfg[nullable_field] = val.strip() if isinstance(val, str) and val.strip() else None

        if req.executable is not None:
            det = adapter.detect(executable or None)
            prev_status = dict(cfg.get("status") or {})
            prev_status["installed"] = det.installed
            prev_status["executable_path"] = det.executable_path
            prev_status["source"] = det.source
            cfg["status"] = prev_status

        gkey = str(entry["global_key"])
        globals_map = self._ensure_builtin_globals()

        if req.scope == "global" and gkey in globals_map:
            gcfg = dict(globals_map[gkey])
            gcfg.update(cfg)
            gcfg["global_key"] = gkey
            gcfg["name"] = name
            gcfg["adapter_type"] = adapter_type
            gcfg["executable"] = executable
            gcfg["enabled"] = enabled
            globals_map[gkey] = gcfg
            self.providers.save_global_configs(globals_map)
            return self._build_response(
                provider_id=gkey,
                global_key=gkey,
                name=name,
                adapter_type=adapter_type,
                executable=executable,
                enabled=enabled,
                scope="global",
                config=gcfg,
            )

        cfg["global_key"] = gkey
        saved_row = self.providers.upsert_project_provider(
            project_id=project_id,
            name=name,
            executable=executable,
            adapter_type=adapter_type,
            capabilities=adapter.capabilities().to_dict(),
            config=cfg,
            enabled=enabled,
            provider_id=row.id if row else None,
        )
        self.db.commit()
        return self._build_response(
            provider_id=saved_row.id,
            global_key=gkey,
            name=saved_row.name,
            adapter_type=saved_row.adapter_type,
            executable=saved_row.executable,
            enabled=saved_row.enabled,
            scope="project_override" if gkey in globals_map else "project_custom",
            config=saved_row.config,
        )

    def delete_project_override(self, project_id: str, provider_id: str) -> dict[str, bool]:
        self._require_project(project_id)
        row = self.providers.get_project_provider(project_id, provider_id)
        if not row:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Project override or custom provider not found.",
            )
        self.providers.delete_project_provider(row)
        self.db.commit()
        return {"deleted": True}

    def _resolve_working_dir(self, project: Project, configured_wd: str | None) -> Path:
        root = Path(project.root_path).resolve()
        if not configured_wd or not configured_wd.strip():
            return root
        try:
            resolved = resolve_within_root(root, configured_wd.strip())
        except PathTraversalError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
        if not resolved.exists() or not resolved.is_dir():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Working directory does not exist inside project: {resolved}",
            )
        return resolved

    def _save_log_entry(
        self,
        *,
        project_id: str,
        provider_id: str,
        provider_name: str,
        kind: str,
        skill_name: str | None,
        command_preview: str,
        exit_code: int,
        timed_out: bool,
        duration_ms: int,
        stdout: str,
        stderr: str,
    ) -> ProviderLogEntry:
        log_id = uuid.uuid4().hex[:12]
        created = datetime.now(UTC)
        entry = ProviderLogEntry(
            id=log_id,
            provider_id=provider_id,
            provider_name=provider_name,
            kind=kind,  # type: ignore[arg-type]
            skill_name=skill_name,
            command_preview=command_preview,
            exit_code=exit_code,
            timed_out=timed_out,
            duration_ms=duration_ms,
            stdout=stdout,
            stderr=stderr,
            created_at=created,
        )
        stamp = created.strftime("%Y%m%dT%H%M%S")
        log_path = self._logs_dir(project_id) / f"{stamp}_{log_id}.json"
        atomic_write_text(log_path, entry.model_dump_json(indent=2))
        return entry

    def list_provider_logs(self, project_id: str, provider_id: str | None = None) -> list[ProviderLogEntry]:
        self._require_project(project_id)
        logs_dir = self._logs_dir(project_id)
        entries: list[ProviderLogEntry] = []
        for file_path in sorted(logs_dir.glob("*.json"), reverse=True)[:50]:
            try:
                data = json.loads(file_path.read_text(encoding="utf-8"))
                entry = ProviderLogEntry(**data)
            except Exception:
                continue
            if provider_id and entry.provider_id != provider_id:
                continue
            entries.append(entry)
        return entries

    async def _execute_via_provider(
        self,
        *,
        project: Project,
        provider_id: str,
        prompt: str,
        permission_profile: PermissionProfile | None,
        timeout_override: int | None,
        output_format: str,
        kind: str,
        skill_name: str | None = None,
    ) -> tuple[ProviderResponse, ProviderTestResponse]:
        _, entry, _ = self._resolve_provider_entry(project.id, provider_id)
        adapter = self._adapter_for(str(entry["adapter_type"]))
        cfg = dict(entry["config"])
        provider_name = str(entry["name"])

        if not bool(entry["enabled"]):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Provider '{provider_name}' is disabled.",
            )

        detection = adapter.detect(entry.get("executable") or None)
        if not detection.installed or not detection.executable_path:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Executable for provider '{provider_name}' was not found. Configure or detect it first.",
            )

        effective_perm: PermissionProfile = permission_profile or cfg.get("permission_profile", "read-only")
        effective_timeout = int(timeout_override or cfg.get("timeout_seconds") or 120)
        working_dir = self._resolve_working_dir(project, cfg.get("working_dir"))

        built = adapter.build_command(
            detection.executable_path,
            ExecutionRequest(
                prompt=prompt,
                working_dir=str(working_dir),
                permission_profile=effective_perm,
                extra_args=list(cfg.get("default_args") or []),
                model=cfg.get("model"),
                effort=cfg.get("effort"),
                output_format=output_format,  # type: ignore[arg-type]
                config=cfg,
            ),
        )

        sub_res = await self.runner.run(
            argv=built.argv,
            working_dir=working_dir,
            timeout_seconds=effective_timeout,
            stdin_text=built.stdin_text,
            env_overrides=built.env_overrides,
        )
        parsed = adapter.parse_output(sub_res.stdout, sub_res.stderr)

        log_entry = self._save_log_entry(
            project_id=project.id,
            provider_id=str(entry["id"]),
            provider_name=provider_name,
            kind=kind,
            skill_name=skill_name,
            command_preview=sub_res.command_preview,
            exit_code=sub_res.exit_code,
            timed_out=sub_res.timed_out,
            duration_ms=sub_res.duration_ms,
            stdout=sub_res.stdout,
            stderr=sub_res.stderr,
        )

        provider_resp = self._build_response(
            provider_id=str(entry["id"]),
            global_key=str(entry["global_key"]),
            name=provider_name,
            adapter_type=str(entry["adapter_type"]),
            executable=str(entry["executable"] or detection.executable_path),
            enabled=bool(entry["enabled"]),
            scope="global",
            config=cfg,
        )

        result = ProviderTestResponse(
            success=(sub_res.exit_code == 0 and not sub_res.timed_out),
            provider_id=str(entry["id"]),
            exit_code=sub_res.exit_code,
            timed_out=sub_res.timed_out,
            duration_ms=sub_res.duration_ms,
            command_preview=sub_res.command_preview,
            parsed_text=parsed.text,
            structured_json=parsed.structured_json,
            stdout=sub_res.stdout,
            stderr=sub_res.stderr,
            log_entry=log_entry,
        )
        return provider_resp, result

    async def test_provider(
        self, project_id: str, provider_id: str, req: ProviderTestRequest
    ) -> ProviderTestResponse:
        project = self._require_project(project_id)
        _, result = await self._execute_via_provider(
            project=project,
            provider_id=provider_id,
            prompt=req.prompt,
            permission_profile=req.permission_profile,
            timeout_override=req.timeout_seconds,
            output_format=req.output_format,
            kind="provider_test",
        )
        return result

    async def test_skill(
        self, project_id: str, skill_id: str, req: SkillTestRequest
    ) -> SkillTestResponse:
        project = self._require_project(project_id)
        skill = self.skills.get(project_id, skill_id)
        if not skill:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Skill not found.")

        try:
            skill_file = resolve_within_root(project.root_path, skill.path)
        except PathTraversalError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
        if not skill_file.exists():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="SKILL.md missing on disk.")

        raw_markdown = skill_file.read_text(encoding="utf-8")
        parsed_skill = parse_skill_markdown(raw_markdown, fallback_name=skill.name)
        validation = validate_skill_document(parsed_skill)
        if not validation.valid:
            msg = "; ".join(err.message for err in validation.errors)
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Skill validation failed before testing: {msg}",
            )

        isolated_prompt = (
            f"You are testing the Agent Skill '{parsed_skill.name}' (v{parsed_skill.version}).\n"
            f"Description: {parsed_skill.description}\n\n"
            f"--- SKILL INSTRUCTIONS ---\n"
            f"{parsed_skill.body}\n"
            f"--- END SKILL INSTRUCTIONS ---\n\n"
            f"--- TEST INPUT ---\n"
            f"{req.user_input}\n"
        )

        provider_resp, exec_res = await self._execute_via_provider(
            project=project,
            provider_id=req.provider_id,
            prompt=isolated_prompt,
            permission_profile=req.permission_profile,
            timeout_override=req.timeout_seconds,
            output_format=req.output_format,
            kind="skill_test",
            skill_name=parsed_skill.name,
        )

        return SkillTestResponse(
            success=exec_res.success,
            skill_id=skill.id,
            skill_name=parsed_skill.name,
            provider_id=provider_resp.id,
            provider_name=provider_resp.name,
            permission_profile=req.permission_profile,
            exit_code=exec_res.exit_code,
            timed_out=exec_res.timed_out,
            duration_ms=exec_res.duration_ms,
            command_preview=exec_res.command_preview,
            parsed_text=exec_res.parsed_text,
            structured_json=exec_res.structured_json,
            stdout=exec_res.stdout,
            stderr=exec_res.stderr,
            log_entry=exec_res.log_entry,
        )
