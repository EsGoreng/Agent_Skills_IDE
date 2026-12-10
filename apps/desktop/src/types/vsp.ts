export type WorkspaceTab = "skills" | "pipelines" | "providers" | "executions";

export interface EngineConnection {
  baseUrl: string;
  token: string;
  mode: "tauri" | "browser-dev";
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  root_path: string;
  created_at: string;
  updated_at: string;
  skill_count: number;
  pipeline_count: number;
}

export interface ProjectSettings {
  name: string;
  description: string;
  default_provider: string | null;
  max_concurrency: number;
  extra: Record<string, unknown>;
}

export interface ProjectImportResult {
  project: ProjectSummary;
  indexed_skills: number;
  indexed_pipelines: number;
  security_warnings: string[];
  discovered_scripts: string[];
}

export interface ReindexResult {
  project_id: string;
  indexed_skills: number;
  indexed_pipelines: number;
  updated_skills: number;
  removed_skills: number;
}

export interface SkillSection {
  id: string;
  title: string;
  content: string;
}

export interface SkillFrontmatter {
  name: string;
  description: string;
  version: string;
  tags: string[];
  extra: Record<string, unknown>;
}

export interface ValidationIssue {
  severity: "error" | "warning";
  field: string;
  message: string;
  line: number | null;
}

export interface SkillValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface SkillSummary {
  id: string;
  project_id: string;
  slug: string;
  name: string;
  description: string;
  path: string;
  relative_path: string;
  version: string;
  checksum: string;
  created_at: string;
  valid: boolean;
}

export interface SkillDocument {
  id: string;
  project_id: string;
  slug: string;
  name: string;
  description: string;
  path: string;
  relative_path: string;
  version: string;
  checksum: string;
  created_at: string;
  raw_markdown: string;
  frontmatter: SkillFrontmatter;
  preamble: string;
  sections: SkillSection[];
  parse_status: "ok" | "warning" | "invalid_frontmatter";
  parse_error: string | null;
  validation: SkillValidationResult;
  referenced_by_pipelines: string[];
}

export interface SkillTemplate {
  id: string;
  label: string;
  description: string;
  default_version: string;
  raw_markdown: string;
}

export interface SkillImportPreview {
  source_path: string;
  slug: string;
  raw_markdown: string;
  frontmatter: SkillFrontmatter;
  parse_status: "ok" | "warning" | "invalid_frontmatter";
  parse_error: string | null;
  validation: SkillValidationResult;
  extra_files: string[];
  security_warnings: string[];
}

export interface DeleteResult {
  deleted: boolean;
  warnings: string[];
  referenced_by_pipelines: string[];
}

export type PermissionProfile = "read-only" | "workspace-write" | "full-access";
export type OutputFormat = "text" | "json" | "stream-json";
export type EffortLevel = "none" | "low" | "medium" | "high" | "xhigh" | "max";

export interface ProviderCapabilities {
  non_interactive: boolean;
  structured_output: boolean;
  session_resume: boolean;
  tool_restriction: boolean;
  auth_check: boolean;
  stdin_prompt: boolean;
}

export interface ProviderStatus {
  installed: boolean;
  executable_path: string | null;
  source: "configured" | "path" | "common_location" | "missing";
  version: string | null;
  auth_supported: boolean;
  authenticated: boolean | null;
  auth_details: string;
  checked_at: string | null;
}

export interface ProviderInfo {
  id: string;
  global_key: string;
  name: string;
  adapter_type: string;
  executable: string;
  enabled: boolean;
  optional: boolean;
  scope: "global" | "project_override" | "project_custom";
  permission_profile: PermissionProfile;
  timeout_seconds: number;
  working_dir: string | null;
  default_args: string[];
  model: string | null;
  effort?: EffortLevel | null;
  args_template: string[];
  use_stdin: boolean;
  capabilities: ProviderCapabilities;
  status: ProviderStatus;
}

export interface ProviderLogEntry {
  id: string;
  provider_id: string;
  provider_name: string;
  kind: "provider_test" | "skill_test";
  skill_name: string | null;
  command_preview: string;
  exit_code: number;
  timed_out: boolean;
  duration_ms: number;
  stdout: string;
  stderr: string;
  created_at: string;
}

export interface ProviderTestResult {
  success: boolean;
  provider_id: string;
  exit_code: number;
  timed_out: boolean;
  duration_ms: number;
  command_preview: string;
  parsed_text: string;
  structured_json: Record<string, unknown> | unknown[] | null;
  stdout: string;
  stderr: string;
  log_entry: ProviderLogEntry;
}

