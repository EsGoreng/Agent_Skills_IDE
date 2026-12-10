import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ExecutionsWorkspace } from "@/features/executions/ExecutionsWorkspace";
import type {
  ApprovalItem,
  ExecutionDetail,
  ExecutionSummary,
  ProjectSummary,
} from "@/types/vsp";

const PROJECT: ProjectSummary = {
  id: "p1",
  name: "Exec Project",
  description: "Test",
  root_path: "E:/tmp/exec",
  created_at: "2026-12-10T00:00:00Z",
  updated_at: "2026-12-10T00:00:00Z",
  skill_count: 1,
  pipeline_count: 1,
};

const APPROVAL: ApprovalItem = {
  id: "ap-1",
  execution_id: "ex-1",
  pipeline_name: "Review Flow",
  node_execution_id: "ne-2",
  node_id: "n2",
  node_name: "Editorial Signoff",
  message: "Please approve the generated draft.",
  require_comment: false,
  status: "pending",
  decision: null,
  requested_at: "2026-12-10T00:00:00Z",
  decided_at: null,
  upstream_summary: "Draft article ready",
};

const EXECUTION_LIST: ExecutionSummary[] = [
  {
    id: "ex-1",
    pipeline_id: "pipe-1",
    pipeline_name: "Review Flow",
    status: "paused",
    started_at: "2026-12-10T00:00:00Z",
    finished_at: null,
    error_message: "Waiting for human approval.",
    node_count: 2,
  },
];

const EXECUTION_DETAIL: ExecutionDetail = {
  id: "ex-1",
  pipeline_id: "pipe-1",
  pipeline_name: "Review Flow",
  status: "paused",
  input_data: {},
  started_at: "2026-12-10T00:00:00Z",
  finished_at: null,
  error_message: "Waiting for human approval.",
  node_executions: [
    {
      id: "ne-1",
      execution_id: "ex-1",
      node_id: "n1",
      node_name: "Generate Draft",
      node_type: "script",
      status: "succeeded",
      process_id: 1234,
      stdout_path: null,
      stderr_path: null,
      input_data: {},
      output_data: { text: "Draft article ready" },
      started_at: "2026-12-10T00:00:00Z",
      finished_at: "2026-12-10T00:00:01Z",
      artifacts: [
        {
          id: "art-1",
          node_execution_id: "ne-1",
          file_path: "E:/tmp/exec/workspace/executions/ex-1/n1/artifacts/draft.md",
          relative_path: "workspace/executions/ex-1/n1/artifacts/draft.md",
          filename: "draft.md",
          mime_type: "text/markdown",
        },
      ],
      approvals: [],
    },
    {
      id: "ne-2",
      execution_id: "ex-1",
      node_id: "n2",
      node_name: "Editorial Signoff",
      node_type: "approval",
      status: "waiting_approval",
      process_id: null,
      stdout_path: null,
      stderr_path: null,
      input_data: {},
      output_data: {},
      started_at: "2026-12-10T00:00:01Z",
      finished_at: null,
      artifacts: [],
      approvals: [APPROVAL],
    },
  ],
};

describe("ExecutionsWorkspace", () => {
  it("renders node statuses, logs, artifacts, and submits human approval decision", async () => {
    const onDecideApproval = vi.fn(async () => {});
    const onLoadArtifact = vi.fn(async () => ({
      id: "art-1",
      filename: "draft.md",
      mime_type: "text/markdown",
      size_bytes: 18,
      content: "# Draft Article",
    }));

    render(
      <ExecutionsWorkspace
        project={PROJECT}
        executions={EXECUTION_LIST}
        selectedExecution={EXECUTION_DETAIL}
        pendingApprovals={[APPROVAL]}
        liveLogsByNode={{ "ne-1": { stdout: "LIVE_STDOUT_LINE\n", stderr: "" } }}
        onSelectExecution={() => {}}
        onRefreshExecutions={async () => {}}
        onCancelExecution={async () => {}}
        onResumeExecution={async () => {}}
        onFailPausedExecution={async () => {}}
        onDecideApproval={onDecideApproval}
        onLoadNodeLogs={async () => ({ node_execution_id: "ne-1", stdout: "", stderr: "" })}
        onLoadArtifact={onLoadArtifact}
      />,
    );

    expect(screen.getByText("LIVE_STDOUT_LINE")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /draft\.md/i }));
    await waitFor(() => expect(onLoadArtifact).toHaveBeenCalledWith("ex-1", "art-1"));
    expect(await screen.findByText("# Draft Article")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /review approval/i }));
    expect(await screen.findByText(/Human Approval: Editorial Signoff/i)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/add review notes/i), {
      target: { value: "Approved for publish" },
    });
    fireEvent.click(screen.getByRole("button", { name: /approve & resume/i }));

    await waitFor(() =>
      expect(onDecideApproval).toHaveBeenCalledWith("ap-1", "approved", "Approved for publish"),
    );
  });
});
