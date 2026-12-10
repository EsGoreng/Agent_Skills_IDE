"""Pydantic schemas for projects, skills, and workspace responses."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class ProjectCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: str = Field(default="", max_length=4000)
    parent_dir: str = Field(min_length=1)
    folder_name: str | None = Field(default=None, max_length=255)


class ProjectOpenRequest(BaseModel):
    root_path: str = Field(min_length=1)


class ProjectImportRequest(BaseModel):
    root_path: str = Field(min_length=1)
    name: str | None = Field(default=None, max_length=255)


class ProjectRenameRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)


class ProjectSettingsPayload(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: str = Field(default="", max_length=4000)
    default_provider: str | None = Field(default=None)
    max_concurrency: int = Field(default=4, ge=1, le=32)
    extra: dict[str, Any] = Field(default_factory=dict)


class ProjectResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    description: str
    root_path: str
    created_at: datetime
    updated_at: datetime
    skill_count: int = 0
    pipeline_count: int = 0


class ProjectImportResponse(BaseModel):
    project: ProjectResponse
    indexed_skills: int
    indexed_pipelines: int
    security_warnings: list[str] = Field(default_factory=list)
    discovered_scripts: list[str] = Field(default_factory=list)


class ReindexResponse(BaseModel):
    project_id: str
    indexed_skills: int
    indexed_pipelines: int
    updated_skills: int
    removed_skills: int


class SkillSection(BaseModel):
    id: str
    title: str
    content: str


class SkillFrontmatter(BaseModel):
    name: str = ""
    description: str = ""
    version: str = "0.1.0"
    tags: list[str] = Field(default_factory=list)
    extra: dict[str, Any] = Field(default_factory=dict)


class ValidationIssue(BaseModel):
    severity: Literal["error", "warning"]
    field: str
    message: str
    line: int | None = None


class SkillValidationResult(BaseModel):
    valid: bool
    errors: list[ValidationIssue] = Field(default_factory=list)
    warnings: list[ValidationIssue] = Field(default_factory=list)


class SkillDocumentResponse(BaseModel):
    id: str
    project_id: str
    slug: str
    name: str
    description: str
    path: str
    relative_path: str
    version: str
    checksum: str
    created_at: datetime
    raw_markdown: str
    frontmatter: SkillFrontmatter
    preamble: str
    sections: list[SkillSection]
    parse_status: Literal["ok", "warning", "invalid_frontmatter"]
    parse_error: str | None = None
    validation: SkillValidationResult
    referenced_by_pipelines: list[str] = Field(default_factory=list)


class SkillSummaryResponse(BaseModel):
    id: str
    project_id: str
    slug: str
    name: str
    description: str
    path: str
    relative_path: str
    version: str
    checksum: str
    created_at: datetime
    valid: bool = True


class SkillCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: str = Field(default="", max_length=2000)
    version: str = Field(default="0.1.0", max_length=64)
    template_id: str = Field(default="blank")
    slug: str | None = Field(default=None, max_length=128)


class SkillUpdateRequest(BaseModel):
    raw_markdown: str = Field(min_length=1)


class SkillValidateRequest(BaseModel):
    raw_markdown: str


class SkillImportPreviewRequest(BaseModel):
    source_path: str = Field(min_length=1)


class SkillImportPreviewResponse(BaseModel):
    source_path: str
    slug: str
    raw_markdown: str
    frontmatter: SkillFrontmatter
    parse_status: Literal["ok", "warning", "invalid_frontmatter"]
    parse_error: str | None = None
    validation: SkillValidationResult
    extra_files: list[str] = Field(default_factory=list)
    security_warnings: list[str] = Field(default_factory=list)


class SkillImportRequest(BaseModel):
    source_path: str = Field(min_length=1)
    slug: str | None = Field(default=None, max_length=128)
    overwrite: bool = False
    confirmed_review: bool = False


class SkillTemplateResponse(BaseModel):
    id: str
    label: str
    description: str
    default_version: str
    raw_markdown: str


class DeleteResultResponse(BaseModel):
    deleted: bool
    warnings: list[str] = Field(default_factory=list)
    referenced_by_pipelines: list[str] = Field(default_factory=list)


PermissionProfileType = Literal["read-only", "workspace-write", "full-access"]
OutputFormatType = Literal["text", "json", "stream-json"]
EffortLevelType = Literal["none", "low", "medium", "high", "xhigh", "max"]


class ProviderCapabilitiesSchema(BaseModel):
    non_interactive: bool = True
    structured_output: bool = False
    session_resume: bool = False
    tool_restriction: bool = False
    auth_check: bool = False
    stdin_prompt: bool = False


class ProviderStatusSchema(BaseModel):
    installed: bool = False
    executable_path: str | None = None
    source: Literal["configured", "path", "common_location", "missing"] = "missing"
    version: str | None = None
    auth_supported: bool = False
    authenticated: bool | None = None
    auth_details: str = ""
    checked_at: datetime | None = None


class ProviderResponse(BaseModel):
    id: str
    global_key: str
    name: str
    adapter_type: str
    executable: str
    enabled: bool
    optional: bool = False
    scope: Literal["global", "project_override", "project_custom"]
    permission_profile: PermissionProfileType = "read-only"
    timeout_seconds: int = 120
    working_dir: str | None = None
    default_args: list[str] = Field(default_factory=list)
    model: str | None = None
    effort: EffortLevelType | None = None
    args_template: list[str] = Field(default_factory=list)
    use_stdin: bool = False
    capabilities: ProviderCapabilitiesSchema
    status: ProviderStatusSchema


class ProviderUpdateRequest(BaseModel):
    scope: Literal["global", "project"] = "project"
    name: str | None = Field(default=None, min_length=1, max_length=255)
    executable: str | None = None
    enabled: bool | None = None
    permission_profile: PermissionProfileType | None = None
    timeout_seconds: int | None = Field(default=None, ge=5, le=3600)
    working_dir: str | None = None
    default_args: list[str] | None = None
    model: str | None = None
    effort: EffortLevelType | None = None
    args_template: list[str] | None = None
    use_stdin: bool | None = None


class ProviderCreateCustomRequest(BaseModel):
    scope: Literal["global", "project"] = "project"
    name: str = Field(min_length=1, max_length=255)
    executable: str = Field(min_length=1)
    permission_profile: PermissionProfileType = "read-only"
    timeout_seconds: int = Field(default=120, ge=5, le=3600)
    working_dir: str | None = None
    default_args: list[str] = Field(default_factory=list)
    args_template: list[str] = Field(default_factory=lambda: ["{prompt}"])
    use_stdin: bool = False


class ProviderTestRequest(BaseModel):
    prompt: str = Field(default="Reply with OK.", min_length=1, max_length=8000)
    permission_profile: PermissionProfileType | None = None
    timeout_seconds: int | None = Field(default=None, ge=5, le=600)
    output_format: OutputFormatType = "text"


class ProviderLogEntry(BaseModel):
    id: str
    provider_id: str
    provider_name: str
    kind: Literal["provider_test", "skill_test"]
    skill_name: str | None = None
    command_preview: str
    exit_code: int
    timed_out: bool
    duration_ms: int
    stdout: str
    stderr: str
    created_at: datetime


class ProviderTestResponse(BaseModel):
    success: bool
    provider_id: str
    exit_code: int
    timed_out: bool
    duration_ms: int
    command_preview: str
    parsed_text: str
    structured_json: dict[str, Any] | list[Any] | None = None
    stdout: str
    stderr: str
    log_entry: ProviderLogEntry


class SkillTestRequest(BaseModel):
    provider_id: str = Field(min_length=1)
    user_input: str = Field(min_length=1, max_length=20000)
    permission_profile: PermissionProfileType = "read-only"
    timeout_seconds: int | None = Field(default=None, ge=5, le=600)
    output_format: OutputFormatType = "text"


class SkillTestResponse(BaseModel):
    success: bool
    skill_id: str
    skill_name: str
    provider_id: str
    provider_name: str
    permission_profile: PermissionProfileType
    exit_code: int
    timed_out: bool
    duration_ms: int
    command_preview: str
    parsed_text: str
    structured_json: dict[str, Any] | list[Any] | None = None
    stdout: str
    stderr: str
    log_entry: ProviderLogEntry


PipelineNodeType = Literal[
    "prompt",
    "skill",
    "agent",
    "script",
    "approval",
    "condition",
    "merge",
    "foreach",
    "loop",
    "group",
]


class PipelineNodeSchema(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    node_type: PipelineNodeType
    name: str = Field(min_length=1, max_length=255)
    skill_id: str | None = None
    provider_id: str | None = None
    position_x: float = 0.0
    position_y: float = 0.0
    config: dict[str, Any] = Field(default_factory=dict)


class PipelineEdgeSchema(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    source_node_id: str = Field(min_length=1, max_length=64)
    target_node_id: str = Field(min_length=1, max_length=64)
    source_handle: str = Field(default="output", min_length=1, max_length=128)
    target_handle: str = Field(default="input", min_length=1, max_length=128)
    mapping: dict[str, Any] = Field(default_factory=dict)


class PipelineGraphIssueSchema(BaseModel):
    severity: Literal["error", "warning"]
    code: str
    message: str
    node_id: str | None = None
    edge_id: str | None = None


class PipelineValidationResponse(BaseModel):
    valid: bool
    errors: list[PipelineGraphIssueSchema] = Field(default_factory=list)
    warnings: list[PipelineGraphIssueSchema] = Field(default_factory=list)
    topological_order: list[str] = Field(default_factory=list)


class PipelineSummaryResponse(BaseModel):
    id: str
    project_id: str
    slug: str
    name: str
    description: str
    definition_path: str
    relative_path: str
    version: str
    created_at: datetime
    node_count: int = 0
    edge_count: int = 0
    valid: bool = True


class PipelineDocumentResponse(BaseModel):
    id: str
    project_id: str
    slug: str
    name: str
    description: str
    definition_path: str
    relative_path: str
    version: str
    created_at: datetime
    nodes: list[PipelineNodeSchema] = Field(default_factory=list)
    edges: list[PipelineEdgeSchema] = Field(default_factory=list)
    validation: PipelineValidationResponse
    raw_yaml: str = ""


class PipelineCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: str = Field(default="", max_length=4000)
    version: str = Field(default="0.1.0", max_length=64)
    slug: str | None = Field(default=None, max_length=128)


class PipelineSaveRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: str = Field(default="", max_length=4000)
    version: str = Field(default="0.1.0", max_length=64)
    nodes: list[PipelineNodeSchema] = Field(default_factory=list)
    edges: list[PipelineEdgeSchema] = Field(default_factory=list)


class PipelineValidateRequest(BaseModel):
    nodes: list[PipelineNodeSchema] = Field(default_factory=list)
    edges: list[PipelineEdgeSchema] = Field(default_factory=list)


class PipelineImportRequest(BaseModel):
    format: Literal["yaml", "json"] = "yaml"
    content: str = Field(min_length=1)
    slug: str | None = Field(default=None, max_length=128)
    overwrite: bool = False


class PipelineExportResponse(BaseModel):
    pipeline_id: str
    name: str
    format: Literal["yaml", "json"]
    content: str
    filename: str


class ExecutionStartRequest(BaseModel):
    input_data: dict[str, Any] = Field(default_factory=dict)
    max_concurrency: int | None = Field(default=None, ge=1, le=32)


class ExecutionResumeRequest(BaseModel):
    retry_failed: bool = True


class ExecutionRerunRequest(BaseModel):
    from_node_id: str | None = None
    retry_failed: bool = True


class ApprovalDecisionRequest(BaseModel):
    decision: Literal["approved", "rejected"]
    comment: str = Field(default="", max_length=4000)


class ArtifactResponse(BaseModel):
    id: str
    node_execution_id: str
    file_path: str
    relative_path: str
    filename: str
    mime_type: str


class ApprovalItemResponse(BaseModel):
    id: str
    execution_id: str
    pipeline_name: str
    node_execution_id: str
    node_id: str
    node_name: str
    message: str
    require_comment: bool = False
    status: str
    decision: str | None = None
    requested_at: datetime
    decided_at: datetime | None = None
    upstream_summary: str = ""


class NodeExecutionResponse(BaseModel):
    id: str
    execution_id: str
    node_id: str
    node_name: str
    node_type: str
    status: str
    process_id: int | None = None
    stdout_path: str | None = None
    stderr_path: str | None = None
    input_data: dict[str, Any] = Field(default_factory=dict)
    output_data: dict[str, Any] = Field(default_factory=dict)
    started_at: datetime | None = None
    finished_at: datetime | None = None
    artifacts: list[ArtifactResponse] = Field(default_factory=list)
    approvals: list[ApprovalItemResponse] = Field(default_factory=list)


class ExecutionSummaryResponse(BaseModel):
    id: str
    pipeline_id: str
    pipeline_name: str
    status: str
    started_at: datetime | None = None
    finished_at: datetime | None = None
    error_message: str | None = None
    node_count: int = 0


class ExecutionDetailResponse(BaseModel):
    id: str
    pipeline_id: str
    pipeline_name: str
    status: str
    input_data: dict[str, Any] = Field(default_factory=dict)
    started_at: datetime | None = None
    finished_at: datetime | None = None
    error_message: str | None = None
    node_executions: list[NodeExecutionResponse] = Field(default_factory=list)


class NodeLogsResponse(BaseModel):
    node_execution_id: str
    stdout: str
    stderr: str


class ArtifactContentResponse(BaseModel):
    id: str
    filename: str
    mime_type: str
    size_bytes: int
    content: str | None = None
