import dagre from "@dagrejs/dagre";
import type { Connection, Edge, Node } from "@xyflow/react";
import type {
  PipelineEdgeData,
  PipelineNodeData,
  PipelineNodeType,
} from "@/types/vsp";

export interface FlowNodePayload extends Record<string, unknown> {
  nodeType: PipelineNodeType;
  label: string;
  skillId: string | null;
  providerId: string | null;
  config: Record<string, unknown>;
  hasError?: boolean;
}

export type VspFlowNode = Node<FlowNodePayload>;
export type VspFlowEdge = Edge<{ mapping?: Record<string, string> }>;

export interface GraphSnapshot {
  nodes: VspFlowNode[];
  edges: VspFlowEdge[];
}

export const NODE_PALETTE: {
  type: PipelineNodeType;
  label: string;
  summary: string;
}[] = [
  { type: "prompt", label: "Prompt", summary: "Static or templated prompt input" },
  { type: "skill", label: "Skill", summary: "Run SKILL.md via CLI" },
  { type: "agent", label: "Agent", summary: "Direct CLI prompt" },
  { type: "script", label: "Script", summary: "Run script in scripts/" },
  { type: "approval", label: "Human Approval", summary: "Pause for decision" },
  { type: "condition", label: "Condition", summary: "Branch true / false" },
  { type: "merge", label: "Merge", summary: "Join parallel branches" },
  { type: "foreach", label: "ForEach", summary: "Fan-out per item batch" },
  { type: "loop", label: "Loop", summary: "Bounded QA / retry loop" },
  { type: "group", label: "Group", summary: "Visual node container" },
];

export function defaultConfigForNodeType(type: PipelineNodeType): Record<string, unknown> {
  switch (type) {
    case "prompt":
      return { prompt: "", cache_enabled: false };
    case "skill":
      return {
        timeout_seconds: 120,
        retry_count: 0,
        retry_delay_seconds: 5,
        continue_on_error: false,
        context_mode: "compact",
        output_format: "text",
        cache_enabled: false,
      };
    case "agent":
      return {
        prompt: "",
        timeout_seconds: 120,
        retry_count: 0,
        retry_delay_seconds: 5,
        continue_on_error: false,
        context_mode: "compact",
        output_format: "text",
        cache_enabled: false,
      };
    case "script":
      return {
        script_path: "",
        interpreter: "python",
        args: [],
        timeout_seconds: 60,
        continue_on_error: false,
        cache_enabled: false,
      };
    case "approval":
      return { message: "Review upstream output before continuing.", require_comment: false };
    case "condition":
      return { expression: "input.exit_code == 0" };
    case "merge":
      return { strategy: "wait_all" };
    case "foreach":
      return { items_path: "json.items", max_parallel: 2 };
    case "loop":
      return { max_iterations: 3, until_expression: "" };
    case "group":
      return { width: 420, height: 260 };
  }
}

export function apiNodesToFlow(apiNodes: PipelineNodeData[]): VspFlowNode[] {
  // Groups must appear before child nodes in React Flow
  const sorted = [...apiNodes].sort((a, b) => {
    if (a.node_type === "group" && b.node_type !== "group") return -1;
    if (a.node_type !== "group" && b.node_type === "group") return 1;
    return 0;
  });

  return sorted.map((n) => {
    const parentId =
      typeof n.config.parent_group_id === "string" && n.config.parent_group_id
        ? n.config.parent_group_id
        : undefined;

    const base: VspFlowNode = {
      id: n.id,
      type: n.node_type === "group" ? "vspGroup" : "vspNode",
      position: { x: n.position_x, y: n.position_y },
      parentId,
      extent: parentId ? "parent" : undefined,
      data: {
        nodeType: n.node_type,
        label: n.name,
        skillId: n.skill_id,
        providerId: n.provider_id,
        config: n.config ?? {},
      },
    };

    if (n.node_type === "group") {
      base.style = {
        width: Number(n.config?.width) || 420,
        height: Number(n.config?.height) || 260,
      };
    }
    return base;
  });
}

