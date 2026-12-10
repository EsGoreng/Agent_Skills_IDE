"""Unit tests for DAG validation rules (SRS Section 3.3 & 9.3)."""

from __future__ import annotations

from app.orchestration.graph import (
    GraphEdgeInput,
    GraphNodeInput,
    validate_pipeline_graph,
)


def test_valid_non_linear_dag_with_condition_and_merge() -> None:
    nodes = [
        GraphNodeInput(id="n1", node_type="skill", name="Draft", skill_id="s1", provider_id="p1"),
        GraphNodeInput(
            id="n2",
            node_type="condition",
            name="Check Quality",
            config={"expression": "input.exit_code == 0"},
        ),
        GraphNodeInput(
            id="n3",
            node_type="agent",
            name="Refine",
            provider_id="p1",
            config={"prompt": "Refine output"},
        ),
        GraphNodeInput(
            id="n4",
            node_type="script",
            name="Format",
            config={"script_path": "scripts/format.py"},
        ),
        GraphNodeInput(id="n5", node_type="approval", name="Human Review", config={"message": "Approve?"}),
        GraphNodeInput(id="n6", node_type="merge", name="Combine", config={"strategy": "wait_any"}),
    ]
    edges = [
        GraphEdgeInput(
            id="e1",
            source_node_id="n1",
            target_node_id="n2",
            mapping={"text": "text"},
        ),
        GraphEdgeInput(id="e2", source_node_id="n2", target_node_id="n3", source_handle="true"),
        GraphEdgeInput(id="e3", source_node_id="n2", target_node_id="n4", source_handle="false"),
        GraphEdgeInput(id="e4", source_node_id="n3", target_node_id="n5"),
        GraphEdgeInput(id="e5", source_node_id="n5", target_node_id="n6"),
        GraphEdgeInput(id="e6", source_node_id="n4", target_node_id="n6"),
    ]

    result = validate_pipeline_graph(
        nodes,
        edges,
        known_skill_ids={"s1"},
        active_provider_ids={"p1"},
    )
    assert result.valid is True
    assert result.errors == []
    assert result.topological_order[0] == "n1"
    assert result.topological_order[-1] == "n6"


def test_rejects_cycles_missing_refs_and_invalid_mappings() -> None:
    nodes = [
        GraphNodeInput(id="n1", node_type="skill", name="Bad Skill", skill_id="missing", provider_id="p_off"),
        GraphNodeInput(
            id="n2",
            node_type="condition",
            name="Gate",
            config={"expression": "true"},
        ),
    ]
    edges = [
        GraphEdgeInput(
            id="e1",
            source_node_id="n1",
            target_node_id="n2",
            mapping={"prompt": "nonexistent_field"},
        ),
        GraphEdgeInput(
            id="e2",
            source_node_id="n2",
            target_node_id="n1",
            source_handle="wrong_port",
        ),
    ]

    result = validate_pipeline_graph(
        nodes,
        edges,
        known_skill_ids={"s1"},
        active_provider_ids={"p1"},
        all_provider_ids={"p1", "p_off"},
    )
    codes = {err.code for err in result.errors}
    assert result.valid is False
    assert "cycle_detected" in codes
    assert "missing_skill" in codes
    assert "disabled_provider" in codes
    assert "invalid_edge_mapping" in codes
    assert "invalid_source_handle" in codes
