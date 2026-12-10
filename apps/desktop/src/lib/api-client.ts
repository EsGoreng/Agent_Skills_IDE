import type {
  ApprovalItem,
  ArtifactContentResult,
  DeleteResult,
  EffortLevel,
  EngineConnection,
  ExecutionDetail,
  ExecutionStreamEvent,
  ExecutionSummary,
  NodeLogsResult,
  OutputFormat,
  PermissionProfile,
  PipelineDocument,
  PipelineEdgeData,
  PipelineExportResult,
  PipelineNodeData,
  PipelineSummary,
  PipelineValidationResult,
  ProjectImportResult,
  ProjectSettings,
  ProjectSummary,
  ProviderInfo,
  ProviderLogEntry,
  ProviderTestResult,
  ReindexResult,
  SkillDocument,
  SkillImportPreview,
  SkillSummary,
  SkillTemplate,
  SkillTestResult,
  SkillValidationResult,
} from "@/types/vsp";

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);
}

let cachedConnection: EngineConnection | null = null;

export async function resolveEngineConnection(): Promise<EngineConnection> {
  if (cachedConnection) {
    return cachedConnection;
  }

  if (isTauriRuntime()) {
    const { invoke } = await import("@tauri-apps/api/core");
    const info = await invoke<{ baseUrl: string; token: string }>("get_engine_connection");
    cachedConnection = {
      baseUrl: info.baseUrl,
      token: info.token,
      mode: "tauri",
    };
    return cachedConnection;
  }

  cachedConnection = {
    baseUrl: process.env.NEXT_PUBLIC_ENGINE_URL ?? "http://127.0.0.1:8765",
    token: process.env.NEXT_PUBLIC_ENGINE_TOKEN ?? "vsp-dev-token",
    mode: "browser-dev",
  };
  return cachedConnection;
}

export function clearCachedEngineConnection(): void {
  cachedConnection = null;
}

