"""Unit tests for execution state machine, resolver, and condition evaluator."""

from __future__ import annotations

import pytest

from app.orchestration.resolver import (
    evaluate_condition_expression,
    merge_upstream_outputs,
    resolve_node_input,
)
from app.orchestration.state import InvalidStateTransitionError, assert_pipeline_transition


def test_pipeline_state_machine_transitions() -> None:
    assert assert_pipeline_transition("pending", "running") == "running"
    assert assert_pipeline_transition("running", "paused") == "paused"
    assert assert_pipeline_transition("paused", "running") == "running"
    assert assert_pipeline_transition("running", "succeeded") == "succeeded"

    with pytest.raises(InvalidStateTransitionError):
        assert_pipeline_transition("succeeded", "running")


def test_condition_evaluator_and_merge_resolver() -> None:
    ctx = {"exit_code": 0, "text": "Report ready for approval", "json": {"score": 92}}

    assert evaluate_condition_expression("input.exit_code == 0", ctx)[0] is True
    assert evaluate_condition_expression('input.text contains "approval"', ctx)[0] is True
    assert evaluate_condition_expression("input.json.score >= 90 and input.exit_code == 0", ctx)[0] is True
    assert evaluate_condition_expression("input.json.score < 50", ctx)[0] is False

    merged = merge_upstream_outputs(
        "combine_json",
        {
            "b1": {"text": "Alpha", "json": {"a": 1}, "artifacts": ["a.md"]},
            "b2": {"text": "Beta", "json": {"b": 2}, "artifacts": ["b.md"]},
        },
    )
    assert merged["branch_count"] == 2
    assert "Alpha" in merged["text"] and "Beta" in merged["text"]
    assert merged["json"] == {"b1": {"a": 1}, "b2": {"b": 2}}
    assert merged["artifacts"] == ["a.md", "b.md"]

    resolved = resolve_node_input(
        node_config={"default_input": "fallback"},
        incoming_edges=[],
        upstream_outputs={},
        pipeline_input={"prompt": "start"},
    )
    assert resolved["text"] == "fallback"
