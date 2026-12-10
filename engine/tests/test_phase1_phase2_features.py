"""Tests for Phase 1 & Phase 2 workflow engine enhancements."""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

from app.adapters.base import ExecutionRequest
from app.adapters.registry import adapter_registry
from app.nodes.skill import _format_untrusted_input
from app.orchestration.graph import GraphEdgeInput, GraphNodeInput, validate_pipeline_graph


def _wait_for_status(client, headers, project_id, execution_id, targets: set[str], timeout_s: float = 15.0) -> dict:
    deadline = time.monotonic() + timeout_s
    last = {}
    while time.monotonic() < deadline:
        resp = client.get(
            f"/api/v1/projects/{project_id}/executions/{execution_id}",
            headers=headers,
        )
        assert resp.status_code == 200
        last = resp.json()
        if last["status"] in targets:
            return last
        time.sleep(0.1)
    raise AssertionError(f"Execution {execution_id} stayed in {last.get('status')} instead of {targets}")


def test_long_prompt_uses_stdin_for_claude_and_gemini_and_dedup_compact_input(tmp_path: Path) -> None:
    long_prompt = "Z" * 5000 if sys.platform == "win32" else "Z" * 25000
    for name in ("claude", "gemini"):
        built = adapter_registry.get(name).build_command(
            name,
            ExecutionRequest(prompt=long_prompt, working_dir="."),
        )
        assert built.stdin_text == long_prompt
        assert long_prompt not in " ".join(built.argv)

    parsed = adapter_registry.get("claude").parse_output(
        '{"result": "Done", "session_id": "sess-42"}', ""
    )
    assert parsed.text == "Done"
    assert parsed.session_id == "sess-42"

    # Compact mode must deduplicate text/stdout/result and offload huge payloads to input_file
    huge = "A" * 20000
    input_file = tmp_path / "input.json"
    formatted = _format_untrusted_input(
        {
            "text": huge,
            "pipeline_input": {"topic": "ig"},
            "upstream": {
                "n1": {
                    "text": huge,
                    "stdout": huge,
                    "result": huge,
                    "json": {"summary": "Short summary"},
                }
            },
        },
        context_mode="compact",
        input_file_path=input_file,
        max_inline_chars=500,
    )
    assert len(formatted) < 2500
    parsed_formatted = json.loads(formatted)
    assert parsed_formatted["input_file"] == str(input_file)
    assert "Short summary" in formatted
    assert formatted.count("Short summary") == 1


def test_graph_validator_supports_foreach_loop_and_blackboard_mappings() -> None:
    nodes = [
        GraphNodeInput(id="f1", node_type="foreach", name="Split Clips", config={"items_path": "json.clips"}),
        GraphNodeInput(id="s1", node_type="script", name="Cut Clip", config={"script_path": "scripts/cut.py"}),
        GraphNodeInput(id="m1", node_type="merge", name="Collect Clips", config={"strategy": "wait_all"}),
        GraphNodeInput(id="l1", node_type="loop", name="QA Loop", config={"max_iterations": 3}),
        GraphNodeInput(id="s2", node_type="script", name="Check QA", config={"script_path": "scripts/qa.py"}),
        GraphNodeInput(id="p1", node_type="prompt", name="Final", config={"prompt": "{{nodes.f1.count}}"}),
    ]
    edges = [
        GraphEdgeInput(id="e1", source_node_id="f1", target_node_id="s1", source_handle="output"),
        GraphEdgeInput(
            id="e2",
            source_node_id="s1",
            target_node_id="m1",
            mapping={"clip_count": "nodes.f1.count", "brand": "shared.brand"},
        ),
        GraphEdgeInput(id="e3", source_node_id="m1", target_node_id="l1"),
        GraphEdgeInput(id="e4", source_node_id="l1", target_node_id="s2", source_handle="body"),
        GraphEdgeInput(id="e5", source_node_id="l1", target_node_id="p1", source_handle="done"),
    ]
    ok = validate_pipeline_graph(nodes, edges, known_skill_ids=set(), active_provider_ids=set())
    assert ok.valid is True, ok.errors

    # Overlap between loop body and done must be rejected
    bad_edges = [
        *edges,
        GraphEdgeInput(id="e6", source_node_id="s2", target_node_id="p1"),
    ]
    bad = validate_pipeline_graph(nodes, bad_edges, known_skill_ids=set(), active_provider_ids=set())
    assert bad.valid is False
    assert "loop_body_done_overlap" in {e.code for e in bad.errors}