export async function pickLocalDirectory(title: string): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const { open } = await import("@tauri-apps/plugin-dialog");
  const selected = await open({
    directory: true,
    multiple: false,
    title,
  });
  return typeof selected === "string" ? selected : null;
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const conn = await resolveEngineConnection();
  const headers = new Headers(init?.headers);
  headers.set("Authorization", `Bearer ${conn.token}`);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${conn.baseUrl}${path}`, {
    ...init,
    headers,
  });

  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const data = (await response.json()) as { detail?: string };
      if (data.detail) detail = data.detail;
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(detail, response.status);
  }

  return (await response.json()) as T;
}

export const vspApi = {
  health: () => apiFetch<{ status: string; version: string }>("/api/v1/health"),

  listProjects: () => apiFetch<ProjectSummary[]>("/api/v1/projects"),

  createProject: (payload: {
    name: string;
    description: string;
    parent_dir: string;
    folder_name?: string;
  }) =>
    apiFetch<ProjectSummary>("/api/v1/projects", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  openProject: (root_path: string) =>
    apiFetch<ProjectSummary>("/api/v1/projects/open", {
      method: "POST",
      body: JSON.stringify({ root_path }),
    }),

  importProject: (payload: { root_path: string; name?: string }) =>
    apiFetch<ProjectImportResult>("/api/v1/projects/import", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  renameProject: (projectId: string, name: string) =>
    apiFetch<ProjectSummary>(`/api/v1/projects/${projectId}/rename`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    }),

  deleteProject: (projectId: string, deleteFiles = false, confirmDeleteFiles = false) =>
    apiFetch<{ deleted: boolean; files_deleted: boolean }>(
      `/api/v1/projects/${projectId}?delete_files=${deleteFiles}&confirm_delete_files=${confirmDeleteFiles}`,
      { method: "DELETE" },
    ),

  getProjectSettings: (projectId: string) =>
    apiFetch<ProjectSettings>(`/api/v1/projects/${projectId}/settings`),

  updateProjectSettings: (projectId: string, payload: ProjectSettings) =>
    apiFetch<ProjectSettings>(`/api/v1/projects/${projectId}/settings`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  reindexProject: (projectId: string) =>
    apiFetch<ReindexResult>(`/api/v1/projects/${projectId}/reindex`, {
      method: "POST",
    }),

  listSkillTemplates: () => apiFetch<SkillTemplate[]>("/api/v1/skills/templates"),

  validateSkill: (raw_markdown: string) =>
    apiFetch<SkillValidationResult>("/api/v1/skills/validate", {
      method: "POST",
      body: JSON.stringify({ raw_markdown }),
    }),

  listSkills: (projectId: string, query?: string) => {
    const qs = query ? `?q=${encodeURIComponent(query)}` : "";
    return apiFetch<SkillSummary[]>(`/api/v1/projects/${projectId}/skills${qs}`);
  },

  getSkill: (projectId: string, skillId: string) =>
    apiFetch<SkillDocument>(`/api/v1/projects/${projectId}/skills/${skillId}`),

  createSkill: (
    projectId: string,
    payload: {
      name: string;
      description: string;
      version: string;
      template_id: string;
      slug?: string;
    },
  ) =>
    apiFetch<SkillDocument>(`/api/v1/projects/${projectId}/skills`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateSkill: (projectId: string, skillId: string, raw_markdown: string) =>
    apiFetch<SkillDocument>(`/api/v1/projects/${projectId}/skills/${skillId}`, {
      method: "PUT",
      body: JSON.stringify({ raw_markdown }),
    }),

  deleteSkill: (projectId: string, skillId: string, force = false) =>
    apiFetch<DeleteResult>(`/api/v1/projects/${projectId}/skills/${skillId}?force=${force}`, {
      method: "DELETE",
    }),

  previewSkillImport: (projectId: string, source_path: string) =>
    apiFetch<SkillImportPreview>(`/api/v1/projects/${projectId}/skills/import/preview`, {
      method: "POST",
      body: JSON.stringify({ source_path }),
    }),

  importSkill: (
    projectId: string,
    payload: {
      source_path: string;
      slug?: string;
      overwrite?: boolean;
      confirmed_review: boolean;
    },
  ) =>
    apiFetch<SkillDocument>(`/api/v1/projects/${projectId}/skills/import`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  testSkill: (
    projectId: string,
    skillId: string,
    payload: {
      provider_id: string;
      user_input: string;
      permission_profile: PermissionProfile;
      timeout_seconds?: number;
      output_format?: OutputFormat;
    },
  ) =>
    apiFetch<SkillTestResult>(`/api/v1/projects/${projectId}/skills/${skillId}/test`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listProviders: (projectId: string) =>
    apiFetch<ProviderInfo[]>(`/api/v1/projects/${projectId}/providers`),

  detectProviders: (projectId: string) =>
    apiFetch<ProviderInfo[]>(`/api/v1/projects/${projectId}/providers/detect`, {
      method: "POST",
    }),

  createCustomProvider: (
    projectId: string,
    payload: {
      scope: "global" | "project";
      name: string;
      executable: string;
      permission_profile: PermissionProfile;
      timeout_seconds: number;
      working_dir?: string | null;
      default_args?: string[];
      args_template?: string[];
      use_stdin?: boolean;
    },
  ) =>
    apiFetch<ProviderInfo>(`/api/v1/projects/${projectId}/providers/custom`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateProvider: (
    projectId: string,
    providerId: string,
    payload: {
      scope: "global" | "project";
      name?: string;
      executable?: string;
      enabled?: boolean;
      permission_profile?: PermissionProfile;
      timeout_seconds?: number;
      working_dir?: string | null;
      default_args?: string[];
      model?: string | null;
      effort?: EffortLevel | null;
      args_template?: string[];
      use_stdin?: boolean;
    },
  ) =>
    apiFetch<ProviderInfo>(`/api/v1/projects/${projectId}/providers/${providerId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteProviderOverride: (projectId: string, providerId: string) =>
    apiFetch<{ deleted: boolean }>(
      `/api/v1/projects/${projectId}/providers/${providerId}/override`,
      { method: "DELETE" },
    ),

  checkProviderStatus: (projectId: string, providerId: string) =>
    apiFetch<ProviderInfo>(`/api/v1/projects/${projectId}/providers/${providerId}/check`, {
      method: "POST",
    }),

  testProvider: (
    projectId: string,
    providerId: string,
    payload: {
      prompt: string;
      permission_profile?: PermissionProfile;
      timeout_seconds?: number;
      output_format?: OutputFormat;
    },
  ) =>
    apiFetch<ProviderTestResult>(`/api/v1/projects/${projectId}/providers/${providerId}/test`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listProviderLogs: (projectId: string, providerId: string, allProviders = false) =>
    apiFetch<ProviderLogEntry[]>(
      `/api/v1/projects/${projectId}/providers/${providerId}/logs?all_providers=${allProviders}`,
    ),

  listPipelines: (projectId: string) =>
    apiFetch<PipelineSummary[]>(`/api/v1/projects/${projectId}/pipelines`),

  getPipeline: (projectId: string, pipelineId: string) =>
    apiFetch<PipelineDocument>(`/api/v1/projects/${projectId}/pipelines/${pipelineId}`),

  createPipeline: (
    projectId: string,
    payload: { name: string; description: string; version: string; slug?: string },
  ) =>
    apiFetch<PipelineDocument>(`/api/v1/projects/${projectId}/pipelines`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  savePipeline: (
    projectId: string,
    pipelineId: string,
    payload: {
      name: string;
      description: string;
      version: string;
      nodes: PipelineNodeData[];
      edges: PipelineEdgeData[];
    },
  ) =>
    apiFetch<PipelineDocument>(`/api/v1/projects/${projectId}/pipelines/${pipelineId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deletePipeline: (projectId: string, pipelineId: string) =>
    apiFetch<{ deleted: boolean }>(`/api/v1/projects/${projectId}/pipelines/${pipelineId}`, {
      method: "DELETE",
    }),

  validatePipeline: (
    projectId: string,
    payload: { nodes: PipelineNodeData[]; edges: PipelineEdgeData[] },
  ) =>
    apiFetch<PipelineValidationResult>(`/api/v1/projects/${projectId}/pipelines/validate`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  importPipeline: (
    projectId: string,
    payload: {
      format: "yaml" | "json";
      content: string;
      slug?: string;
      overwrite?: boolean;
    },
  ) =>
    apiFetch<PipelineDocument>(`/api/v1/projects/${projectId}/pipelines/import`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  exportPipeline: (projectId: string, pipelineId: string, format: "yaml" | "json") =>
    apiFetch<PipelineExportResult>(
      `/api/v1/projects/${projectId}/pipelines/${pipelineId}/export?format=${format}`,
    ),

  listExecutions: (projectId: string) =>
    apiFetch<ExecutionSummary[]>(`/api/v1/projects/${projectId}/executions`),

  getExecution: (projectId: string, executionId: string) =>
    apiFetch<ExecutionDetail>(`/api/v1/projects/${projectId}/executions/${executionId}`),

  executePipeline: (
    projectId: string,
    pipelineId: string,
    payload: { input_data?: Record<string, unknown>; max_concurrency?: number } = {},
  ) =>
    apiFetch<ExecutionDetail>(`/api/v1/projects/${projectId}/pipelines/${pipelineId}/execute`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  cancelExecution: (projectId: string, executionId: string) =>
    apiFetch<ExecutionDetail>(`/api/v1/projects/${projectId}/executions/${executionId}/cancel`, {
      method: "POST",
    }),

  resumeExecution: (projectId: string, executionId: string, retryFailed = true) =>
    apiFetch<ExecutionDetail>(`/api/v1/projects/${projectId}/executions/${executionId}/resume`, {
      method: "POST",
      body: JSON.stringify({ retry_failed: retryFailed }),
    }),

  rerunExecution: (
    projectId: string,
    executionId: string,
    payload: { from_node_id?: string | null; retry_failed?: boolean } = {},
  ) =>
    apiFetch<ExecutionDetail>(`/api/v1/projects/${projectId}/executions/${executionId}/rerun`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getExecutionContext: (projectId: string, executionId: string) =>
    apiFetch<Record<string, unknown>>(
      `/api/v1/projects/${projectId}/executions/${executionId}/context`,
    ),

  failPausedExecution: (projectId: string, executionId: string) =>
    apiFetch<ExecutionDetail>(`/api/v1/projects/${projectId}/executions/${executionId}/fail`, {
      method: "POST",
    }),

  getNodeLogs: (projectId: string, executionId: string, nodeExecutionId: string) =>
    apiFetch<NodeLogsResult>(
      `/api/v1/projects/${projectId}/executions/${executionId}/nodes/${nodeExecutionId}/logs`,
    ),

  getArtifactContent: (projectId: string, executionId: string, artifactId: string) =>
    apiFetch<ArtifactContentResult>(
      `/api/v1/projects/${projectId}/executions/${executionId}/artifacts/${artifactId}`,
    ),

  listApprovals: (projectId: string, status?: string) => {
    const qs = status ? `?status=${encodeURIComponent(status)}` : "";
    return apiFetch<ApprovalItem[]>(`/api/v1/projects/${projectId}/approvals${qs}`);
  },

  decideApproval: (
    projectId: string,
    approvalId: string,
    decision: "approved" | "rejected",
    comment = "",
  ) =>
    apiFetch<ExecutionDetail>(`/api/v1/projects/${projectId}/approvals/${approvalId}/decide`, {
      method: "POST",
      body: JSON.stringify({ decision, comment }),
    }),
};

export async function connectExecutionEvents(
  executionId: string,
  onEvent: (event: ExecutionStreamEvent) => void,
): Promise<() => void> {
  const conn = await resolveEngineConnection();
  const wsBase = conn.baseUrl.replace(/^http/i, "ws");
  const url = `${wsBase}/api/v1/events?token=${encodeURIComponent(conn.token)}&execution_id=${encodeURIComponent(executionId)}`;
  const ws = new WebSocket(url);

  ws.onmessage = (msg) => {
    try {
      const parsed = JSON.parse(String(msg.data)) as ExecutionStreamEvent;
      if (parsed.type !== "heartbeat") {
        onEvent(parsed);
      }
    } catch {
      // ignore malformed event payload
    }
  };

  return () => {
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      ws.close();
    }
  };
}
