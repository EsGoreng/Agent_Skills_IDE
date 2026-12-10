"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  Boxes,
  CheckCircle2,
  FolderGit2,
  GitBranch,
  Layers,
  TerminalSquare,
} from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { validateRequired } from "@/lib/form-validation";
import {
  CreateProjectModal,
  DeleteProjectModal,
  OpenOrImportProjectModal,
  ProjectSettingsModal,
} from "@/features/projects/ProjectModals";
import { ProjectSidebar } from "@/features/projects/ProjectSidebar";
import { ExecutionsWorkspace } from "@/features/executions/ExecutionsWorkspace";
import { PipelineWorkspace } from "@/features/pipeline/PipelineWorkspace";
import { ProvidersWorkspace } from "@/features/providers/ProvidersWorkspace";
import { SkillsWorkspace } from "@/features/skills/SkillsWorkspace";
import { connectExecutionEvents, vspApi } from "@/lib/api-client";
import type { ParsedSkillModel } from "@/lib/skill-document";
import type {
  ApprovalItem,
  ExecutionDetail,
  ExecutionSummary,
  PipelineDocument,
  PipelineSummary,
  ProjectSettings,
  ProjectSummary,
  ProviderInfo,
  ProviderLogEntry,
  SkillDocument,
  SkillSummary,
  SkillTemplate,
  WorkspaceTab,
} from "@/types/vsp";

const TABS: { id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "skills", label: "Skills", icon: Layers },
  { id: "pipelines", label: "Pipelines", icon: GitBranch },
  { id: "providers", label: "Providers", icon: TerminalSquare },
  { id: "executions", label: "Executions", icon: Activity },
];

