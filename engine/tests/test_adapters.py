"""Unit tests for all 5 CLI provider adapters (SRS 10.2)."""

from __future__ import annotations

from app.adapters.base import ExecutionRequest
from app.adapters.registry import adapter_registry


def test_all_five_adapters_registered_with_capabilities() -> None:
    expected = {"claude", "gemini", "kiro", "antigravity", "generic"}
    registered = {a.adapter_type for a in adapter_registry.list_all()}
    assert registered == expected

    for adapter in adapter_registry.list_all():
        caps = adapter.capabilities().to_dict()
        assert set(caps.keys()) == {
            "non_interactive",
            "structured_output",
            "session_resume",
            "tool_restriction",
            "auth_check",
            "stdin_prompt",
        }


def test_permission_profiles_and_command_building() -> None:
    req_ro = ExecutionRequest(prompt="Inspect code", working_dir=".", permission_profile="read-only")
    req_ww = ExecutionRequest(
        prompt="Edit code",
        working_dir=".",
        permission_profile="workspace-write",
        output_format="stream-json",
    )

    claude_ro = adapter_registry.get("claude").build_command("claude", req_ro)
    assert claude_ro.argv[:3] == ["claude", "-p", "Inspect code"]
    assert "--permission-mode" in claude_ro.argv and "plan" in claude_ro.argv

    gemini_ww = adapter_registry.get("gemini").build_command("gemini", req_ww)
    assert "--approval-mode" in gemini_ww.argv and "auto_edit" in gemini_ww.argv
    assert "--output-format" in gemini_ww.argv

    kiro_ro = adapter_registry.get("kiro").build_command("kiro-cli", req_ro)
    assert kiro_ro.argv[:3] == ["kiro-cli", "chat", "--no-interactive"]
    assert "--trust-tools=fs_read,grep,glob" in kiro_ro.argv
    assert kiro_ro.argv[-1] == "Inspect code"

    agy_ro = adapter_registry.get("antigravity").build_command(
        "agy",
        ExecutionRequest(
            prompt="Inspect code",
            working_dir=".",
            permission_profile="read-only",
            model="gemini-4-neon-high",
            effort="xhigh",
        ),
    )
    assert "--mode" in agy_ro.argv and "plan" in agy_ro.argv and "--sandbox" in agy_ro.argv
    assert "--model" in agy_ro.argv and "gemini-4-neon-high" in agy_ro.argv
    assert "--effort" in agy_ro.argv and "xhigh" in agy_ro.argv

    generic_cmd = adapter_registry.get("generic").build_command(
        "my-cli",
        ExecutionRequest(
            prompt="Run check",
            working_dir=".",
            config={"args_template": ["exec", "--input", "{prompt}"]},
        ),
    )
    assert generic_cmd.argv == ["my-cli", "exec", "--input", "Run check"]


def test_parse_output_supports_json_and_ndjson() -> None:
    claude = adapter_registry.get("claude")
    parsed_json = claude.parse_output('{"result": "Verified OK", "tokens": 12}', "")
    assert parsed_json.text == "Verified OK"
    assert isinstance(parsed_json.structured_json, dict)

    kiro = adapter_registry.get("kiro")
    ndjson = '{"type": "delta", "delta": {"text": "Hello"}}\n{"type": "delta", "delta": {"text": "World"}}\n'
    parsed_ndjson = kiro.parse_output(ndjson, "")
    assert parsed_ndjson.text == "Hello\nWorld"
    assert isinstance(parsed_ndjson.structured_json, list)


def test_antigravity_long_prompt_uses_stream_json_stdin_and_parses_result() -> None:
    agy = adapter_registry.get("antigravity")
    long_prompt = "x" * 6000
    built = agy.build_command(
        "agy",
        ExecutionRequest(
            prompt=long_prompt,
            working_dir=".",
            permission_profile="read-only",
            model="gemini-4-neon-high",
            effort="medium",
        ),
    )
    assert "--print=" in built.argv
    assert "--input-format" in built.argv and "stream-json" in built.argv
    assert built.stdin_text is not None
    assert long_prompt in built.stdin_text
    assert long_prompt not in " ".join(built.argv)

    ndjson_stdout = (
        '{"event":"init","conversation_id":"conv-123"}\n'
        '{"event":"step_update","step_update":{"step_type":"agent_response","text_delta":"Clean text"}}\n'
        '{"event":"result","result":{"conversation_id":"conv-123","status":"SUCCESS","response":"Clean text\\n"}}\n'
    )
    parsed = agy.parse_output(ndjson_stdout, "")
    assert parsed.text == "Clean text"
    assert parsed.session_id == "conv-123"
    assert isinstance(parsed.structured_json, list)
