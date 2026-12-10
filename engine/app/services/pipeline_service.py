"""Pipeline CRUD, YAML persistence, DAG validation, and import/export (FR-03)."""

from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any

import yaml
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.filesystem import (
    PathTraversalError,
    atomic_write_text,
    resolve_within_root,
    slugify_name,
)
from app.core.locks import get_project_lock
from app.models import Pipeline, PipelineEdge, PipelineNode, Project
from app.models.base import utc_now
from app.orchestration.graph import (
    GraphEdgeInput,
    GraphNodeInput,
    validate_pipeline_graph,
)
from app.repositories.pipeline_repository import PipelineRepository
from app.repositories.project_repository import ProjectRepository
from app.repositories.provider_repository import ProviderRepository
from app.repositories.skill_repository import SkillRepository
from app.schemas import (
    PipelineCreateRequest,
    PipelineDocumentResponse,
    PipelineEdgeSchema,
    PipelineExportResponse,
    PipelineGraphIssueSchema,
    PipelineImportRequest,
    PipelineNodeSchema,
    PipelineSaveRequest,
    PipelineSummaryResponse,
    PipelineValidationResponse,
)
from app.services.provider_service import ProviderService


def serialize_pipeline_yaml(
    *,
    name: str,
    description: str,
    version: str,
    nodes: list[PipelineNodeSchema],
    edges: list[PipelineEdgeSchema],
    skill_slugs_by_id: dict[str, str],
) -> str:
    """Serialize pipeline definition deterministically into portable YAML."""
    payload: dict[str, Any] = {
        "name": name.strip(),
        "description": description.strip(),
        "version": version.strip() or "0.1.0",
        "nodes": [
            {
                "id": n.id,
                "node_type": n.node_type,
                "name": n.name,
                "skill_id": n.skill_id,
                "skill": skill_slugs_by_id.get(n.skill_id or "") if n.skill_id else None,
                "provider_id": n.provider_id,
                "position_x": round(float(n.position_x), 2),
                "position_y": round(float(n.position_y), 2),
                "config": n.config,
            }
            for n in nodes
        ],
        "edges": [
            {
                "id": e.id,
                "source_node_id": e.source_node_id,
                "target_node_id": e.target_node_id,
                "source_handle": e.source_handle,
                "target_handle": e.target_handle,
                "mapping": e.mapping,
            }
            for e in edges
        ],
    }
    return yaml.safe_dump(payload, sort_keys=False, allow_unicode=True)


def parse_pipeline_payload(raw_data: Any, fallback_name: str) -> tuple[str, str, str, list[PipelineNodeSchema], list[PipelineEdgeSchema]]:
    """Parse raw dict loaded from YAML/JSON into normalized pipeline schemas."""
    if not isinstance(raw_data, dict):
        return fallback_name, "", "0.1.0", [], []

    name = str(raw_data.get("name") or fallback_name).strip() or fallback_name
    description = str(raw_data.get("description") or "").strip()
    version = str(raw_data.get("version") or "0.1.0").strip() or "0.1.0"

    raw_nodes = raw_data.get("nodes") or []
    nodes: list[PipelineNodeSchema] = []
    if isinstance(raw_nodes, list):
        for idx, item in enumerate(raw_nodes):
            if not isinstance(item, dict):
                continue
            nid = str(item.get("id") or f"node-{idx + 1}")
            ntype = str(item.get("node_type") or item.get("type") or "skill")
            nname = str(item.get("name") or ntype.title())
            cfg = item.get("config") if isinstance(item.get("config"), dict) else {}
            if item.get("skill") and "skill_slug" not in cfg:
                cfg = {**cfg, "skill_slug": str(item["skill"])}
            nodes.append(
                PipelineNodeSchema(
                    id=nid,
                    node_type=ntype,  # type: ignore[arg-type]
                    name=nname,
                    skill_id=item.get("skill_id"),
                    provider_id=item.get("provider_id"),
                    position_x=float(item.get("position_x") or 0.0),
                    position_y=float(item.get("position_y") or 0.0),
                    config=cfg,
                )
            )

    raw_edges = raw_data.get("edges") or []
    edges: list[PipelineEdgeSchema] = []
    if isinstance(raw_edges, list):
        for idx, item in enumerate(raw_edges):
            if not isinstance(item, dict):
                continue
            eid = str(item.get("id") or f"edge-{idx + 1}")
            src = str(item.get("source_node_id") or item.get("source") or "")
            tgt = str(item.get("target_node_id") or item.get("target") or "")
            if not src or not tgt:
                continue
            mapping = item.get("mapping") if isinstance(item.get("mapping"), dict) else {}
            edges.append(
                PipelineEdgeSchema(
                    id=eid,
                    source_node_id=src,
                    target_node_id=tgt,
                    source_handle=str(item.get("source_handle") or "output"),
                    target_handle=str(item.get("target_handle") or "input"),
                    mapping=mapping,
                )
            )

    return name, description, version, nodes, edges