export function IdeShell() {
  const [engineReady, setEngineReady] = useState<boolean>(false);
  const [engineError, setEngineError] = useState<string | null>(null);

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("skills");

  const [templates, setTemplates] = useState<SkillTemplate[]>([]);
  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSkill, setSelectedSkill] = useState<SkillDocument | null>(null);
  const [inspectorModel, setInspectorModel] = useState<ParsedSkillModel | null>(null);

  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
  const [providerLogs, setProviderLogs] = useState<ProviderLogEntry[]>([]);
  const [detectingProviders, setDetectingProviders] = useState(false);

  const [pipelines, setPipelines] = useState<PipelineSummary[]>([]);
  const [selectedPipeline, setSelectedPipeline] = useState<PipelineDocument | null>(null);

  const [executions, setExecutions] = useState<ExecutionSummary[]>([]);
  const [selectedExecution, setSelectedExecution] = useState<ExecutionDetail | null>(null);
  const [pendingApprovals, setPendingApprovals] = useState<ApprovalItem[]>([]);
  const [liveLogsByNode, setLiveLogsByNode] = useState<
    Record<string, { stdout: string; stderr: string }>
  >({});

  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [openProjectModal, setOpenProjectModal] = useState<"open" | "import" | null>(null);
  const [settingsTarget, setSettingsTarget] = useState<{
    project: ProjectSummary;
    settings: ProjectSettings;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectSummary | null>(null);
  const [renameTarget, setRenameTarget] = useState<ProjectSummary | null>(null);
  const [renameInput, setRenameInput] = useState("");
  const [renameError, setRenameError] = useState<string | undefined>(undefined);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  const refreshProjects = useCallback(async (preferredId?: string) => {
    const list = await vspApi.listProjects();
    setProjects(list);
    setActiveProjectId((current) => {
      if (preferredId && list.some((p) => p.id === preferredId)) return preferredId;
      if (current && list.some((p) => p.id === current)) return current;
      return list[0]?.id ?? null;
    });
  }, []);

  const refreshSkills = useCallback(async (projectId: string, query?: string) => {
    const list = await vspApi.listSkills(projectId, query);
    setSkills(list);
  }, []);

  const refreshProviders = useCallback(async (projectId: string, preferredId?: string) => {
    const list = await vspApi.listProviders(projectId);
    setProviders(list);
    setSelectedProviderId((current) => {
      if (preferredId && list.some((p) => p.id === preferredId)) return preferredId;
      if (current && list.some((p) => p.id === current)) return current;
      return list[0]?.id ?? null;
    });
  }, []);

  const refreshProviderLogs = useCallback(async (projectId: string, providerId: string) => {
    const list = await vspApi.listProviderLogs(projectId, providerId);
    setProviderLogs(list);
  }, []);

  const refreshPipelines = useCallback(async (projectId: string) => {
    const list = await vspApi.listPipelines(projectId);
    setPipelines(list);
  }, []);

  const refreshExecutions = useCallback(async (projectId: string) => {
    const [exList, apList] = await Promise.all([
      vspApi.listExecutions(projectId),
      vspApi.listApprovals(projectId, "pending"),
    ]);
    setExecutions(exList);
    setPendingApprovals(apList);
  }, []);

  const bootstrap = useCallback(async () => {
    setEngineError(null);
    try {
      await vspApi.health();
      setEngineReady(true);
      const [tplList] = await Promise.all([vspApi.listSkillTemplates(), refreshProjects()]);
      setTemplates(tplList);
    } catch (err) {
      setEngineReady(false);
      setEngineError(
        err instanceof Error
          ? err.message
          : "Unable to connect to the local Python workflow engine.",
      );
    }
  }, [refreshProjects]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (!activeProjectId || !engineReady) {
      setSkills([]);
      setSelectedSkill(null);
      setProviders([]);
      setSelectedProviderId(null);
      setProviderLogs([]);
      setPipelines([]);
      setSelectedPipeline(null);
      setExecutions([]);
      setSelectedExecution(null);
      setPendingApprovals([]);
      setLiveLogsByNode({});
      return;
    }
    void refreshSkills(activeProjectId, searchQuery);
    void refreshProviders(activeProjectId);
    void refreshPipelines(activeProjectId);
    void refreshExecutions(activeProjectId);
  }, [activeProjectId, engineReady, searchQuery, refreshSkills, refreshProviders, refreshPipelines, refreshExecutions]);

  const activeExecutionId = selectedExecution?.id ?? null;
  const activeExecutionStatus = selectedExecution?.status ?? null;

  useEffect(() => {
    if (!activeProjectId || !activeExecutionId || !engineReady) return;
    if (activeExecutionStatus !== "running" && activeExecutionStatus !== "pending" && activeExecutionStatus !== "cancelling") {
      return;
    }

    let closed = false;
    let disconnect: (() => void) | null = null;
    void connectExecutionEvents(activeExecutionId, (ev) => {
      if (closed) return;
      if (ev.type === "node.log" && ev.node_execution_id && ev.line) {
        const streamKey = ev.stream === "stderr" ? "stderr" : "stdout";
        const neId = ev.node_execution_id;
        const line = ev.line;
        setLiveLogsByNode((prev) => {
          const cur = prev[neId] ?? { stdout: "", stderr: "" };
          const maxChars = 200_000;
          const combined = cur[streamKey] + line;
          const bounded =
            combined.length > maxChars
              ? `[...truncated in-memory buffer; full log saved on disk...]\n${combined.slice(-maxChars)}`
              : combined;
          return {
            ...prev,
            [neId]: {
              ...cur,
              [streamKey]: bounded,
            },
          };
        });
      } else if (
        ev.type === "node.status" ||
        ev.type === "execution.status" ||
        ev.type === "approval.requested" ||
        ev.type === "approval.decided"
      ) {
        void vspApi.getExecution(activeProjectId, activeExecutionId).then(setSelectedExecution);
        void refreshExecutions(activeProjectId);
      }
    }).then((fn) => {
      if (closed) fn();
      else disconnect = fn;
    });

    const poller = setInterval(() => {
      void vspApi.getExecution(activeProjectId, activeExecutionId).then(setSelectedExecution);
      void refreshExecutions(activeProjectId);
    }, 1500);

    return () => {
      closed = true;
      disconnect?.();
      clearInterval(poller);
    };
  }, [activeProjectId, activeExecutionId, activeExecutionStatus, engineReady, refreshExecutions]);

  useEffect(() => {
    if (!activeProjectId || !selectedProviderId || !engineReady) {
      setProviderLogs([]);
      return;
    }
    void refreshProviderLogs(activeProjectId, selectedProviderId);
  }, [activeProjectId, selectedProviderId, engineReady, refreshProviderLogs]);

  const handleSelectProject = (projectId: string) => {
    setActiveProjectId(projectId);
    setSelectedSkill(null);
    setInspectorModel(null);
  };

  const handleSelectSkill = async (skillId: string) => {
    if (!activeProjectId) return;
    const doc = await vspApi.getSkill(activeProjectId, skillId);
    setSelectedSkill(doc);
  };

  const handleOpenSettings = async (project: ProjectSummary) => {
    const settings = await vspApi.getProjectSettings(project.id);
    setSettingsTarget({ project, settings });
  };

  const handleReindex = async (project: ProjectSummary) => {
    const result = await vspApi.reindexProject(project.id);
    await refreshProjects(project.id);
    await refreshSkills(project.id, searchQuery);
    if (selectedSkill) {
      try {
        const refreshed = await vspApi.getSkill(project.id, selectedSkill.id);
        setSelectedSkill(refreshed);
      } catch {
        setSelectedSkill(null);
      }
    }
    setBannerMessage(
      `Re-indexed ${result.indexed_skills} skill(s) and ${result.indexed_pipelines} pipeline(s).`,
    );
    setTimeout(() => setBannerMessage(null), 3000);
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      {/* Top IDE Header */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border bg-card px-4">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <Boxes className="size-4 text-primary" aria-hidden="true" />
            <span className="text-xs font-semibold text-foreground">
              Visual Skill Pipeline Designer
            </span>
          </div>

          <Separator orientation="vertical" className="h-4" />

          {/* Project Switcher (FR-01.6) */}
          <div className="flex items-center gap-2">
            <FolderGit2 className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <Select
              value={activeProjectId ?? "__none__"}
              onValueChange={(value) => {
                if (value !== "__none__") handleSelectProject(value);
              }}
              disabled={projects.length === 0}
            >
              <SelectTrigger aria-label="Active project switcher" size="sm" className="min-w-44 text-xs">
                <SelectValue placeholder="No project selected" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {projects.length === 0 ? (
                    <SelectItem value="__none__" disabled>
                      No project selected
                    </SelectItem>
                  ) : (
                    projects.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))
                  )}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Tab Bar */}
        <Tabs
          value={activeTab}
          onValueChange={(val) => setActiveTab(val as WorkspaceTab)}
          aria-label="Workspace views"
        >
          <TabsList>
            {TABS.map(({ id, label, icon: Icon }) => {
              const badge =
                id === "executions" && pendingApprovals.length > 0 ? pendingApprovals.length : 0;
              return (
                <TabsTrigger key={id} value={id} className="gap-1.5 px-3 text-xs">
                  <Icon className="size-3.5" aria-hidden="true" />
                  <span>{label}</span>
                  {badge > 0 ? (
                    <Badge variant="default" className="h-4 px-1.5 text-[10px]">
                      {badge}
                    </Badge>
                  ) : null}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </Tabs>

        {/* Engine Status */}
        <div className="flex items-center gap-3">
          {bannerMessage ? (
            <span role="status" className="text-xs text-primary">
              {bannerMessage}
            </span>
          ) : null}
          <div className="flex items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1 text-xs">
            <span
              className={`size-2 rounded-full ${engineReady ? "bg-emerald-400" : "bg-destructive"}`}
              aria-hidden="true"
            />
            <span className="text-foreground">
              {engineReady ? "Engine Connected" : "Engine Offline"}
            </span>
          </div>
        </div>
      </header>

      {engineError ? (
        <div className="flex items-center justify-between border-b border-destructive/40 bg-destructive/10 px-4 py-2 text-xs text-destructive">
          <span>
            <strong>Local Engine Unavailable:</strong> {engineError}
          </span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => void bootstrap()}
          >
            Retry Connection
          </Button>
        </div>
      ) : null}

      {/* Main Three-Pane IDE Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <ProjectSidebar
          projects={projects}
          activeProjectId={activeProjectId}
          onSelectProject={handleSelectProject}
          onOpenCreate={() => setCreateProjectOpen(true)}
          onOpenExisting={() => setOpenProjectModal("open")}
          onOpenImport={() => setOpenProjectModal("import")}
          onRenameProject={(proj) => {
            setRenameTarget(proj);
            setRenameInput(proj.name);
            setRenameError(undefined);
          }}
          onOpenSettings={(proj) => void handleOpenSettings(proj)}
          onReindexProject={(proj) => void handleReindex(proj)}
          onRequestDelete={(proj) => setDeleteTarget(proj)}
        />

        <main className="flex min-w-0 flex-1 overflow-hidden">
          {activeTab === "skills" ? (
            <SkillsWorkspace
              project={activeProject}
              skills={skills}
              templates={templates}
              providers={providers}
              selectedSkill={selectedSkill}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              onSelectSkill={(id) => void handleSelectSkill(id)}
              onCreateSkill={async (payload) => {
                if (!activeProjectId) return;
                const doc = await vspApi.createSkill(activeProjectId, payload);
                await refreshProjects(activeProjectId);
                await refreshSkills(activeProjectId, searchQuery);
                setSelectedSkill(doc);
              }}
              onSaveSkill={async (skillId, raw) => {
                if (!activeProjectId) return;
                const doc = await vspApi.updateSkill(activeProjectId, skillId, raw);
                setSelectedSkill(doc);
                await refreshSkills(activeProjectId, searchQuery);
              }}
              onReloadSkill={async (skillId) => {
                if (!activeProjectId) return;
                await vspApi.reindexProject(activeProjectId);
                const doc = await vspApi.getSkill(activeProjectId, skillId);
                setSelectedSkill(doc);
                await refreshSkills(activeProjectId, searchQuery);
              }}
              onDeleteSkill={async (skillId, force = false) => {
                if (!activeProjectId) {
                  return { deleted: false, warnings: [], referenced_by_pipelines: [] };
                }
                const res = await vspApi.deleteSkill(activeProjectId, skillId, force);
                if (res.deleted) {
                  setSelectedSkill(null);
                  setInspectorModel(null);
                  await refreshProjects(activeProjectId);
                  await refreshSkills(activeProjectId, searchQuery);
                }
                return res;
              }}
              onPreviewImport={async (sourcePath) => {
                if (!activeProjectId) throw new Error("No active project.");
                return vspApi.previewSkillImport(activeProjectId, sourcePath);
              }}
              onImportSkill={async (payload) => {
                if (!activeProjectId) return;
                const doc = await vspApi.importSkill(activeProjectId, payload);
                await refreshProjects(activeProjectId);
                await refreshSkills(activeProjectId, searchQuery);
                setSelectedSkill(doc);
              }}
              onTestSkill={async (skillId, payload) => {
                if (!activeProjectId) throw new Error("No active project.");
                const res = await vspApi.testSkill(activeProjectId, skillId, payload);
                if (selectedProviderId === payload.provider_id) {
                  await refreshProviderLogs(activeProjectId, payload.provider_id);
                }
                return res;
              }}
              onInspectorModelChange={setInspectorModel}
            />
          ) : activeTab === "providers" ? (
            <ProvidersWorkspace
              project={activeProject}
              providers={providers}
              selectedProviderId={selectedProviderId}
              logs={providerLogs}
              detecting={detectingProviders}
              onSelectProvider={(id) => setSelectedProviderId(id)}
              onDetectAll={async () => {
                if (!activeProjectId) return;
                setDetectingProviders(true);
                try {
                  const list = await vspApi.detectProviders(activeProjectId);
                  setProviders(list);
                  if (!selectedProviderId && list[0]) setSelectedProviderId(list[0].id);
                } finally {
                  setDetectingProviders(false);
                }
              }}
              onCreateCustom={async (payload) => {
                if (!activeProjectId) return;
                const created = await vspApi.createCustomProvider(activeProjectId, payload);
                await refreshProviders(activeProjectId, created.id);
              }}
              onSaveConfig={async (providerId, payload) => {
                if (!activeProjectId) return;
                const updated = await vspApi.updateProvider(activeProjectId, providerId, payload);
                await refreshProviders(activeProjectId, updated.id);
              }}
              onResetOverride={async (providerId) => {
                if (!activeProjectId) return;
                await vspApi.deleteProviderOverride(activeProjectId, providerId);
                await refreshProviders(activeProjectId);
              }}
              onCheckStatus={async (providerId) => {
                if (!activeProjectId) return;
                const updated = await vspApi.checkProviderStatus(activeProjectId, providerId);
                await refreshProviders(activeProjectId, updated.id);
              }}
              onTestProvider={async (providerId, payload) => {
                if (!activeProjectId) throw new Error("No active project.");
                const res = await vspApi.testProvider(activeProjectId, providerId, payload);
                await refreshProviderLogs(activeProjectId, providerId);
                return res;
              }}
            />
          ) : activeTab === "pipelines" ? (
            <PipelineWorkspace
              project={activeProject}
              pipelines={pipelines}
              selectedPipeline={selectedPipeline}
              skills={skills}
              providers={providers}
              onSelectPipeline={(id) => {
                if (!activeProjectId) return;
                void vspApi.getPipeline(activeProjectId, id).then(setSelectedPipeline);
              }}
              onCreatePipeline={async (payload) => {
                if (!activeProjectId) return;
                const doc = await vspApi.createPipeline(activeProjectId, payload);
                await refreshProjects(activeProjectId);
                await refreshPipelines(activeProjectId);
                setSelectedPipeline(doc);
              }}
              onSavePipeline={async (pipelineId, payload) => {
                if (!activeProjectId) throw new Error("No active project.");
                const saved = await vspApi.savePipeline(activeProjectId, pipelineId, payload);
                setSelectedPipeline(saved);
                await refreshPipelines(activeProjectId);
                return saved;
              }}
              onDeletePipeline={async (pipelineId) => {
                if (!activeProjectId) return;
                await vspApi.deletePipeline(activeProjectId, pipelineId);
                setSelectedPipeline(null);
                await refreshProjects(activeProjectId);
                await refreshPipelines(activeProjectId);
              }}
              onValidatePipeline={async (payload) => {
                if (!activeProjectId) throw new Error("No active project.");
                return vspApi.validatePipeline(activeProjectId, payload);
              }}
              onImportPipeline={async (payload) => {
                if (!activeProjectId) return;
                const doc = await vspApi.importPipeline(activeProjectId, payload);
                await refreshProjects(activeProjectId);
                await refreshPipelines(activeProjectId);
                setSelectedPipeline(doc);
              }}
              onExportPipeline={async (pipelineId, format) => {
                if (!activeProjectId) throw new Error("No active project.");
                return vspApi.exportPipeline(activeProjectId, pipelineId, format);
              }}
              onRunPipeline={async (pipelineId, inputData) => {
                if (!activeProjectId) return;
                setLiveLogsByNode({});
                const detail = await vspApi.executePipeline(activeProjectId, pipelineId, {
                  input_data: inputData,
                });
                setSelectedExecution(detail);
                await refreshExecutions(activeProjectId);
                setActiveTab("executions");
              }}
            />
          ) : (
            <ExecutionsWorkspace
              project={activeProject}
              executions={executions}
              selectedExecution={selectedExecution}
              pendingApprovals={pendingApprovals}
              liveLogsByNode={liveLogsByNode}
              onSelectExecution={(id) => {
                if (!activeProjectId) return;
                setLiveLogsByNode({});
                void vspApi.getExecution(activeProjectId, id).then(setSelectedExecution);
              }}
              onRefreshExecutions={async () => {
                if (!activeProjectId) return;
                await refreshExecutions(activeProjectId);
                if (selectedExecution) {
                  const detail = await vspApi.getExecution(activeProjectId, selectedExecution.id);
                  setSelectedExecution(detail);
                }
              }}
              onCancelExecution={async (executionId) => {
                if (!activeProjectId) return;
                const detail = await vspApi.cancelExecution(activeProjectId, executionId);
                setSelectedExecution(detail);
                await refreshExecutions(activeProjectId);
              }}
              onResumeExecution={async (executionId, retryFailed = true) => {
                if (!activeProjectId) return;
                const detail = await vspApi.resumeExecution(
                  activeProjectId,
                  executionId,
                  retryFailed,
                );
                setSelectedExecution(detail);
                await refreshExecutions(activeProjectId);
              }}
              onRerunExecution={async (executionId, fromNodeId = null) => {
                if (!activeProjectId) return;
                const detail = await vspApi.rerunExecution(activeProjectId, executionId, {
                  from_node_id: fromNodeId,
                  retry_failed: true,
                });
                setSelectedExecution(detail);
                await refreshExecutions(activeProjectId);
              }}
              onFailPausedExecution={async (executionId) => {
                if (!activeProjectId) return;
                const detail = await vspApi.failPausedExecution(activeProjectId, executionId);
                setSelectedExecution(detail);
                await refreshExecutions(activeProjectId);
              }}
              onDecideApproval={async (approvalId, decision, comment) => {
                if (!activeProjectId) return;
                const detail = await vspApi.decideApproval(
                  activeProjectId,
                  approvalId,
                  decision,
                  comment,
                );
                setSelectedExecution(detail);
                await refreshExecutions(activeProjectId);
              }}
              onLoadNodeLogs={async (executionId, nodeExecutionId) => {
                if (!activeProjectId) throw new Error("No active project.");
                return vspApi.getNodeLogs(activeProjectId, executionId, nodeExecutionId);
              }}
              onLoadArtifact={async (executionId, artifactId) => {
                if (!activeProjectId) throw new Error("No active project.");
                return vspApi.getArtifactContent(activeProjectId, executionId, artifactId);
              }}
            />
          )}
        </main>

        {/* Right Inspector Panel (SRS 10.1) */}
        {activeTab !== "pipelines" && activeTab !== "executions" ? (
          <aside className="flex h-full w-72 shrink-0 flex-col border-l border-border bg-card">
            <div className="border-b border-border px-3.5 py-2.5 text-xs font-medium text-muted-foreground">
              Inspector
            </div>

            <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-3.5 text-xs">
              {selectedSkill && inspectorModel ? (
                <>
                  <div className="flex flex-col gap-2">
                    <div className="text-xs font-medium text-muted-foreground">Skill Document</div>
                    <div className="flex flex-col gap-1.5 rounded-md border border-border bg-background p-3">
                      <div className="flex justify-between gap-2">
                        <span className="text-muted-foreground">Slug</span>
                        <span className="font-mono text-foreground">{selectedSkill.slug}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-muted-foreground">Version</span>
                        <span className="font-mono text-primary">
                          {inspectorModel.frontmatter.version || selectedSkill.version}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-muted-foreground">Sections</span>
                        <span className="font-mono text-foreground">
                          {inspectorModel.sections.length}
                        </span>
                      </div>
                      <Separator className="my-1" />
                      <div className="flex flex-col gap-0.5">
                        <span className="text-muted-foreground">Relative Path</span>
                        <span className="break-all font-mono text-xs text-foreground">
                          {selectedSkill.relative_path}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-muted-foreground">SHA-256 Checksum</span>
                        <span className="truncate font-mono text-xs text-muted-foreground">
                          {selectedSkill.checksum}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <div className="text-xs font-medium text-muted-foreground">Validation</div>
                    {inspectorModel.validation.valid &&
                    inspectorModel.validation.warnings.length === 0 ? (
                      <Alert>
                        <CheckCircle2 aria-hidden="true" />
                        <AlertDescription className="text-xs text-foreground">
                          Frontmatter and instructions are valid.
                        </AlertDescription>
                      </Alert>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {inspectorModel.validation.errors.map((err, i) => (
                          <Alert key={`err-${i}`} variant="destructive">
                            <AlertCircle aria-hidden="true" />
                            <AlertDescription className="text-xs">{err.message}</AlertDescription>
                          </Alert>
                        ))}
                        {inspectorModel.validation.warnings.map((warn, i) => (
                          <Alert key={`warn-${i}`}>
                            <AlertCircle aria-hidden="true" />
                            <AlertTitle className="text-xs">Warning</AlertTitle>
                            <AlertDescription className="text-xs">{warn.message}</AlertDescription>
                          </Alert>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-2">
                    <div className="text-xs font-medium text-muted-foreground">
                      Pipeline References
                    </div>
                    {selectedSkill.referenced_by_pipelines.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        Not referenced by any pipeline yet.
                      </p>
                    ) : (
                      <ul className="flex flex-col gap-1 rounded-md border border-border bg-background p-2.5 font-mono text-xs text-foreground">
                        {selectedSkill.referenced_by_pipelines.map((p) => (
                          <li key={p}>{p}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </>
              ) : activeProject ? (
                <div className="flex flex-col gap-3">
                  <div className="text-xs font-medium text-muted-foreground">Active Project</div>
                  <div className="flex flex-col gap-2 rounded-md border border-border bg-background p-3">
                    <div>
                      <div className="text-muted-foreground">Name</div>
                      <div className="font-medium text-foreground">{activeProject.name}</div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">Description</div>
                      <div className="text-foreground">
                        {activeProject.description || "No description"}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">Workspace Root</div>
                      <div className="break-all font-mono text-xs text-foreground">
                        {activeProject.root_path}
                      </div>
                    </div>
                    <div className="flex justify-between pt-1">
                      <span className="text-muted-foreground">Indexed Skills</span>
                      <span className="font-mono text-foreground">{activeProject.skill_count}</span>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleOpenSettings(activeProject)}
                  >
                    Edit .vsp/config.yaml
                  </Button>
                </div>
              ) : (
                <p className="text-muted-foreground">
                  Select a project or skill to inspect metadata, validation status, and checksums.
                </p>
              )}
            </div>
          </aside>
        ) : null}
      </div>

      {/* Project Modals */}
      <CreateProjectModal
        open={createProjectOpen}
        onClose={() => setCreateProjectOpen(false)}
        onSubmit={async (payload) => {
          const created = await vspApi.createProject(payload);
          await refreshProjects(created.id);
        }}
      />

      <OpenOrImportProjectModal
        mode={openProjectModal ?? "open"}
        open={openProjectModal !== null}
        onClose={() => setOpenProjectModal(null)}
        onOpenProject={async (rootPath) => {
          const opened = await vspApi.openProject(rootPath);
          await refreshProjects(opened.id);
        }}
        onImportProject={async (payload) => {
          const imported = await vspApi.importProject(payload);
          await refreshProjects(imported.project.id);
          return imported;
        }}
      />

      <ProjectSettingsModal
        project={settingsTarget?.project ?? null}
        settings={settingsTarget?.settings ?? null}
        open={settingsTarget !== null}
        onClose={() => setSettingsTarget(null)}
        onSave={async (projectId, payload) => {
          await vspApi.updateProjectSettings(projectId, payload);
          await refreshProjects(projectId);
        }}
      />

      <DeleteProjectModal
        project={deleteTarget}
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async (projectId, deleteFiles) => {
          await vspApi.deleteProject(projectId, deleteFiles, deleteFiles);
          setSelectedSkill(null);
          setInspectorModel(null);
          await refreshProjects();
        }}
      />

      <Modal
        open={renameTarget !== null}
        onClose={() => setRenameTarget(null)}
        title="Rename Project"
        subtitle="Updates the project registry and .vsp/config.yaml."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!renameTarget) return;
            const err = validateRequired(renameInput, "Project name");
            if (err) {
              setRenameError(err);
              return;
            }
            await vspApi.renameProject(renameTarget.id, renameInput.trim());
            await refreshProjects(renameTarget.id);
            setRenameTarget(null);
          }}
          noValidate
          className="flex flex-col gap-4"
        >
          <Field data-invalid={Boolean(renameError)}>
            <FieldLabel htmlFor="rename-project-input">Project Name</FieldLabel>
            <Input
              id="rename-project-input"
              value={renameInput}
              aria-invalid={Boolean(renameError)}
              onChange={(e) => {
                setRenameInput(e.target.value);
                if (renameError) setRenameError(undefined);
              }}
            />
            {renameError ? <FieldError>{renameError}</FieldError> : null}
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setRenameTarget(null)}>
              Cancel
            </Button>
            <Button type="submit">Save Name</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
