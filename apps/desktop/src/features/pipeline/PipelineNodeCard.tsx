"use client";

import React from "react";
import { Handle, NodeResizer, Position, type NodeProps } from "@xyflow/react";
import {
  AlertCircle,
  Bot,
  FileCode2,
  GitFork,
  GitMerge,
  Layers,
  ListTree,
  MessageSquareText,
  Repeat,
  ShieldCheck,
} from "lucide-react";
import type { FlowNodePayload } from "@/features/pipeline/pipeline-utils";
import type { PipelineNodeType } from "@/types/vsp";

const NODE_STYLE: Record<
  Exclude<PipelineNodeType, "group">,
  { badge: string; accent: string; icon: React.ComponentType<{ className?: string }> }
> = {
  prompt: { badge: "PROMPT", accent: "border-teal-500/50", icon: MessageSquareText },
  skill: { badge: "SKILL", accent: "border-sky-500/50", icon: Layers },
  agent: { badge: "AGENT", accent: "border-cyan-500/50", icon: Bot },
  script: { badge: "SCRIPT", accent: "border-amber-500/50", icon: FileCode2 },
  approval: { badge: "APPROVAL", accent: "border-emerald-500/50", icon: ShieldCheck },
  condition: { badge: "CONDITION", accent: "border-violet-500/50", icon: GitFork },
  merge: { badge: "MERGE", accent: "border-slate-400/50", icon: GitMerge },
  foreach: { badge: "FOREACH", accent: "border-orange-500/50", icon: ListTree },
  loop: { badge: "LOOP", accent: "border-fuchsia-500/50", icon: Repeat },
};

export function PipelineNodeCard({ data, selected }: NodeProps) {
  const payload = data as FlowNodePayload;
  if (payload.nodeType === "group") {
    return <PipelineGroupNode data={data} selected={selected} />;
  }

  const meta = NODE_STYLE[payload.nodeType];
  const Icon = meta.icon;

  return (
    <div
      className={`min-w-[205px] rounded-md border bg-[#11161f] px-3 py-2.5 shadow-md transition-colors ${
        payload.hasError
          ? "border-rose-500"
          : selected
            ? "border-sky-400 ring-1 ring-sky-400/40"
            : meta.accent
      }`}
    >
      <Handle
        type="target"
        id="input"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-[#0b0e14] !bg-slate-300"
      />

      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-slate-400">
          <Icon className="h-3.5 w-3.5 text-sky-400" />
          {meta.badge}
        </span>
        {payload.hasError ? (
          <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
        ) : null}
      </div>

      <div className="mt-1 truncate text-xs font-semibold text-slate-100">{payload.label}</div>

      {payload.nodeType === "condition" ? (
        <div className="mt-2 flex items-center justify-end gap-2 text-[10px] font-mono text-slate-400">
          <span>true / false</span>
          <Handle
            type="source"
            id="true"
            position={Position.Right}
            style={{ top: "36%" }}
            className="!h-2.5 !w-2.5 !border-[#0b0e14] !bg-emerald-400"
          />
          <Handle
            type="source"
            id="false"
            position={Position.Right}
            style={{ top: "74%" }}
            className="!h-2.5 !w-2.5 !border-[#0b0e14] !bg-amber-400"
          />
        </div>
      ) : payload.nodeType === "loop" ? (
        <div className="mt-2 flex items-center justify-end gap-2 text-[10px] font-mono text-slate-400">
          <span>body / done</span>
          <Handle
            type="source"
            id="body"
            position={Position.Right}
            style={{ top: "36%" }}
            className="!h-2.5 !w-2.5 !border-[#0b0e14] !bg-fuchsia-400"
          />
          <Handle
            type="source"
            id="done"
            position={Position.Right}
            style={{ top: "74%" }}
            className="!h-2.5 !w-2.5 !border-[#0b0e14] !bg-emerald-400"
          />
        </div>
      ) : (
        <Handle
          type="source"
          id="output"
          position={Position.Right}
          className="!h-2.5 !w-2.5 !border-[#0b0e14] !bg-sky-400"
        />
      )}
    </div>
  );
}

export function PipelineGroupNode({
  data,
  selected,
}: {
  data: Record<string, unknown>;
  selected?: boolean;
}) {
  const payload = data as FlowNodePayload;
  return (
    <div
      className={`h-full w-full rounded-lg border-2 border-dashed bg-[#11161f]/40 p-2.5 ${
        selected ? "border-sky-400" : "border-[#344158]"
      }`}
    >
      <NodeResizer minWidth={240} minHeight={160} isVisible={Boolean(selected)} />
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        {payload.label}
      </div>
    </div>
  );
}
