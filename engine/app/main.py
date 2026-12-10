"""FastAPI application factory and local sidecar entrypoint."""

from __future__ import annotations

import argparse
import json
import os
import socket
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api.router import api_router
from app.core.config import EngineSettings, configure_settings, get_settings
from app.database.session import reset_engine_cache, run_migrations
from app.orchestration.scheduler import execution_scheduler
from app.services.execution_service import reconcile_interrupted_executions
from app.services.workspace_watcher import watcher_manager


def create_app(custom_settings: EngineSettings | None = None) -> FastAPI:
    if custom_settings is not None:
        configure_settings(custom_settings)
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        import asyncio

        loop = asyncio.get_running_loop()
        watcher_manager.bind_loop(loop)
        execution_scheduler.bind_loop(loop)
        run_migrations(settings)
        reconcile_interrupted_executions()
        yield
        await execution_scheduler.shutdown_all()
        watcher_manager.stop()
        reset_engine_cache()

    app = FastAPI(
        title="Visual Skill Pipeline Engine",
        version=__version__,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

    app.include_router(api_router)
    return app


def _bind_loopback_socket(host: str, port: int) -> socket.socket:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind((host, port))
    sock.listen(128)
    sock.setblocking(False)
    return sock


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Run VSP local Python workflow engine.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--token", default=os.environ.get("VSP_SESSION_TOKEN", "vsp-dev-token"))
    parser.add_argument("--data-dir", default=None)
    args = parser.parse_args(argv)

    if args.host not in {"127.0.0.1", "localhost"}:
        raise SystemExit("Security policy restricts engine binding to loopback (127.0.0.1) only.")

    settings_kwargs: dict[str, object] = {
        "host": "127.0.0.1",
        "port": args.port,
        "session_token": args.token,
    }
    if args.data_dir:
        settings_kwargs["data_dir"] = Path(args.data_dir)

    settings = configure_settings(EngineSettings(**settings_kwargs))
    app = create_app(settings)

    sock = _bind_loopback_socket("127.0.0.1", args.port)
    bound_port = sock.getsockname()[1]

    config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=bound_port,
        log_level="info",
    )
    server = uvicorn.Server(config)

    # Emit machine-readable readiness line for the Tauri sidecar supervisor.
    ready_payload = json.dumps({"port": bound_port, "pid": os.getpid()})
    sys.stdout.write(f"VSP_ENGINE_READY {ready_payload}\n")
    sys.stdout.flush()

    try:
        server.run(sockets=[sock])
    finally:
        sock.close()


if __name__ == "__main__":
    main()
