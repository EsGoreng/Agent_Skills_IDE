"use client";

import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  PauseCircle,
  Play,
  RefreshCw,
  ShieldAlert,
  Square,
  XCircle,
} from "lucide-react";
import { ApprovalDialog } from "@/features/executions/ApprovalDialog";
import type {
  ApprovalItem,
  ArtifactContentResult,
  ExecutionDetail,
  ExecutionSummary,
  NodeExecutionDetail,
  NodeLogsResult,
  ProjectSummary,
} from "@/types/vsp";

interface ExecutionsWorkspaceProps {
  project: ProjectSummary | null;
  executions: ExecutionSummary[];
  selectedExecution: ExecutionDetail | null;
  pendingApprovals: ApprovalItem[];
  liveLogsByNode: Record<string, { stdout: string; stderr: string }>;
  onSelectExecution: (executionId: string) => void;
  onRefreshExecutions: () => Promise<void>;
  onCancelExecution: (executionId: string) => Promise<void>;
  onResumeExecution: (executionId: string, retryFailed?: boolean) => Promise<void>;
  onRerunExecution?: (executionId: string, fromNodeId?: string | null) => Promise<void>;
  onFailPausedExecution: (executionId: string) => Promise<void>;
  onDecideApproval: (
    approvalId: string,
    decision: "approved" | "rejected",
    comment: string,
  ) => Promise<void>;
  onLoadNodeLogs: (executionId: string, nodeExecutionId: string) => Promise<NodeLogsResult>;
  onLoadArtifact: (executionId: string, artifactId: string) => Promise<ArtifactContentResult>;
}

const STATUS_BADGE: Record<string, string> = {
  pending: "border-slate-500/40 bg-slate-500/10 text-slate-300",
  queued: "border-slate-400/40 bg-slate-400/10 text-slate-200",
  running: "border-sky-500/40 bg-sky-500/15 text-sky-300",
  waiting_approval: "border-amber-500/40 bg-amber-500/15 text-amber-200",
  paused: "border-amber-500/40 bg-amber-500/15 text-amber-200",
  retrying: "border-amber-400/40 bg-amber-400/10 text-amber-200",
  cancelling: "border-rose-400/40 bg-rose-400/10 text-rose-200",
  succeeded: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  failed: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  skipped: "border-slate-600/40 bg-slate-700/20 text-slate-400",
  cancelled: "border-rose-500/40 bg-rose-500/10 text-rose-300",
};

