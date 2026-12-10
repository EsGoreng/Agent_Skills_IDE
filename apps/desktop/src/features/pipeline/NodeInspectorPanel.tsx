"use client";

import React, { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { VspFlowEdge, VspFlowNode } from "@/features/pipeline/pipeline-utils";
import type { ProviderInfo, SkillSummary } from "@/types/vsp";

interface NodeInspectorPanelProps {
  selectedNode: VspFlowNode | null;
  selectedEdge: VspFlowEdge | null;
  allNodes: VspFlowNode[];
  skills: SkillSummary[];
  providers: ProviderInfo[];
  onUpdateNode: (nodeId: string, updater: (node: VspFlowNode) => VspFlowNode) => void;
  onUpdateEdge: (edgeId: string, mapping: Record<string, string>) => void;
  onDeleteNode: (nodeId: string) => void;
  onDeleteEdge: (edgeId: string) => void;
}

export function NodeInspectorPanel({
  selectedNode,
  selectedEdge,
  allNodes,
  skills,
  providers,
  onUpdateNode,
  onUpdateEdge,
  onDeleteNode,
  onDeleteEdge,
}: NodeInspectorPanelProps) {
  const [newMapTarget, setNewMapTarget] = useState("");
  const [newMapSource, setNewMapSource] = useState("text");

  if (selectedEdge) {
    const mapping = selectedEdge.data?.mapping ?? {};
    const entries = Object.entries(mapping);

    const addMapping = () => {
      if (!newMapTarget.trim() || !newMapSource.trim()) return;
      onUpdateEdge(selectedEdge.id, {
        ...mapping,
        [newMapTarget.trim()]: newMapSource.trim(),
      });
      setNewMapTarget("");
    };

    const removeMapping = (key: string) => {
      const next = { ...mapping };
      delete next[key];
      onUpdateEdge(selectedEdge.id, next);
    };

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Edge Connection
          </span>
          <button
            type="button"
            onClick={() => onDeleteEdge(selectedEdge.id)}
            className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
            title="Delete edge"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="rounded border border-[#252e3f] bg-[#0e131b] p-2.5 font-mono text-[11px] text-slate-300">
          <div>From handle: {selectedEdge.sourceHandle ?? "output"}</div>
          <div>To handle: {selectedEdge.targetHandle ?? "input"}</div>
        </div>

        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Output Data Mapping
          </div>
          {entries.length === 0 ? (
            <p className="text-[11px] text-slate-500">
              No explicit field mappings. Upstream output passes through directly.
            </p>
          ) : (
            <ul className="space-y-1">
              {entries.map(([targetKey, sourceField]) => (
                <li
                  key={targetKey}
                  className="flex items-center justify-between rounded border border-[#252e3f] bg-[#0e131b] px-2 py-1 font-mono text-[11px]"
                >
                  <span className="truncate text-slate-200">
                    {targetKey} &larr; {sourceField}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeMapping(targetKey)}
                    className="text-slate-500 hover:text-rose-300"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <input
              type="text"
              value={newMapTarget}
              onChange={(e) => setNewMapTarget(e.target.value)}
              placeholder="target field"
              className="rounded border border-[#252e3f] bg-[#0e131b] px-2 py-1 font-mono text-[11px] text-slate-100 focus:border-sky-400 focus:outline-none"
            />
            <select
              value={newMapSource}
              onChange={(e) => setNewMapSource(e.target.value)}
              className="rounded border border-[#252e3f] bg-[#0e131b] px-2 py-1 font-mono text-[11px] text-slate-100 focus:border-sky-400 focus:outline-none"
            >
              <option value="text">text</option>
              <option value="json">json</option>
              <option value="exit_code">exit_code</option>
              <option value="artifacts">artifacts</option>
              <option value="stdout">stdout</option>
              <option value="result">result</option>
              <option value="*">*</option>
            </select>
          </div>
          <button
            type="button"
            onClick={addMapping}
            className="flex w-full items-center justify-center gap-1 rounded border border-[#344158] bg-[#171d28] py-1 text-[11px] text-slate-200 hover:bg-[#1f2736]"
          >
            <Plus className="h-3 w-3" />
            Add Mapping
          </button>
        </div>
      </div>
    );
  }

  if (!selectedNode) {
    return (
      <div className="text-xs text-slate-400">
        Select a node or edge on the canvas to configure its skill, provider, timeout, retry, or
        data mapping.
      </div>
    );
  }

  const d = selectedNode.data;
  const cfg = d.config ?? {};
  const groupNodes = allNodes.filter((n) => n.data.nodeType === "group" && n.id !== selectedNode.id);

  const patchConfig = (patch: Record<string, unknown>) => {
    onUpdateNode(selectedNode.id, (node) => ({
      ...node,
      data: {
        ...node.data,
        config: { ...(node.data.config ?? {}), ...patch },
      },
    }));
  };

  return (
    <div className="space-y-3.5 text-xs">
      <div className="flex items-center justify-between">
        <span className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] uppercase text-sky-300">
          {d.nodeType}
        </span>
        <button
          type="button"
          onClick={() => onDeleteNode(selectedNode.id)}
          title="Delete node"
          className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <div>
        <label className="mb-1 block text-[11px] font-medium text-slate-300">Node Name</label>
        <input
          type="text"
          value={d.label}
          onChange={(e) =>
            onUpdateNode(selectedNode.id, (n) => ({
              ...n,
              data: { ...n.data, label: e.target.value },
            }))
          }
          className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
        />
      </div>

      {d.nodeType === "skill" ? (
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-300">Skill</label>
          <select
            value={d.skillId ?? ""}
            onChange={(e) =>
              onUpdateNode(selectedNode.id, (n) => ({
                ...n,
                data: { ...n.data, skillId: e.target.value || null },
              }))
            }
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
          >
            <option value="">Select skill...</option>
            {skills.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.slug})
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {d.nodeType === "skill" || d.nodeType === "agent" ? (
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-300">CLI Provider</label>
          <select
            value={d.providerId ?? ""}
            onChange={(e) =>
              onUpdateNode(selectedNode.id, (n) => ({
                ...n,
                data: { ...n.data, providerId: e.target.value || null },
              }))
            }
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
          >
            <option value="">Select provider...</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id} disabled={!p.enabled}>
                {p.name} {!p.enabled ? "(disabled)" : p.status.installed ? "" : "(not detected)"}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {d.nodeType === "agent" ? (
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-300">Agent Prompt</label>
          <textarea
            rows={4}
            value={String(cfg.prompt ?? "")}
            onChange={(e) => patchConfig({ prompt: e.target.value })}
            placeholder="Write instructions directly on this agent node..."
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
          />
        </div>
      ) : null}

      {d.nodeType === "script" ? (
        <>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-300">
              Script Path (inside scripts/)
            </label>
            <input
              type="text"
              value={String(cfg.script_path ?? "")}
              onChange={(e) => patchConfig({ script_path: e.target.value })}
              placeholder="scripts/format.py"
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-300">Interpreter</label>
            <select
              value={String(cfg.interpreter ?? "python")}
              onChange={(e) => patchConfig({ interpreter: e.target.value })}
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            >
              <option value="python">python</option>
              <option value="node">node</option>
              <option value="bash">bash</option>
              <option value="powershell">powershell</option>
            </select>
          </div>
        </>
      ) : null}

      {d.nodeType === "approval" ? (
        <>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-300">
              Approval Prompt Message
            </label>
            <textarea
              rows={3}
              value={String(cfg.message ?? "")}
              onChange={(e) => patchConfig({ message: e.target.value })}
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-slate-300">
            <input
              type="checkbox"
              checked={Boolean(cfg.require_comment)}
              onChange={(e) => patchConfig({ require_comment: e.target.checked })}
              className="accent-sky-500"
            />
            Require decision comment
          </label>
        </>
      ) : null}

      {d.nodeType === "condition" ? (
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-300">
            Branch Expression
          </label>
          <input
            type="text"
            value={String(cfg.expression ?? "")}
            onChange={(e) => patchConfig({ expression: e.target.value })}
            placeholder="input.exit_code == 0"
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
          />
        </div>
      ) : null}

      {d.nodeType === "merge" ? (
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-300">
            Merge Strategy
          </label>
          <select
            value={String(cfg.strategy ?? "wait_all")}
            onChange={(e) => patchConfig({ strategy: e.target.value })}
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
          >
            <option value="wait_all">wait_all (Wait all active branches)</option>
            <option value="wait_any">wait_any (Proceed on first branch)</option>
            <option value="combine_json">combine_json (Aggregate JSON payloads)</option>
          </select>
        </div>
      ) : null}

      {d.nodeType !== "group" && d.nodeType !== "approval" && d.nodeType !== "merge" ? (
        <div className="grid grid-cols-2 gap-2 border-t border-[#252e3f] pt-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-300">
              Timeout (s)
            </label>
            <input
              type="number"
              min={5}
              max={3600}
              value={Number(cfg.timeout_seconds ?? 120)}
              onChange={(e) => patchConfig({ timeout_seconds: Number(e.target.value) || 120 })}
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-2 py-1 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-300">Retries</label>
            <input
              type="number"
              min={0}
              max={10}
              value={Number(cfg.retry_count ?? 0)}
              onChange={(e) => patchConfig({ retry_count: Number(e.target.value) || 0 })}
              className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-2 py-1 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
            />
          </div>
          <div className="col-span-2">
            <label className="flex cursor-pointer items-center gap-2 text-slate-300">
              <input
                type="checkbox"
                checked={Boolean(cfg.continue_on_error)}
                onChange={(e) => patchConfig({ continue_on_error: e.target.checked })}
                className="accent-sky-500"
              />
              Continue branch on error
            </label>
          </div>
        </div>
      ) : null}

      {d.nodeType !== "group" && groupNodes.length > 0 ? (
        <div className="border-t border-[#252e3f] pt-3">
          <label className="mb-1 block text-[11px] font-medium text-slate-300">Node Group</label>
          <select
            value={selectedNode.parentId ?? ""}
            onChange={(e) => {
              const groupId = e.target.value || undefined;
              onUpdateNode(selectedNode.id, (n) => ({
                ...n,
                parentId: groupId,
                extent: groupId ? "parent" : undefined,
                position: groupId ? { x: 24, y: 40 } : n.position,
              }));
            }}
            className="w-full rounded border border-[#252e3f] bg-[#0e131b] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
          >
            <option value="">None (Ungrouped)</option>
            {groupNodes.map((g) => (
              <option key={g.id} value={g.id}>
                {g.data.label}
              </option>
            ))}
          </select>
        </div>
      ) : null}
    </div>
  );
}
