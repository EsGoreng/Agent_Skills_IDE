import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PipelineWorkspace } from "@/features/pipeline/PipelineWorkspace";
import type { PipelineDocument, PipelineSummary, ProjectSummary } from "@/types/vsp";

vi.mock("@xyflow/react", async () => {
  return {
    ReactFlowProvider: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    ReactFlow: ({
      nodes,
      onNodeClick,
      children,
    }: {
      nodes: Array<{ id: string; data: { label: string } }>;
      onNodeClick?: (e: unknown, node: unknown) => void;
      children?: React.ReactNode;
    }) => (
      <div data-testid="react-flow-mock">
        {nodes.map((n) => (
          <button key={n.id} type="button" onClick={() => onNodeClick?.({}, n)}>
            {n.data.label}
          </button>
        ))}
        {children}
      </div>
    ),
    Background: () => null,
    Controls: () => null,
    MiniMap: () => null,
    Handle: () => null,
    NodeResizer: () => null,
    Position: { Left: "left", Right: "right" },
    useReactFlow: () => ({ screenToFlowPosition: ({ x, y }: { x: number; y: number }) => ({ x, y }) }),
    addEdge: (edge: unknown, edges: unknown[]) => [...edges, edge],
    applyNodeChanges: (_changes: unknown, nodes: unknown[]) => nodes,
    applyEdgeChanges: (_changes: unknown, edges: unknown[]) => edges,
  };
});

const PROJECT: ProjectSummary = {
  id: "p1",
  name: "Flow Workspace",
  description: "Test",
  root_path: "E:/tmp/flow",
  created_at: "2026-12-10T00:00:00Z",
  updated_at: "2026-12-10T00:00:00Z",
  skill_count: 0,
  pipeline_count: 1,
};

const PIPELINES: PipelineSummary[] = [
  {
    id: "pipe1",
    project_id: "p1",
    slug: "demo-flow",
    name: "Demo Flow",
    description: "Test",
    definition_path: "E:/tmp/flow/pipelines/demo-flow.yaml",
    relative_path: "pipelines/demo-flow.yaml",
    version: "0.1.0",
    created_at: "2026-12-10T00:00:00Z",
    node_count: 0,
    edge_count: 0,
    valid: true,
  },
];

const PIPELINE_DOC: PipelineDocument = {
  ...PIPELINES[0],
  nodes: [],
  edges: [],
  validation: { valid: true, errors: [], warnings: [], topological_order: [] },
  raw_yaml: "name: Demo Flow\n",
};

describe("PipelineWorkspace", () => {
  it("adds nodes from palette, validates graph, and saves pipeline", async () => {
    const onValidatePipeline = vi.fn(async () => ({
      valid: false,
      errors: [
        {
          severity: "error" as const,
          code: "missing_provider",
          message: "Skill node requires active provider",
          node_id: null,
          edge_id: null,
        },
      ],
      warnings: [],
      topological_order: [],
    }));
    const onSavePipeline = vi.fn(async () => PIPELINE_DOC);

    render(
      <PipelineWorkspace
        project={PROJECT}
        pipelines={PIPELINES}
        selectedPipeline={PIPELINE_DOC}
        skills={[]}
        providers={[]}
        onSelectPipeline={() => {}}
        onCreatePipeline={async () => {}}
        onSavePipeline={onSavePipeline}
        onDeletePipeline={async () => {}}
        onValidatePipeline={onValidatePipeline}
        onImportPipeline={async () => {}}
        onExportPipeline={async () => ({
          pipeline_id: "pipe1",
          name: "Demo Flow",
          format: "yaml",
          content: "name: Demo Flow",
          filename: "demo-flow.yaml",
        })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /add skill node/i }));
    expect(screen.getByText("Skill Step 1")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /validate/i }));
    await waitFor(() => expect(onValidatePipeline).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Skill node requires active provider/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() => expect(onSavePipeline).toHaveBeenCalledTimes(1));
  });
});