class PipelineService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.projects = ProjectRepository(db)
        self.pipelines = PipelineRepository(db)
        self.skills = SkillRepository(db)
        self.provider_repo = ProviderRepository(db)
        self.provider_service = ProviderService(db)

    def _require_project(self, project_id: str) -> Project:
        project = self.projects.get(project_id)
        if not project:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
        return project

    def _require_pipeline(self, project_id: str, pipeline_id: str) -> tuple[Project, Pipeline]:
        project = self._require_project(project_id)
        pipeline = self.pipelines.get(project_id, pipeline_id)
        if not pipeline:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pipeline not found.")
        return project, pipeline

    def _skill_maps(self, project_id: str) -> tuple[set[str], dict[str, str], dict[str, str]]:
        skills = self.skills.list_by_project(project_id)
        ids = {s.id for s in skills}
        slugs_by_id = {s.id: Path(s.path).parent.name for s in skills}
        ids_by_slug = {Path(s.path).parent.name: s.id for s in skills}
        return ids, slugs_by_id, ids_by_slug

    def _provider_sets(self, project_id: str) -> tuple[set[str], set[str], set[str]]:
        providers = self.provider_service.list_providers(project_id)
        all_ids = {p.id for p in providers}
        active_ids = {p.id for p in providers if p.enabled}
        db_row_ids = {p.id for p in self.provider_repo.list_project_providers(project_id)}
        return all_ids, active_ids, db_row_ids

    def validate_graph_payload(
        self,
        project_id: str,
        nodes: list[PipelineNodeSchema],
        edges: list[PipelineEdgeSchema],
    ) -> PipelineValidationResponse:
        self._require_project(project_id)
        known_skills, _, _ = self._skill_maps(project_id)
        all_providers, active_providers, _ = self._provider_sets(project_id)

        result = validate_pipeline_graph(
            [
                GraphNodeInput(
                    id=n.id,
                    node_type=n.node_type,
                    name=n.name,
                    skill_id=n.skill_id,
                    provider_id=n.provider_id,
                    config=n.config,
                )
                for n in nodes
            ],
            [
                GraphEdgeInput(
                    id=e.id,
                    source_node_id=e.source_node_id,
                    target_node_id=e.target_node_id,
                    source_handle=e.source_handle,
                    target_handle=e.target_handle,
                    mapping=e.mapping,
                )
                for e in edges
            ],
            known_skill_ids=known_skills,
            active_provider_ids=active_providers,
            all_provider_ids=all_providers,
        )
        return PipelineValidationResponse(
            valid=result.valid,
            errors=[
                PipelineGraphIssueSchema(
                    severity=i.severity,
                    code=i.code,
                    message=i.message,
                    node_id=i.node_id,
                    edge_id=i.edge_id,
                )
                for i in result.errors
            ],
            warnings=[
                PipelineGraphIssueSchema(
                    severity=i.severity,
                    code=i.code,
                    message=i.message,
                    node_id=i.node_id,
                    edge_id=i.edge_id,
                )
                for i in result.warnings
            ],
            topological_order=result.topological_order,
        )

    def _ensure_unique_ids(
        self,
        pipeline_id: str,
        nodes: list[PipelineNodeSchema],
        edges: list[PipelineEdgeSchema],
    ) -> tuple[list[PipelineNodeSchema], list[PipelineEdgeSchema]]:
        node_ids = [n.id for n in nodes]
        existing_conflicts = set(
            self.db.scalars(
                select(PipelineNode.id).where(
                    PipelineNode.id.in_(node_ids),
                    PipelineNode.pipeline_id != pipeline_id,
                )
            ).all()
        ) if node_ids else set()

        edge_ids = [e.id for e in edges]
        edge_conflicts = set(
            self.db.scalars(
                select(PipelineEdge.id).where(
                    PipelineEdge.id.in_(edge_ids),
                    PipelineEdge.pipeline_id != pipeline_id,
                )
            ).all()
        ) if edge_ids else set()

        if not existing_conflicts and not edge_conflicts:
            return nodes, edges

        id_map = {nid: str(uuid.uuid4()) for nid in existing_conflicts}
        remapped_nodes: list[PipelineNodeSchema] = []
        for n in nodes:
            new_id = id_map.get(n.id, n.id)
            cfg = dict(n.config or {})
            if cfg.get("parent_group_id") in id_map:
                cfg["parent_group_id"] = id_map[str(cfg["parent_group_id"])]
            remapped_nodes.append(n.model_copy(update={"id": new_id, "config": cfg}))

        remapped_edges: list[PipelineEdgeSchema] = []
        for e in edges:
            new_eid = str(uuid.uuid4()) if e.id in edge_conflicts else e.id
            remapped_edges.append(
                e.model_copy(
                    update={
                        "id": new_eid,
                        "source_node_id": id_map.get(e.source_node_id, e.source_node_id),
                        "target_node_id": id_map.get(e.target_node_id, e.target_node_id),
                    }
                )
            )
        return remapped_nodes, remapped_edges

    def sync_pipeline_db_rows(
        self,
        project_id: str,
        pipeline: Pipeline,
        nodes: list[PipelineNodeSchema],
        edges: list[PipelineEdgeSchema],
    ) -> None:
        nodes, edges = self._ensure_unique_ids(pipeline.id, nodes, edges)
        known_skills, _, ids_by_slug = self._skill_maps(project_id)
        _, _, db_provider_ids = self._provider_sets(project_id)

        orm_nodes: list[PipelineNode] = []
        for n in nodes:
            resolved_skill = n.skill_id if n.skill_id in known_skills else None
            if resolved_skill is None and isinstance(n.config.get("skill_slug"), str):
                resolved_skill = ids_by_slug.get(str(n.config["skill_slug"]))

            cfg = dict(n.config or {})
            if n.provider_id:
                cfg["provider_ref"] = n.provider_id
            else:
                cfg.pop("provider_ref", None)

            db_provider_fk = n.provider_id if n.provider_id in db_provider_ids else None

            orm_nodes.append(
                PipelineNode(
                    id=n.id,
                    pipeline_id=pipeline.id,
                    skill_id=resolved_skill,
                    provider_id=db_provider_fk,
                    node_type=n.node_type,
                    name=n.name,
                    position_x=float(n.position_x),
                    position_y=float(n.position_y),
                    config=cfg,
                )
            )

        orm_edges = [
            PipelineEdge(
                id=e.id,
                pipeline_id=pipeline.id,
                source_node_id=e.source_node_id,
                target_node_id=e.target_node_id,
                source_handle=e.source_handle,
                target_handle=e.target_handle,
                mapping=dict(e.mapping or {}),
            )
            for e in edges
        ]
        self.pipelines.replace_graph(pipeline, orm_nodes, orm_edges)

    def _nodes_from_orm(self, pipeline: Pipeline) -> list[PipelineNodeSchema]:
        results: list[PipelineNodeSchema] = []
        for row in pipeline.nodes:
            cfg = dict(row.config or {})
            logical_provider = row.provider_id or (
                str(cfg["provider_ref"]) if cfg.get("provider_ref") else None
            )
            cfg.pop("provider_ref", None)
            results.append(
                PipelineNodeSchema(
                    id=row.id,
                    node_type=row.node_type,  # type: ignore[arg-type]
                    name=row.name,
                    skill_id=row.skill_id,
                    provider_id=logical_provider,
                    position_x=row.position_x,
                    position_y=row.position_y,
                    config=cfg,
                )
            )
        return results

    def _edges_from_orm(self, pipeline: Pipeline) -> list[PipelineEdgeSchema]:
        return [
            PipelineEdgeSchema(
                id=e.id,
                source_node_id=e.source_node_id,
                target_node_id=e.target_node_id,
                source_handle=e.source_handle,
                target_handle=e.target_handle,
                mapping=dict(e.mapping or {}),
            )
            for e in pipeline.edges
        ]

    def _to_document(self, project: Project, pipeline: Pipeline) -> PipelineDocumentResponse:
        root = Path(project.root_path).resolve()
        def_path = Path(pipeline.definition_path).resolve()
        rel_path = def_path.relative_to(root).as_posix()
        nodes = self._nodes_from_orm(pipeline)
        edges = self._edges_from_orm(pipeline)
        validation = self.validate_graph_payload(project.id, nodes, edges)
        raw_yaml = def_path.read_text(encoding="utf-8") if def_path.exists() else ""

        return PipelineDocumentResponse(
            id=pipeline.id,
            project_id=pipeline.project_id,
            slug=def_path.stem,
            name=pipeline.name,
            description=pipeline.description,
            definition_path=str(def_path),
            relative_path=rel_path,
            version=pipeline.version,
            created_at=pipeline.created_at,
            nodes=nodes,
            edges=edges,
            validation=validation,
            raw_yaml=raw_yaml,
        )

    def list_pipelines(self, project_id: str) -> list[PipelineSummaryResponse]:
        project = self._require_project(project_id)
        root = Path(project.root_path).resolve()
        items: list[PipelineSummaryResponse] = []
        for pipe in self.pipelines.list_by_project(project_id):
            def_path = Path(pipe.definition_path).resolve()
            if not def_path.exists():
                continue
            nodes = self._nodes_from_orm(pipe)
            edges = self._edges_from_orm(pipe)
            validation = self.validate_graph_payload(project_id, nodes, edges)
            items.append(
                PipelineSummaryResponse(
                    id=pipe.id,
                    project_id=pipe.project_id,
                    slug=def_path.stem,
                    name=pipe.name,
                    description=pipe.description,
                    definition_path=str(def_path),
                    relative_path=def_path.relative_to(root).as_posix(),
                    version=pipe.version,
                    created_at=pipe.created_at,
                    node_count=len(nodes),
                    edge_count=len(edges),
                    valid=validation.valid,
                )
            )
        return items

    def get_pipeline(self, project_id: str, pipeline_id: str) -> PipelineDocumentResponse:
        project, pipeline = self._require_pipeline(project_id, pipeline_id)
        return self._to_document(project, pipeline)

    def create_pipeline(
        self, project_id: str, req: PipelineCreateRequest
    ) -> PipelineDocumentResponse:
        project = self._require_project(project_id)
        slug = slugify_name(req.slug or req.name, fallback="pipeline")
        try:
            pipe_path = resolve_within_root(project.root_path, Path("pipelines") / f"{slug}.yaml")
        except PathTraversalError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

        with get_project_lock(project.id):
            if pipe_path.exists():
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Pipeline file 'pipelines/{slug}.yaml' already exists.",
                )

            raw_yaml = serialize_pipeline_yaml(
                name=req.name,
                description=req.description,
                version=req.version,
                nodes=[],
                edges=[],
                skill_slugs_by_id={},
            )
            pipe_path.parent.mkdir(parents=True, exist_ok=True)
            atomic_write_text(pipe_path, raw_yaml)

            pipeline = self.pipelines.create(
                project_id=project.id,
                name=req.name.strip(),
                description=req.description.strip(),
                definition_path=str(pipe_path),
                version=req.version.strip() or "0.1.0",
            )
            project.updated_at = utc_now()
            self.db.commit()
            loaded = self.pipelines.get(project.id, pipeline.id)
            assert loaded is not None
            return self._to_document(project, loaded)

    def save_pipeline(
        self, project_id: str, pipeline_id: str, req: PipelineSaveRequest
    ) -> PipelineDocumentResponse:
        project, pipeline = self._require_pipeline(project_id, pipeline_id)
        try:
            pipe_path = resolve_within_root(project.root_path, pipeline.definition_path)
        except PathTraversalError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

        with get_project_lock(project.id):
            _, slugs_by_id, _ = self._skill_maps(project.id)
            raw_yaml = serialize_pipeline_yaml(
                name=req.name,
                description=req.description,
                version=req.version,
                nodes=req.nodes,
                edges=req.edges,
                skill_slugs_by_id=slugs_by_id,
            )
            atomic_write_text(pipe_path, raw_yaml)

            pipeline.name = req.name.strip()
            pipeline.description = req.description.strip()
            pipeline.version = req.version.strip() or "0.1.0"
            self.sync_pipeline_db_rows(project.id, pipeline, req.nodes, req.edges)
            project.updated_at = utc_now()
            self.db.commit()

            loaded = self.pipelines.get(project.id, pipeline.id)
            assert loaded is not None
            return self._to_document(project, loaded)

    def delete_pipeline(self, project_id: str, pipeline_id: str) -> dict[str, bool]:
        project, pipeline = self._require_pipeline(project_id, pipeline_id)
        try:
            pipe_path = resolve_within_root(project.root_path, pipeline.definition_path)
        except PathTraversalError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

        with get_project_lock(project.id):
            self.pipelines.delete(pipeline)
            project.updated_at = utc_now()
            self.db.commit()
            if pipe_path.exists():
                pipe_path.unlink()
        return {"deleted": True}

    def import_pipeline(
        self, project_id: str, req: PipelineImportRequest
    ) -> PipelineDocumentResponse:
        project = self._require_project(project_id)
        try:
            raw_data = (
                json.loads(req.content)
                if req.format == "json"
                else yaml.safe_load(req.content)
            )
        except (json.JSONDecodeError, yaml.YAMLError) as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Invalid {req.format.upper()} pipeline definition: {exc}",
            ) from exc

        if not isinstance(raw_data, dict):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Imported pipeline must be a structured object/mapping.",
            )

        fallback_name = req.slug or f"imported-pipeline-{uuid.uuid4().hex[:6]}"
        name, description, version, nodes, edges = parse_pipeline_payload(raw_data, fallback_name)
        slug = slugify_name(req.slug or name, fallback="imported-pipeline")

        try:
            pipe_path = resolve_within_root(project.root_path, Path("pipelines") / f"{slug}.yaml")
        except PathTraversalError as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

        with get_project_lock(project.id):
            existing = self.pipelines.get_by_definition_path(project.id, str(pipe_path))
            if pipe_path.exists() and not req.overwrite:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Pipeline 'pipelines/{slug}.yaml' already exists.",
                )

            _, slugs_by_id, _ = self._skill_maps(project.id)
            raw_yaml = serialize_pipeline_yaml(
                name=name,
                description=description,
                version=version,
                nodes=nodes,
                edges=edges,
                skill_slugs_by_id=slugs_by_id,
            )
            pipe_path.parent.mkdir(parents=True, exist_ok=True)
            atomic_write_text(pipe_path, raw_yaml)

            if existing is None:
                pipeline = self.pipelines.create(
                    project_id=project.id,
                    name=name,
                    description=description,
                    definition_path=str(pipe_path),
                    version=version,
                )
            else:
                existing.name = name
                existing.description = description
                existing.version = version
                pipeline = existing

            self.sync_pipeline_db_rows(project.id, pipeline, nodes, edges)
            project.updated_at = utc_now()
            self.db.commit()

            loaded = self.pipelines.get(project.id, pipeline.id)
            assert loaded is not None
            return self._to_document(project, loaded)

    def export_pipeline(
        self, project_id: str, pipeline_id: str, fmt: str = "yaml"
    ) -> PipelineExportResponse:
        project, pipeline = self._require_pipeline(project_id, pipeline_id)
        doc = self._to_document(project, pipeline)

        if fmt == "json":
            payload = {
                "name": doc.name,
                "description": doc.description,
                "version": doc.version,
                "nodes": [n.model_dump() for n in doc.nodes],
                "edges": [e.model_dump() for e in doc.edges],
            }
            return PipelineExportResponse(
                pipeline_id=doc.id,
                name=doc.name,
                format="json",
                content=json.dumps(payload, indent=2),
                filename=f"{doc.slug}.json",
            )

        return PipelineExportResponse(
            pipeline_id=doc.id,
            name=doc.name,
            format="yaml",
            content=doc.raw_yaml,
            filename=f"{doc.slug}.yaml",
        )
