"""Execution and node state machine definitions (SRS Section 7)."""

from __future__ import annotations

from typing import Literal

PipelineStatus = Literal[
    "pending",
    "running",
    "paused",
    "cancelling",
    "succeeded",
    "failed",
    "cancelled",
]

NodeStatus = Literal[
    "pending",
    "queued",
    "running",
    "waiting_approval",
    "retrying",
    "succeeded",
    "failed",
    "skipped",
    "cancelled",
]

TERMINAL_PIPELINE_STATUSES: set[str] = {"succeeded", "failed", "cancelled"}
TERMINAL_NODE_STATUSES: set[str] = {"succeeded", "failed", "skipped", "cancelled"}

ALLOWED_PIPELINE_TRANSITIONS: dict[str, set[str]] = {
    "pending": {"running", "cancelled"},
    "running": {"paused", "succeeded", "failed", "cancelling"},
    "paused": {"running", "cancelling", "cancelled", "failed"},
    "cancelling": {"cancelled"},
    "succeeded": set(),
    "failed": set(),
    "cancelled": set(),
}


class InvalidStateTransitionError(ValueError):
    """Raised when an invalid pipeline state transition is attempted."""


def can_transition_pipeline(current: str, target: str) -> bool:
    if current == target:
        return True
    return target in ALLOWED_PIPELINE_TRANSITIONS.get(current, set())


def assert_pipeline_transition(current: str, target: str) -> str:
    if not can_transition_pipeline(current, target):
        raise InvalidStateTransitionError(
            f"Invalid pipeline transition from '{current}' to '{target}'."
        )
    return target
