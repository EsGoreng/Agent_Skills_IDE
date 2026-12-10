# Visual Skill Pipeline Designer (VSP) — Desktop Edition

Local-first desktop IDE for authoring `SKILL.md` agent packages, configuring local AI CLI providers, designing DAG workflows visually, and running/monitoring multi-CLI pipelines.

## Architecture

```text
apps/desktop/    Next.js 15 + React 19 + Tailwind CSS + @xyflow/react + CodeMirror
apps/src-tauri/  Tauri 2 (Rust) desktop shell, dialog plugin, and Python sidecar supervisor
engine/          Python 3.13 FastAPI workflow engine, SQLAlchemy 2.0 + Alembic, CLI adapters
scripts/         Bundle staging utilities for production packaging
```

- **Local API Security**: The Python engine binds strictly to `127.0.0.1` on an ephemeral port (`--port 0`), enforces a per-session random Bearer token injected by Tauri, and restricts CORS to trusted origins.
- **Portable Workspace Truth**: Project configs (`.vsp/config.yaml`), skills (`skills/<slug>/SKILL.md`), and pipelines (`pipelines/*.yaml`) live on the filesystem so projects can be moved across machines and re-indexed without the original SQLite database.

## Documentation

- [Workflow & Execution Engine Guide (ID)](docs/WORKFLOW_GUIDE.md): Complete guide for users and AI agents covering DAG architecture, node types (`prompt`, `skill`, `agent`, `script`, `condition`, `merge`, `foreach`, `loop`, `approval`), Execution Blackboard (`context.json`), pass-by-reference (`VSP_NODE_INPUT_FILE`), token optimization, step caching, and partial re-runs.
- [AI Pipeline Authoring Specification (ID)](docs/AI_PIPELINE_AUTHORING.md): Machine-oriented rules, YAML/JSON schema, port/handle contracts, output field mappings, and ready-to-import examples so AI assistants generate valid VSP workflows.

## Development Setup

### Prerequisites
- Node.js 22+, `pnpm` 11+
- Python 3.11+ and `uv`
- Rust toolchain (`rustc` / `cargo`) and platform Tauri prerequisites (WebView2 on Windows; `libwebkit2gtk-4.1-dev` on Linux)

### Install & Run
```bash
# 1. Setup Python engine venv
cd engine
uv venv .venv --python 3.13
uv pip install --python .venv -e ".[dev]"

# 2. Install JS dependencies
cd ..
pnpm install

# 3. Run full Desktop App (Tauri + Next.js + Python sidecar)
pnpm --filter desktop tauri dev
```

Or run frontend and engine separately in browser dev mode:
```bash
pnpm dev:engine
pnpm dev:desktop
```

## Verification Commands

```bash
# Python engine lint & tests
cd engine
.venv/Scripts/python -m ruff check app tests
.venv/Scripts/python -m pytest -v

# Frontend lint, unit/component tests, and static export build
pnpm --filter desktop lint
pnpm test:desktop
pnpm build:desktop

# Tauri Rust checks
cd apps/src-tauri
cargo test --no-fail-fast
```

## Production Packaging

```bash
pnpm package:desktop
```
`scripts/stage-engine.mjs` prepares a stripped production `engine/` copy with a non-dev `.venv` under `apps/src-tauri/resources/engine/` before `tauri build` bundles the installer.

## Extending Adapters & Nodes (NFR-10)

- **Add a CLI Provider Adapter**: Subclass `BaseProviderAdapter` in `engine/app/adapters/`, implement `capabilities()`, `detect()`, `version_command()`, `build_command()`, and optionally `check_auth()` / `parse_output()`, then register it in `engine/app/adapters/registry.py`.
- **Add a Pipeline Node Runtime**: Subclass `BaseNodeRuntime` in `engine/app/nodes/`, implement `async def execute(self, ctx: NodeExecutionContext) -> NodeRunResult`, register it in `NODE_RUNTIMES` inside `engine/app/orchestration/scheduler.py`, and add its schema/card rules in `engine/app/orchestration/graph.py` and `apps/desktop/src/features/pipeline/`.
