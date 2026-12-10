"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  addEdge,
  useReactFlow,
  type Connection,
  type OnEdgesChange,
  type OnNodesChange,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FilePlus2,
  Import,
  LayoutGrid,
  Play,
  Plus,
  Redo2,
  Save,
  ShieldCheck,
  Trash2,
  Undo2,
} from "lucide-react";
import { NodeInspectorPanel } from "@/features/pipeline/NodeInspectorPanel";
import {
  CreatePipelineModal,
  ExportPipelineModal,
  ImportPipelineModal,
} from "@/features/pipeline/PipelineModals";
import { PipelineGroupNode, PipelineNodeCard } from "@/features/pipeline/PipelineNodeCard";
import {
  NODE_PALETTE,
  UndoRedoHistory,
  apiEdgesToFlow,
  apiNodesToFlow,
  applyDagreAutoLayout,
  defaultConfigForNodeType,
  flowEdgesToApi,
  flowNodesToApi,
  isValidFlowConnection,
  type VspFlowEdge,
  type VspFlowNode,
} from "@/features/pipeline/pipeline-utils";
import type {
  PipelineDocument,
  PipelineEdgeData,
  PipelineExportResult,
  PipelineNodeData,
  PipelineNodeType,
  PipelineSummary,
  PipelineValidationResult,
  ProjectSummary,
  ProviderInfo,
  SkillSummary,
} from "@/types/vsp";

interface PipelineWorkspaceProps {
  project: ProjectSummary | null;
  pipelines: PipelineSummary[];
  selectedPipeline: PipelineDocument | null;
  skills: SkillSummary[];
  providers: ProviderInfo[];
  onSelectPipeline: (pipelineId: string) => void;
  onCreatePipeline: (payload: {
    name: string;
    description: string;
    version: string;
    slug?: string;
  }) => Promise<void>;
  onSavePipeline: (
    pipelineId: string,
    payload: {
      name: string;
      description: string;
      version: string;
      nodes: PipelineNodeData[];
      edges: PipelineEdgeData[];
    },
  ) => Promise<PipelineDocument>;
  onDeletePipeline: (pipelineId: string) => Promise<void>;
  onValidatePipeline: (payload: {
    nodes: PipelineNodeData[];
    edges: PipelineEdgeData[];
  }) => Promise<PipelineValidationResult>;
  onImportPipeline: (payload: {
    format: "yaml" | "json";
    content: string;
    slug?: string;
    overwrite: boolean;
  }) => Promise<void>;
  onExportPipeline: (pipelineId: string, format: "yaml" | "json") => Promise<PipelineExportResult>;
  onRunPipeline?: (pipelineId: string, inputData: Record<string, unknown>) => Promise<void>;
}

const NODE_TYPES = {
  vspNode: PipelineNodeCard,
  vspGroup: PipelineGroupNode,
};

function newNodeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `node-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

function PipelineCanvasInner({
  project,
  pipelines,
  selectedPipeline,
  skills,
  providers,
  onSelectPipeline,
  onCreatePipeline,
  onSavePipeline,
  onDeletePipeline,
  onValidatePipeline,
  onImportPipeline,
  onExportPipeline,
  onRunPipeline,
}: PipelineWorkspaceProps) {
  const { screenToFlowPosition } = useReactFlow();
  const historyRef = useRef(new UndoRedoHistory());

  const [nodes, setNodes] = useState<VspFlowNode[]>([]);
  const [edges, setEdges] = useState<VspFlowEdge[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [validation, setValidation] = useState<PipelineValidationResult | null>(null);

  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [validating, setValidating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [exported, setExported] = useState<PipelineExportResult | null>(null);

  useEffect(() => {
    if (selectedPipeline) {
      setNodes(apiNodesToFlow(selectedPipeline.nodes));
      setEdges(apiEdgesToFlow(selectedPipeline.edges));
      setValidation(selectedPipeline.validation);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setDirty(false);
      setErrorMessage(null);
      historyRef.current.clear();
    } else {
      setNodes([]);
      setEdges([]);
      setValidation(null);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setDirty(false);
      historyRef.current.clear();
    }
  }, [selectedPipeline]);

  const errorNodeIds = useMemo(() => {
    const set = new Set<string>();
    for (const err of validation?.errors ?? []) {
      if (err.node_id) set.add(err.node_id);
    }
    return set;
  }, [validation]);

  const decoratedNodes = useMemo(
    () =>
      nodes.map((n) => ({
        ...n,
        data: { ...n.data, hasError: errorNodeIds.has(n.id) },
      })),
    [nodes, errorNodeIds],
  );

  const pushSnapshot = useCallback(() => {
    historyRef.current.push({ nodes, edges });
  }, [nodes, edges]);

  const handleNodesChange: OnNodesChange<VspFlowNode> = useCallback((changes) => {
    setNodes((prev) => {
      const next = changes.applyTo(prev);
      if (next.length !== prev.length) {
        setDirty(true);
      }
      return next;
    });
  }, []);

  const handleEdgesChange: OnEdgesChange<VspFlowEdge> = useCallback((changes) => {
    setEdges((prev) => {
      const next = changes.applyTo(prev);
      if (next.length !== prev.length) {
        setDirty(true);
      }
      return next;
    });
  }, []);

  const handleConnect = useCallback(
    (conn: Connection) => {
      if (!isValidFlowConnection(conn, nodes, edges)) {
        setErrorMessage("Incompatible or duplicate node connection blocked.");
        setTimeout(() => setErrorMessage(null), 2500);
        return;
      }
      pushSnapshot();
      const label =
        conn.sourceHandle === "true" || conn.sourceHandle === "false"
          ? conn.sourceHandle
          : undefined;
      setEdges((prev) =>
        addEdge(
          {
            ...conn,
            id: `edge-${newNodeId()}`,
            label,
            data: { mapping: {} },
          },
          prev,
        ),
      );
      setDirty(true);
    },
    [nodes, edges, pushSnapshot],
  );

  const addNodeAtPosition = useCallback(
    (type: PipelineNodeType, position: { x: number; y: number }) => {
      pushSnapshot();
      const labelMap: Record<PipelineNodeType, string> = {
        prompt: "Prompt",
        skill: "Skill Step",
        agent: "Agent Step",
        script: "Script Step",
        approval: "Human Approval",
        condition: "Condition",
        merge: "Merge",
        foreach: "ForEach",
        loop: "Loop",
        group: "Node Group",
      };
      const newNode: VspFlowNode = {
        id: newNodeId(),
        type: type === "group" ? "vspGroup" : "vspNode",
        position,
        style: type === "group" ? { width: 420, height: 260 } : undefined,
        data: {
          nodeType: type,
          label: `${labelMap[type]} ${nodes.length + 1}`,
          skillId: type === "skill" ? (skills[0]?.id ?? null) : null,
          providerId:
            type === "skill" || type === "agent"
              ? (providers.find((p) => p.enabled && p.status.installed)?.id ??
                providers[0]?.id ??
                null)
              : null,
          config: defaultConfigForNodeType(type),
        },
      };
      setNodes((prev) => (type === "group" ? [newNode, ...prev] : [...prev, newNode]));
      setSelectedNodeId(newNode.id);
      setSelectedEdgeId(null);
      setDirty(true);
    },
    [nodes.length, skills, providers, pushSnapshot],
  );

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      const nodeType = e.dataTransfer.getData("application/vsp-node-type") as PipelineNodeType;
      if (!nodeType) return;
      const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      addNodeAtPosition(nodeType, pos);
    },
    [screenToFlowPosition, addNodeAtPosition],
  );

  const handleUndo = useCallback(() => {
    const prev = historyRef.current.undo({ nodes, edges });
    if (!prev) return;
    setNodes(prev.nodes);
    setEdges(prev.edges);
    setDirty(true);
  }, [nodes, edges]);

  const handleRedo = useCallback(() => {
    const next = historyRef.current.redo({ nodes, edges });
    if (!next) return;
    setNodes(next.nodes);
    setEdges(next.edges);
    setDirty(true);
  }, [nodes, edges]);

  const handleAutoLayout = () => {
    pushSnapshot();
    setNodes((prev) => applyDagreAutoLayout(prev, edges));
    setDirty(true);
  };

  const handleValidate = async () => {
    if (!selectedPipeline) return;
    setValidating(true);
    setErrorMessage(null);
    try {
      const result = await onValidatePipeline({
        nodes: flowNodesToApi(nodes),
        edges: flowEdgesToApi(edges),
      });
      setValidation(result);
      setStatusMessage(result.valid ? "DAG valid" : `${result.errors.length} validation error(s)`);
      setTimeout(() => setStatusMessage(null), 2500);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Validation request failed.");
    } finally {
      setValidating(false);
    }
  };

  const handleSave = useCallback(async () => {
    if (!selectedPipeline) return;
    setSaving(true);
    setErrorMessage(null);
    try {
      const saved = await onSavePipeline(selectedPipeline.id, {
        name: selectedPipeline.name,
        description: selectedPipeline.description,
        version: selectedPipeline.version,
        nodes: flowNodesToApi(nodes),
        edges: flowEdgesToApi(edges),
      });
      setValidation(saved.validation);
      setDirty(false);
      setStatusMessage("Saved YAML");
      setTimeout(() => setStatusMessage(null), 2000);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to save pipeline.");
    } finally {
      setSaving(false);
    }
  }, [selectedPipeline, onSavePipeline, nodes, edges]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSave();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        if (document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "TEXTAREA") {
          e.preventDefault();
          handleUndo();
        }
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))
      ) {
        if (document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "TEXTAREA") {
          e.preventDefault();
          handleRedo();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleSave, handleUndo, handleRedo]);

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null;
  const selectedEdge = edges.find((e) => e.id === selectedEdgeId) ?? null;

  if (!project) {
    return (
      <div className="flex h-full flex-1 items-center justify-center p-8 text-center">
        <div className="max-w-md space-y-2 rounded-lg border border-[#252e3f] bg-[#11161f] p-6">
          <h3 className="text-sm font-semibold text-slate-100">No Active Project</h3>
          <p className="text-xs leading-relaxed text-slate-400">
            Create or open a project to design visual DAG workflows stored in{" "}
            <code>pipelines/*.yaml</code>.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      {/* Left Rail: Pipeline List & Node Palette */}
      <div className="flex w-64 shrink-0 flex-col border-r border-[#252e3f] bg-[#0e131b]">
        <div className="flex items-center justify-between border-b border-[#252e3f] px-3 py-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Pipelines ({pipelines.length})
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="flex items-center gap-1 rounded bg-sky-500/15 px-2 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              New
            </button>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              title="Import YAML/JSON"
              className="rounded border border-[#252e3f] bg-[#151b26] p-1 text-slate-300 hover:bg-[#1b2230]"
            >
              <Import className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="max-h-52 overflow-y-auto border-b border-[#252e3f] p-2">
          {pipelines.length === 0 ? (
            <div className="rounded border border-dashed border-[#252e3f] p-3 text-xs text-slate-400">
              No pipelines yet. Click <strong>New</strong> to start designing.
            </div>
          ) : (
            <ul className="space-y-1">
              {pipelines.map((p) => {
                const active = selectedPipeline?.id === p.id;
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => onSelectPipeline(p.id)}
                      className={`w-full rounded-md border px-2.5 py-2 text-left transition-colors ${
                        active
                          ? "border-sky-500/40 bg-[#17202e]"
                          : "border-transparent hover:border-[#252e3f] hover:bg-[#141a24]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`truncate text-xs font-medium ${
                            active ? "text-sky-300" : "text-slate-200"
                          }`}
                        >
                          {p.name}
                        </span>
                        {p.valid ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        ) : (
                          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center justify-between font-mono text-[10px] text-slate-500">
                        <span>{p.node_count} nodes</span>
                        <span>v{p.version}</span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Node Palette (FR-03.2) */}
        <div className="flex-1 overflow-y-auto p-3">
          <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Node Palette (Drag or Click)
          </div>
          <div className="space-y-1.5">
            {NODE_PALETTE.map((item) => (
              <div
                key={item.type}
                draggable={Boolean(selectedPipeline)}
                onDragStart={(e) => {
                  e.dataTransfer.setData("application/vsp-node-type", item.type);
                  e.dataTransfer.effectAllowed = "move";
                }}
                className="flex items-center justify-between rounded border border-[#252e3f] bg-[#11161f] px-2.5 py-2 text-xs hover:border-[#344158]"
              >
                <div>
                  <div className="font-medium text-slate-200">{item.label}</div>
                  <div className="text-[10px] text-slate-500">{item.summary}</div>
                </div>
                <button
                  type="button"
                  disabled={!selectedPipeline}
                  onClick={() =>
                    addNodeAtPosition(item.type, {
                      x: 120 + (nodes.length % 4) * 50,
                      y: 100 + (nodes.length % 5) * 45,
                    })
                  }
                  title={`Add ${item.label} node`}
                  className="rounded border border-[#252e3f] bg-[#171d28] p-1 text-slate-300 hover:bg-[#212b3d] disabled:opacity-40"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Center React Flow Canvas */}
      <div className="flex min-w-0 flex-1 flex-col bg-[#0b0e14]">
        {selectedPipeline ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#252e3f] bg-[#11161f] px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-100">{selectedPipeline.name}</span>
                <span className="font-mono text-[11px] text-slate-500">
                  {selectedPipeline.relative_path}
                </span>
                {dirty ? (
                  <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300">
                    Unsaved
                  </span>
                ) : null}
                {statusMessage ? (
                  <span className="text-[11px] text-sky-300">{statusMessage}</span>
                ) : null}
                {errorMessage ? (
                  <span className="text-[11px] text-rose-400">{errorMessage}</span>
                ) : null}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!historyRef.current.canUndo()}
                  onClick={handleUndo}
                  title="Undo (Ctrl+Z)"
                  className="rounded border border-[#252e3f] bg-[#151b26] p-1.5 text-slate-300 hover:bg-[#1c2433] disabled:opacity-35"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!historyRef.current.canRedo()}
                  onClick={handleRedo}
                  title="Redo (Ctrl+Y)"
                  className="rounded border border-[#252e3f] bg-[#151b26] p-1.5 text-slate-300 hover:bg-[#1c2433] disabled:opacity-35"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleAutoLayout}
                  title="Auto Layout DAG"
                  className="flex items-center gap-1 rounded border border-[#252e3f] bg-[#151b26] px-2.5 py-1 text-xs text-slate-200 hover:bg-[#1c2433]"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  Layout
                </button>
                <button
                  type="button"
                  disabled={validating}
                  onClick={() => void handleValidate()}
                  className="flex items-center gap-1 rounded border border-[#344158] bg-[#171d28] px-2.5 py-1 text-xs text-slate-200 hover:bg-[#1f2736]"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-sky-400" />
                  {validating ? "Validating..." : "Validate"}
                </button>
                <button
                  type="button"
                  onClick={() => void onExportPipeline(selectedPipeline.id, "yaml").then(setExported)}
                  title="Export YAML / JSON"
                  className="flex items-center gap-1 rounded border border-[#252e3f] bg-[#151b26] px-2.5 py-1 text-xs text-slate-200 hover:bg-[#1c2433]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="flex items-center gap-1 rounded bg-sky-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? "Saving..." : "Save"}
                </button>
                {onRunPipeline ? (
                  <button
                    type="button"
                    disabled={dirty || Boolean(validation && !validation.valid)}
                    onClick={() => void onRunPipeline(selectedPipeline.id, {})}
                    title={
                      dirty
                        ? "Save pipeline before running"
                        : validation && !validation.valid
                          ? "Fix graph validation errors before running"
                          : "Execute pipeline"
                    }
                    className="flex items-center gap-1 rounded bg-emerald-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Run
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => void onDeletePipeline(selectedPipeline.id)}
                  title="Delete Pipeline"
                  className="rounded border border-[#252e3f] bg-[#151b26] p-1.5 text-slate-400 hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {validation && !validation.valid ? (
              <div className="border-b border-rose-500/30 bg-rose-500/10 px-4 py-1.5 text-xs text-rose-200">
                <strong>Graph Validation Errors:</strong>{" "}
                {validation.errors.map((err) => err.message).join(" • ")}
              </div>
            ) : validation && validation.warnings.length > 0 ? (
              <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-xs text-amber-200">
                <strong>Warnings:</strong>{" "}
                {validation.warnings.map((w) => w.message).join(" • ")}
              </div>
            ) : null}

            <div className="flex min-h-0 flex-1 overflow-hidden">
              <div
                className="min-w-0 flex-1"
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                }}
                onDrop={handleDrop}
              >
                <ReactFlow
                  nodes={decoratedNodes}
                  edges={edges}
                  nodeTypes={NODE_TYPES}
                  onNodesChange={handleNodesChange}
                  onEdgesChange={handleEdgesChange}
                  onNodeDragStop={() => setDirty(true)}
                  onConnect={handleConnect}
                  onNodeClick={(_, node) => {
                    setSelectedNodeId(node.id);
                    setSelectedEdgeId(null);
                  }}
                  onEdgeClick={(_, edge) => {
                    setSelectedEdgeId(edge.id);
                    setSelectedNodeId(null);
                  }}
                  onPaneClick={() => {
                    setSelectedNodeId(null);
                    setSelectedEdgeId(null);
                  }}
                  fitView
                >
                  <Background gap={20} size={1} color="#1e2636" />
                  <Controls />
                  <MiniMap
                    pannable
                    zoomable
                    nodeColor="#38bdf8"
                    maskColor="rgba(11, 14, 20, 0.7)"
                  />
                </ReactFlow>
              </div>

              {/* Node / Edge Inspector Sidebar */}
              <div className="w-72 shrink-0 overflow-y-auto border-l border-[#252e3f] bg-[#11161f] p-3.5">
                <div className="mb-3 border-b border-[#252e3f] pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Node / Edge Inspector
                </div>
                <NodeInspectorPanel
                  selectedNode={selectedNode}
                  selectedEdge={selectedEdge}
                  allNodes={nodes}
                  skills={skills}
                  providers={providers}
                  onUpdateNode={(nodeId, updater) => {
                    pushSnapshot();
                    setNodes((prev) => prev.map((n) => (n.id === nodeId ? updater(n) : n)));
                    setDirty(true);
                  }}
                  onUpdateEdge={(edgeId, mapping) => {
                    pushSnapshot();
                    setEdges((prev) =>
                      prev.map((e) => (e.id === edgeId ? { ...e, data: { mapping } } : e)),
                    );
                    setDirty(true);
                  }}
                  onDeleteNode={(nodeId) => {
                    pushSnapshot();
                    setNodes((prev) => prev.filter((n) => n.id !== nodeId));
                    setEdges((prev) =>
                      prev.filter((e) => e.source !== nodeId && e.target !== nodeId),
                    );
                    setSelectedNodeId(null);
                    setDirty(true);
                  }}
                  onDeleteEdge={(edgeId) => {
                    pushSnapshot();
                    setEdges((prev) => prev.filter((e) => e.id !== edgeId));
                    setSelectedEdgeId(null);
                    setDirty(true);
                  }}
                />
              </div>
            </div>
          </>
        ) : (
          <div className="flex h-full items-center justify-center p-8 text-center">
            <div className="max-w-sm space-y-3">
              <p className="text-sm font-medium text-slate-200">Select or Create a Pipeline</p>
              <p className="text-xs leading-relaxed text-slate-400">
                Design multi-agent workflows visually with Skill, Agent, Script, Condition, Merge,
                and Human Approval nodes.
              </p>
              <div className="flex justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="rounded bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                >
                  New Pipeline
                </button>
                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  className="rounded border border-[#252e3f] bg-[#151b26] px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1c2433]"
                >
                  Import YAML / JSON
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <CreatePipelineModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreate={onCreatePipeline}
      />

      <ImportPipelineModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImport={onImportPipeline}
      />

      <ExportPipelineModal
        exported={exported}
        onClose={() => setExported(null)}
        onSwitchFormat={(fmt) => {
          if (selectedPipeline) {
            void onExportPipeline(selectedPipeline.id, fmt).then(setExported);
          }
        }}
      />
    </div>
  );
}

export function PipelineWorkspace(props: PipelineWorkspaceProps) {
  return (
    <ReactFlowProvider>
      <PipelineCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