function formatDuration(start: string | null, end: string | null): string {
  if (!start) return "—";
  const s = new Date(start).getTime();
  const e = end ? new Date(end).getTime() : Date.now();
  const ms = Math.max(0, e - s);
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

export function ExecutionsWorkspace({
  project,
  executions,
  selectedExecution,
  pendingApprovals,
  liveLogsByNode,
  onSelectExecution,
  onRefreshExecutions,
  onCancelExecution,
  onResumeExecution,
  onRerunExecution,
  onFailPausedExecution,
  onDecideApproval,
  onLoadNodeLogs,
  onLoadArtifact,
}: ExecutionsWorkspaceProps) {
  const [selectedNodeExecId, setSelectedNodeExecId] = useState<string | null>(null);
  const [diskLogs, setDiskLogs] = useState<NodeLogsResult | null>(null);
  const [artifactPreview, setArtifactPreview] = useState<ArtifactContentResult | null>(null);
  const [activeApproval, setActiveApproval] = useState<ApprovalItem | null>(null);

  useEffect(() => {
    if (selectedExecution?.node_executions.length) {
      setSelectedNodeExecId((prev) =>
        prev && selectedExecution.node_executions.some((ne) => ne.id === prev)
          ? prev
          : selectedExecution.node_executions[0].id,
      );
    } else {
      setSelectedNodeExecId(null);
    }
    setArtifactPreview(null);
  }, [selectedExecution]);

  useEffect(() => {
    if (!selectedExecution || !selectedNodeExecId) {
      setDiskLogs(null);
      return;
    }
    void onLoadNodeLogs(selectedExecution.id, selectedNodeExecId)
      .then(setDiskLogs)
      .catch(() => setDiskLogs(null));
  }, [selectedExecution, selectedNodeExecId, onLoadNodeLogs]);

  if (!project) {
    return (
      <div className="flex h-full flex-1 items-center justify-center p-8 text-center">
        <div className="max-w-md space-y-2 rounded-lg border border-[#252e3f] bg-[#11161f] p-6">
          <h3 className="text-sm font-semibold text-slate-100">No Active Project</h3>
          <p className="text-xs leading-relaxed text-slate-400">
            Select or create a project to run pipelines and inspect execution history.
          </p>
        </div>
      </div>
    );
  }

  const selectedNodeExec: NodeExecutionDetail | null =
    selectedExecution?.node_executions.find((ne) => ne.id === selectedNodeExecId) ?? null;

  const liveStream = selectedNodeExec ? liveLogsByNode[selectedNodeExec.id] : undefined;
  const stdoutText = liveStream?.stdout || diskLogs?.stdout || "";
  const stderrText = liveStream?.stderr || diskLogs?.stderr || "";

  const executionPendingApprovals = selectedExecution
    ? selectedExecution.node_executions
        .flatMap((ne) => ne.approvals)
        .filter((ap) => ap.status === "pending")
    : [];

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      {/* Execution History Rail */}
      <div className="flex w-72 shrink-0 flex-col border-r border-[#252e3f] bg-[#0e131b]">
        <div className="flex items-center justify-between border-b border-[#252e3f] px-3 py-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Executions ({executions.length})
          </span>
          <button
            type="button"
            onClick={() => void onRefreshExecutions()}
            title="Refresh Execution History"
            className="rounded border border-[#252e3f] bg-[#151b26] p-1 text-slate-300 hover:bg-[#1c2433]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>

        {pendingApprovals.length > 0 ? (
          <div className="border-b border-amber-500/30 bg-amber-500/10 p-2.5 text-xs">
            <div className="flex items-center justify-between font-semibold text-amber-200">
              <span>{pendingApprovals.length} Pending Approval(s)</span>
              <button
                type="button"
                onClick={() => setActiveApproval(pendingApprovals[0])}
                className="rounded bg-amber-400 px-2 py-0.5 text-[11px] font-semibold text-slate-950 hover:bg-amber-300"
              >
                Review
              </button>
            </div>
          </div>
        ) : null}

        <div className="flex-1 overflow-y-auto p-2">
          {executions.length === 0 ? (
            <div className="rounded border border-dashed border-[#252e3f] p-3 text-xs text-slate-400">
              No pipeline executions yet. Run a validated pipeline from the Pipelines tab.
            </div>
          ) : (
            <ul className="space-y-1">
              {executions.map((ex) => {
                const active = selectedExecution?.id === ex.id;
                return (
                  <li key={ex.id}>
                    <button
                      type="button"
                      onClick={() => onSelectExecution(ex.id)}
                      className={`w-full rounded-md border px-2.5 py-2 text-left transition-colors ${
                        active
                          ? "border-sky-500/40 bg-[#17202e]"
                          : "border-transparent hover:border-[#252e3f] hover:bg-[#141a24]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-medium text-slate-200">
                          {ex.pipeline_name}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                            STATUS_BADGE[ex.status] ?? STATUS_BADGE.pending
                          }`}
                        >
                          {ex.status}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-slate-500">
                        <span>{formatDuration(ex.started_at, ex.finished_at)}</span>
                        <span>
                          {ex.started_at
                            ? new Date(ex.started_at).toLocaleTimeString()
                            : "pending"}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Main Execution Monitor Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[#0b0e14]">
        {selectedExecution ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#252e3f] bg-[#11161f] px-4 py-2.5">
              <div className="flex items-center gap-2.5">
                <h2 className="text-sm font-semibold text-slate-100">
                  {selectedExecution.pipeline_name}
                </h2>
                <span
                  className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
                    STATUS_BADGE[selectedExecution.status] ?? STATUS_BADGE.pending
                  }`}
                >
                  {selectedExecution.status}
                </span>
                <span className="flex items-center gap-1 font-mono text-xs text-slate-400">
                  <Clock className="h-3.5 w-3.5" />
                  {formatDuration(selectedExecution.started_at, selectedExecution.finished_at)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {executionPendingApprovals.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setActiveApproval(executionPendingApprovals[0])}
                    className="flex items-center gap-1.5 rounded bg-amber-400 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-300"
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Review Approval
                  </button>
                ) : null}

                {selectedExecution.status === "paused" && executionPendingApprovals.length === 0 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void onResumeExecution(selectedExecution.id, true)}
                      className="flex items-center gap-1.5 rounded bg-emerald-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Resume / Retry
                    </button>
                    <button
                      type="button"
                      onClick={() => void onFailPausedExecution(selectedExecution.id)}
                      className="rounded border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-xs text-rose-200 hover:bg-rose-500/25"
                    >
                      Mark Failed
                    </button>
                  </>
                ) : null}

                {onRerunExecution &&
                ["failed", "cancelled", "succeeded", "paused"].includes(selectedExecution.status) &&
                executionPendingApprovals.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => void onRerunExecution(selectedExecution.id, null)}
                    className="flex items-center gap-1.5 rounded border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-xs font-medium text-sky-200 hover:bg-sky-500/25"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Re-run Failed
                  </button>
                ) : null}

                {["pending", "running", "paused"].includes(selectedExecution.status) ? (
                  <button
                    type="button"
                    onClick={() => void onCancelExecution(selectedExecution.id)}
                    className="flex items-center gap-1.5 rounded border border-rose-500/40 bg-rose-500/15 px-3 py-1 text-xs font-medium text-rose-200 hover:bg-rose-500/25"
                  >
                    <Square className="h-3 w-3" />
                    Cancel
                  </button>
                ) : null}
              </div>
            </div>

            {selectedExecution.error_message ? (
              <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-xs text-amber-200">
                {selectedExecution.error_message}
              </div>
            ) : null}

            <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[#252e3f] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
              {/* Node Status List */}
              <div className="overflow-y-auto p-3 lg:col-span-5">
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Node Executions
                </div>
                <ul className="space-y-1.5">
                  {selectedExecution.node_executions.map((ne) => {
                    const selected = ne.id === selectedNodeExec?.id;
                    return (
                      <li key={ne.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedNodeExecId(ne.id);
                            setArtifactPreview(null);
                          }}
                          className={`w-full rounded-md border px-3 py-2 text-left transition-colors ${
                            selected
                              ? "border-sky-500/40 bg-[#17202e]"
                              : "border-[#252e3f] bg-[#11161f] hover:bg-[#151c28]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <StatusIcon status={ne.status} />
                              <span className="truncate text-xs font-medium text-slate-100">
                                {ne.node_name}
                              </span>
                            </div>
                            <span
                              className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                                STATUS_BADGE[ne.status] ?? STATUS_BADGE.pending
                              }`}
                            >
                              {ne.status}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-slate-500">
                            <span>
                              {ne.node_type}
                              {ne.process_id ? ` • pid ${ne.process_id}` : ""}
                            </span>
                            <span>{formatDuration(ne.started_at, ne.finished_at)}</span>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* Logs & Artifacts Detail */}
              <div className="flex min-h-0 flex-col overflow-y-auto p-4 lg:col-span-7">
                {selectedNodeExec ? (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-xs font-semibold text-slate-100">
                          {selectedNodeExec.node_name}
                        </h3>
                        <p className="font-mono text-[11px] text-slate-500">
                          Type: {selectedNodeExec.node_type} • Status: {selectedNodeExec.status}
                        </p>
                      </div>
                      {onRerunExecution &&
                      ["failed", "cancelled", "succeeded", "paused"].includes(
                        selectedExecution.status,
                      ) &&
                      executionPendingApprovals.length === 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            void onRerunExecution(selectedExecution.id, selectedNodeExec.node_id)
                          }
                          className="rounded border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/25"
                        >
                          Re-run From This Node
                        </button>
                      ) : null}
                    </div>

                    <div>
                      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        stdout
                      </div>
                      <pre className="max-h-48 overflow-auto rounded border border-[#252e3f] bg-[#11161f] p-2.5 font-mono text-[11px] text-slate-200">
                        {stdoutText || "(empty)"}
                      </pre>
                    </div>

                    <div>
                      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        stderr
                      </div>
                      <pre className="max-h-36 overflow-auto rounded border border-[#252e3f] bg-[#11161f] p-2.5 font-mono text-[11px] text-rose-300">
                        {stderrText || "(empty)"}
                      </pre>
                    </div>

                    <div>
                      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Artifacts ({selectedNodeExec.artifacts.length})
                      </div>
                      {selectedNodeExec.artifacts.length === 0 ? (
                        <div className="rounded border border-dashed border-[#252e3f] p-3 text-xs text-slate-500">
                          No artifacts recorded for this node.
                        </div>
                      ) : (
                        <ul className="space-y-1">
                          {selectedNodeExec.artifacts.map((art) => (
                            <li key={art.id}>
                              <button
                                type="button"
                                onClick={() =>
                                  void onLoadArtifact(selectedExecution.id, art.id).then(
                                    setArtifactPreview,
                                  )
                                }
                                className="flex w-full items-center justify-between rounded border border-[#252e3f] bg-[#11161f] px-3 py-1.5 text-left text-xs hover:bg-[#171d28]"
                              >
                                <span className="flex items-center gap-2 font-mono text-sky-300">
                                  <FileText className="h-3.5 w-3.5" />
                                  {art.filename}
                                </span>
                                <span className="font-mono text-[10px] text-slate-500">
                                  {art.mime_type}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}

                      {artifactPreview ? (
                        <div className="mt-2 rounded border border-[#252e3f] bg-[#11161f] p-3">
                          <div className="mb-1.5 flex items-center justify-between font-mono text-[11px] text-slate-300">
                            <span>{artifactPreview.filename}</span>
                            <span>{artifactPreview.size_bytes} bytes</span>
                          </div>
                          <pre className="max-h-44 overflow-auto rounded bg-[#0b0e14] p-2.5 font-mono text-[11px] text-slate-200">
                            {artifactPreview.content ?? "(Binary artifact cannot be previewed inline)"}
                          </pre>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-slate-400">
                    Select a node execution to inspect logs, output, and artifacts.
                  </div>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="flex h-full items-center justify-center p-8 text-xs text-slate-400">
            Select an execution from the history list to monitor node status and streaming logs.
          </div>
        )}
      </div>

      <ApprovalDialog
        approval={activeApproval}
        open={activeApproval !== null}
        onClose={() => setActiveApproval(null)}
        onDecide={onDecideApproval}
      />
    </div>
  );
}

function StatusIcon({ status }: { status: string }) {
  if (status === "succeeded") return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />;
  if (status === "failed" || status === "cancelled") {
    return <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />;
  }
  if (status === "waiting_approval" || status === "paused") {
    return <PauseCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" />;
  }
  if (status === "running" || status === "retrying") {
    return <AlertCircle className="h-3.5 w-3.5 shrink-0 text-sky-400" />;
  }
  return <Clock className="h-3.5 w-3.5 shrink-0 text-slate-500" />;
}