export interface SkillTestResult {
  success: boolean;
  skill_id: string;
  skill_name: string;
  provider_id: string;
  provider_name: string;
  permission_profile: PermissionProfile;
  exit_code: number;
  timed_out: boolean;
  duration_ms: number;
  command_preview: string;
  parsed_text: string;
  structured_json: Record<string, unknown> | unknown[] | null;
  stdout: string;
  stderr: string;
  log_entry: ProviderLogEntry;
}

export type PipelineNodeType =
  | "prompt"
  | "skill"
  | "agent"
  | "script"
  | "approval"
  | "condition"
  | "merge"
  | "foreach"
  | "loop"
  | "group";

export interface PipelineNodeData {
  id: string;
  node_type: PipelineNodeType;
  name: string;
  skill_id: string | null;
  provider_id: string | null;
  position_x: number;
  position_y: number;
  config: Record<string, unknown>;
}

export interface PipelineEdgeData {
  id: string;
  source_node_id: string;
  target_node_id: string;
  source_handle: string;
  target_handle: string;
  mapping: Record<string, string>;
}

export interface PipelineGraphIssue {
  severity: "error" | "warning";
  code: string;
  message: string;
  node_id: string | null;
  edge_id: string | null;
}

export interface PipelineValidationResult {
  valid: boolean;
  errors: PipelineGraphIssue[];
  warnings: PipelineGraphIssue[];
  topological_order: string[];
}

export interface PipelineSummary {
  id: string;
  project_id: string;
  slug: string;
  name: string;
  description: string;
  definition_path: string;
  relative_path: string;
  version: string;
  created_at: string;
  node_count: number;
  edge_count: number;
  valid: boolean;
}

export interface PipelineDocument {
  id: string;
  project_id: string;
  slug: string;
  name: string;
  description: string;
  definition_path: string;
  relative_path: string;
  version: string;
  created_at: string;
  nodes: PipelineNodeData[];
  edges: PipelineEdgeData[];
  validation: PipelineValidationResult;
  raw_yaml: string;
}

export interface PipelineExportResult {
  pipeline_id: string;
  name: string;
  format: "yaml" | "json";
  content: string;
  filename: string;
}

export type PipelineExecutionStatus =
  | "pending"
  | "running"
  | "paused"
  | "cancelling"
  | "succeeded"
  | "failed"
  | "cancelled";

export type NodeExecutionStatus =
  | "pending"
  | "queued"
  | "running"
  | "waiting_approval"
  | "retrying"
  | "succeeded"
  | "failed"
  | "skipped"
  | "cancelled";

export interface ArtifactInfo {
  id: string;
  node_execution_id: string;
  file_path: string;
  relative_path: string;
  filename: string;
  mime_type: string;
}

export interface ApprovalItem {
  id: string;
  execution_id: string;
  pipeline_name: string;
  node_execution_id: string;
  node_id: string;
  node_name: string;
  message: string;
  require_comment: boolean;
  status: string;
  decision: string | null;
  requested_at: string;
  decided_at: string | null;
  upstream_summary: string;
}

export interface NodeExecutionDetail {
  id: string;
  execution_id: string;
  node_id: string;
  node_name: string;
  node_type: string;
  status: NodeExecutionStatus;
  process_id: number | null;
  stdout_path: string | null;
  stderr_path: string | null;
  input_data: Record<string, unknown>;
  output_data: Record<string, unknown>;
  started_at: string | null;
  finished_at: string | null;
  artifacts: ArtifactInfo[];
  approvals: ApprovalItem[];
}

export interface ExecutionSummary {
  id: string;
  pipeline_id: string;
  pipeline_name: string;
  status: PipelineExecutionStatus;
  started_at: string | null;
  finished_at: string | null;
  error_message: string | null;
  node_count: number;
}

export interface ExecutionDetail {
  id: string;
  pipeline_id: string;
  pipeline_name: string;
  status: PipelineExecutionStatus;
  input_data: Record<string, unknown>;
  started_at: string | null;
  finished_at: string | null;
  error_message: string | null;
  node_executions: NodeExecutionDetail[];
}

export interface NodeLogsResult {
  node_execution_id: string;
  stdout: string;
  stderr: string;
}

export interface ArtifactContentResult {
  id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  content: string | null;
}

export interface ExecutionStreamEvent {
  type: string;
  execution_id?: string;
  node_id?: string;
  node_execution_id?: string;
  status?: string;
  stream?: "stdout" | "stderr";
  line?: string;
  process_id?: number;
  approval_id?: string;
  node_name?: string;
  message?: string;
  error_message?: string;
}
