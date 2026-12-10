import { describe, expect, it } from "vitest";
import {
  UndoRedoHistory,
  applyDagreAutoLayout,
  isValidFlowConnection,
  type VspFlowEdge,
  type VspFlowNode,
} from "@/features/pipeline/pipeline-utils";

const NODES: VspFlowNode[] = [
  {
    id: "n1",
    type: "vspNode",
    position: { x: 0, y: 0 },
    data: { nodeType: "skill", label: "Skill A", skillId: "s1", providerId: "p1", config: {} },
  },
  {
    id: "n2",
    type: "vspNode",
    position: { x: 0, y: 0 },
    data: { nodeType: "condition", label: "Gate", skillId: null, providerId: null, config: {} },
  },
  {
    id: "n3",
    type: "vspNode",
    position: { x: 0, y: 0 },
    data: { nodeType: "loop", label: "QA Loop", skillId: null, providerId: null, config: {} },
  },
  {
    id: "g1",
    type: "vspGroup",
    position: { x: 0, y: 0 },
    data: { nodeType: "group", label: "Group", skillId: null, providerId: null, config: {} },
  },
];

describe("pipeline-utils", () => {
  it("validates port connections and blocks self-loops, groups, and invalid condition handles", () => {
    const edges: VspFlowEdge[] = [];
    expect(
      isValidFlowConnection(
        { source: "n1", target: "n2", sourceHandle: "output", targetHandle: "input" },
        NODES,
        edges,
      ),
    ).toBe(true);

    expect(
      isValidFlowConnection(
        { source: "n1", target: "n1", sourceHandle: "output", targetHandle: "input" },
        NODES,
        edges,
      ),
    ).toBe(false);

    expect(
      isValidFlowConnection(
        { source: "n1", target: "g1", sourceHandle: "output", targetHandle: "input" },
        NODES,
        edges,
      ),
    ).toBe(false);

    expect(
      isValidFlowConnection(
        { source: "n2", target: "n1", sourceHandle: "output", targetHandle: "input" },
        NODES,
        edges,
      ),
    ).toBe(false);

    expect(
      isValidFlowConnection(
        { source: "n2", target: "n1", sourceHandle: "true", targetHandle: "input" },
        NODES,
        edges,
      ),
    ).toBe(true);

    expect(
      isValidFlowConnection(
        { source: "n3", target: "n1", sourceHandle: "output", targetHandle: "input" },
        NODES,
        edges,
      ),
    ).toBe(false);

    expect(
      isValidFlowConnection(
        { source: "n3", target: "n1", sourceHandle: "body", targetHandle: "input" },
        NODES,
        edges,
      ),
    ).toBe(true);

    expect(
      isValidFlowConnection(
        { source: "n3", target: "n1", sourceHandle: "done", targetHandle: "input" },
        NODES,
        edges,
      ),
    ).toBe(true);
  });

  it("computes dagre auto-layout left-to-right and supports undo/redo history", () => {
    const edges: VspFlowEdge[] = [
      { id: "e1", source: "n1", target: "n2", sourceHandle: "output", targetHandle: "input" },
    ];
    const laidOut = applyDagreAutoLayout(NODES, edges);
    const n1 = laidOut.find((n) => n.id === "n1")!;
    const n2 = laidOut.find((n) => n.id === "n2")!;
    expect(n2.position.x).toBeGreaterThan(n1.position.x);

    const history = new UndoRedoHistory();
    history.push({ nodes: NODES, edges });
    const undone = history.undo({ nodes: laidOut, edges });
    expect(undone?.nodes[0].position.x).toBe(0);
    const redone = history.redo(undone!);
    expect(redone?.nodes.find((n) => n.id === "n2")!.position.x).toBe(n2.position.x);
  });
});