export function flowNodesToApi(flowNodes: VspFlowNode[]): PipelineNodeData[] {
  return flowNodes.map((n) => {
    const cfg: Record<string, unknown> = { ...(n.data.config ?? {}) };
    if (n.parentId) {
      cfg.parent_group_id = n.parentId;
    } else {
      delete cfg.parent_group_id;
    }
    if (n.data.nodeType === "group" && n.style) {
      if (typeof n.style.width === "number") cfg.width = n.style.width;
      if (typeof n.style.height === "number") cfg.height = n.style.height;
    }
    return {
      id: n.id,
      node_type: n.data.nodeType,
      name: n.data.label,
      skill_id: n.data.skillId,
      provider_id: n.data.providerId,
      position_x: n.position.x,
      position_y: n.position.y,
      config: cfg,
    };
  });
}

export function apiEdgesToFlow(apiEdges: PipelineEdgeData[]): VspFlowEdge[] {
  return apiEdges.map((e) => ({
    id: e.id,
    source: e.source_node_id,
    target: e.target_node_id,
    sourceHandle: e.source_handle || "output",
    targetHandle: e.target_handle || "input",
    label:
      e.source_handle === "true" ||
      e.source_handle === "false" ||
      e.source_handle === "body" ||
      e.source_handle === "done"
        ? e.source_handle
        : undefined,
    data: { mapping: e.mapping ?? {} },
  }));
}

export function flowEdgesToApi(flowEdges: VspFlowEdge[]): PipelineEdgeData[] {
  return flowEdges.map((e) => ({
    id: e.id,
    source_node_id: e.source,
    target_node_id: e.target,
    source_handle: e.sourceHandle ?? "output",
    target_handle: e.targetHandle ?? "input",
    mapping: e.data?.mapping ?? {},
  }));
}

export function isValidFlowConnection(
  conn: Connection | Edge,
  nodes: VspFlowNode[],
  edges: VspFlowEdge[],
): boolean {
  if (!conn.source || !conn.target) return false;
  if (conn.source === conn.target) return false;

  const src = nodes.find((n) => n.id === conn.source);
  const tgt = nodes.find((n) => n.id === conn.target);
  if (!src || !tgt) return false;
  if (src.data.nodeType === "group" || tgt.data.nodeType === "group") return false;

  const srcHandle = conn.sourceHandle ?? "output";
  const tgtHandle = conn.targetHandle ?? "input";

  if (src.data.nodeType === "condition") {
    if (srcHandle !== "true" && srcHandle !== "false") return false;
  } else if (src.data.nodeType === "loop") {
    if (srcHandle !== "body" && srcHandle !== "done") return false;
  } else if (srcHandle !== "output") {
    return false;
  }

  if (tgtHandle !== "input") return false;

  const duplicate = edges.some(
    (e) =>
      e.source === conn.source &&
      e.target === conn.target &&
      (e.sourceHandle ?? "output") === srcHandle &&
      (e.targetHandle ?? "input") === tgtHandle,
  );
  return !duplicate;
}

export function applyDagreAutoLayout(
  nodes: VspFlowNode[],
  edges: VspFlowEdge[],
): VspFlowNode[] {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: "LR", nodesep: 60, ranksep: 110 });

  const execNodes = nodes.filter((n) => n.data.nodeType !== "group");
  for (const node of execNodes) {
    g.setNode(node.id, { width: 220, height: 84 });
  }
  for (const edge of edges) {
    if (g.hasNode(edge.source) && g.hasNode(edge.target)) {
      g.setEdge(edge.source, edge.target);
    }
  }

  dagre.layout(g);

  return nodes.map((node) => {
    if (node.data.nodeType === "group") return node;
    const pos = g.node(node.id);
    if (!pos) return node;
    return {
      ...node,
      position: {
        x: Math.round(pos.x - 110),
        y: Math.round(pos.y - 42),
      },
    };
  });
}

export class UndoRedoHistory {
  private past: GraphSnapshot[] = [];
  private future: GraphSnapshot[] = [];

  push(snapshot: GraphSnapshot): void {
    this.past.push(structuredClone(snapshot));
    if (this.past.length > 50) {
      this.past.shift();
    }
    this.future = [];
  }

  undo(current: GraphSnapshot): GraphSnapshot | null {
    const prev = this.past.pop();
    if (!prev) return null;
    this.future.push(structuredClone(current));
    return prev;
  }

  redo(current: GraphSnapshot): GraphSnapshot | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(structuredClone(current));
    return next;
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  clear(): void {
    this.past = [];
    this.future = [];
  }
}