def test_blackboard_pass_by_ref_foreach_loop_cache_and_partial_rerun(client) -> None:
    test_client, headers, tmp_path = client
    ws = tmp_path / "ws"
    ws.mkdir()

    proj = test_client.post(
        "/api/v1/projects",
        headers=headers,
        json={"name": "Phase12 Lab", "description": "Workflow Engine", "parent_dir": str(ws)},
    ).json()
    pid = proj["id"]
    root = Path(proj["root_path"])

    # 1. Script that emits large payload, tests VSP_NODE_INPUT_FILE & VSP_MEDIA_DIR, and sets shared state
    (root / "scripts" / "emit_big.py").write_text(
        "import json, os\nfrom pathlib import Path\n"
        "data = json.loads(Path(os.environ['VSP_NODE_INPUT_FILE']).read_text(encoding='utf-8'))\n"
        "media_dir = Path(os.environ['VSP_MEDIA_DIR'])\n"
        "assert media_dir.exists()\n"
        "print(json.dumps({'shared': {'brand': 'VSP-Studio'}, 'clips': ['c1', 'c2', 'c3'], 'big': 'X' * 20000}))\n",
        encoding="utf-8",
    )
    # 2. Script executed inside ForEach per item
    (root / "scripts" / "cut_item.py").write_text(
        "import json, os\nfrom pathlib import Path\n"
        "data = json.loads(Path(os.environ['VSP_NODE_INPUT_FILE']).read_text(encoding='utf-8'))\n"
        "env_raw = json.loads(os.environ['VSP_NODE_INPUT_JSON'])\n"
        "assert env_raw.get('_truncated') is True\n"
        "item = data['item']\n"
        "idx = data['index']\n"
        "out = Path(os.environ['VSP_ARTIFACT_DIR']) / f'{item}.txt'\n"
        "out.write_text(f'rendered-{item}-{idx}', encoding='utf-8')\n"
        "print(f'ITEM_{item}_OK')\n",
        encoding="utf-8",
    )
    # 3. Script executed inside Loop until counter >= 3
    counter_file = root / "loop_counter.txt"
    (root / "scripts" / "loop_step.py").write_text(
        f"import json\nfrom pathlib import Path\n"
        f"p = Path(r'{counter_file}')\n"
        f"n = int(p.read_text()) + 1 if p.exists() else 1\n"
        f"p.write_text(str(n))\n"
        f"print(json.dumps({{'counter': n}}))\n",
        encoding="utf-8",
    )

    pipe = test_client.post(
        f"/api/v1/projects/{pid}/pipelines",
        headers=headers,
        json={"name": "Clipper Flow", "description": "End-to-end Phase 1 & 2"},
    ).json()

    save_resp = test_client.put(
        f"/api/v1/projects/{pid}/pipelines/{pipe['id']}",
        headers=headers,
        json={
            "name": "Clipper Flow",
            "description": "End-to-end Phase 1 & 2",
            "version": "0.1.0",
            "nodes": [
                {"id": "p_start", "node_type": "prompt", "name": "Brief", "config": {"prompt": "IG Reels Brief"}},
                {"id": "s_big", "node_type": "script", "name": "Emit Big", "config": {"script_path": "scripts/emit_big.py"}},
                {"id": "fe", "node_type": "foreach", "name": "Each Clip", "config": {"items_path": "json.clips", "max_parallel": 2}},
                {"id": "s_cut", "node_type": "script", "name": "Cut Clip", "config": {"script_path": "scripts/cut_item.py"}},
                {"id": "m_clips", "node_type": "merge", "name": "Collect", "config": {"strategy": "wait_all"}},
                {"id": "lp", "node_type": "loop", "name": "QA Loop", "config": {"max_iterations": 5, "until_expression": "input.json.counter >= 3"}},
                {"id": "s_loop", "node_type": "script", "name": "QA Step", "config": {"script_path": "scripts/loop_step.py"}},
                {"id": "p_end", "node_type": "prompt", "name": "Final Caption", "config": {"prompt": "Brief={{nodes.p_start.text}} Brand={{shared.brand}} Loop={{nodes.lp.iterations_run}}"}},
            ],
            "edges": [
                {"id": "e1", "source_node_id": "p_start", "target_node_id": "s_big"},
                {"id": "e2", "source_node_id": "s_big", "target_node_id": "fe"},
                {"id": "e3", "source_node_id": "fe", "target_node_id": "s_cut"},
                {"id": "e4", "source_node_id": "s_cut", "target_node_id": "m_clips"},
                {"id": "e5", "source_node_id": "m_clips", "target_node_id": "lp"},
                {"id": "e6", "source_node_id": "lp", "target_node_id": "s_loop", "source_handle": "body"},
                {"id": "e7", "source_node_id": "lp", "target_node_id": "p_end", "source_handle": "done"},
            ],
        },
    )
    assert save_resp.status_code == 200, save_resp.text

    started = test_client.post(
        f"/api/v1/projects/{pid}/pipelines/{pipe['id']}/execute",
        headers=headers,
        json={"input_data": {"topic": "ai"}},
    )
    assert started.status_code == 201, started.text
    ex_id = started.json()["id"]

    done = _wait_for_status(test_client, headers, pid, ex_id, {"succeeded", "failed", "paused"})
    assert done["status"] == "succeeded", done

    by_id = {ne["node_id"]: ne for ne in done["node_executions"]}
    assert by_id["s_cut"]["output_data"]["count"] == 3
    assert len(by_id["s_cut"]["artifacts"]) == 3
    merged_arts = by_id["m_clips"]["output_data"]["artifacts"]
    assert all(any(name in a for a in merged_arts) for name in ("c1.txt", "c2.txt", "c3.txt"))
    assert by_id["lp"]["output_data"]["iterations_run"] == 3
    assert by_id["lp"]["output_data"]["converged"] is True
    assert by_id["p_end"]["output_data"]["text"] == "Brief=IG Reels Brief Brand=VSP-Studio Loop=3"

    ctx_resp = test_client.get(
        f"/api/v1/projects/{pid}/executions/{ex_id}/context",
        headers=headers,
    )
    assert ctx_resp.status_code == 200
    ctx_data = ctx_resp.json()
    assert ctx_data["shared"]["brand"] == "VSP-Studio"
    assert len(ctx_data["artifacts"]) >= 3

    # Test Step Cache + Partial Re-run
    cache_marker = root / "cache_runs.txt"
    fail_marker = root / "should_fail.txt"
    fail_marker.write_text("yes", encoding="utf-8")

    (root / "scripts" / "cached_step.py").write_text(
        f"from pathlib import Path\n"
        f"p = Path(r'{cache_marker}')\n"
        f"n = int(p.read_text()) + 1 if p.exists() else 1\n"
        f"p.write_text(str(n))\n"
        f"print(f'RUN_{{n}}')\n",
        encoding="utf-8",
    )
    (root / "scripts" / "flaky_downstream.py").write_text(
        f"import sys\nfrom pathlib import Path\n"
        f"if Path(r'{fail_marker}').exists():\n"
        f"    sys.exit(1)\n"
        f"print('DOWNSTREAM_OK')\n",
        encoding="utf-8",
    )

    pipe2 = test_client.post(
        f"/api/v1/projects/{pid}/pipelines",
        headers=headers,
        json={"name": "Cache Rerun Flow", "description": "Cache & partial rerun"},
    ).json()
    test_client.put(
        f"/api/v1/projects/{pid}/pipelines/{pipe2['id']}",
        headers=headers,
        json={
            "name": "Cache Rerun Flow",
            "description": "Cache & partial rerun",
            "version": "0.1.0",
            "nodes": [
                {"id": "a", "node_type": "script", "name": "Cached A", "config": {"script_path": "scripts/cached_step.py", "cache_enabled": True}},
                {"id": "b", "node_type": "script", "name": "Flaky B", "config": {"script_path": "scripts/flaky_downstream.py"}},
            ],
            "edges": [{"id": "e1", "source_node_id": "a", "target_node_id": "b"}],
        },
    )
    ex2 = test_client.post(
        f"/api/v1/projects/{pid}/pipelines/{pipe2['id']}/execute",
        headers=headers,
        json={},
    ).json()
    paused = _wait_for_status(test_client, headers, pid, ex2["id"], {"paused"})
    assert paused["status"] == "paused"
    assert cache_marker.read_text() == "1"

    # Fix downstream failure and re-run from node 'a' -> 'a' hits cache (counter stays 1), 'b' succeeds!
    fail_marker.unlink()
    rerun = test_client.post(
        f"/api/v1/projects/{pid}/executions/{ex2['id']}/rerun",
        headers=headers,
        json={"from_node_id": "a", "retry_failed": True},
    )
    assert rerun.status_code == 200, rerun.text
    done2 = _wait_for_status(test_client, headers, pid, ex2["id"], {"succeeded"})
    assert done2["status"] == "succeeded"
    assert cache_marker.read_text() == "1"
    ne_a = next(n for n in done2["node_executions"] if n["node_id"] == "a")
    assert ne_a["output_data"]["cached"] is True
