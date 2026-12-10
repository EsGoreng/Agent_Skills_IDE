"""Local API bearer-token authentication and redaction utilities."""

from __future__ import annotations

import hmac
import re

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import EngineSettings, get_settings

_bearer_scheme = HTTPBearer(auto_error=False)

_SENSITIVE_KEY_PATTERN = re.compile(
    r"(api[_-]?key|token|secret|password|passwd|auth|credential)",
    re.IGNORECASE,
)


def verify_session_token(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    settings: EngineSettings = Depends(get_settings),
) -> str:
    """Validate the per-session bearer token injected by Tauri or dev runner."""
    expected = settings.session_token
    provided = credentials.credentials if credentials else request.query_params.get("token")
    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing session token.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return provided


def redact_sensitive_text(text: str, env_vars: dict[str, str] | None = None) -> str:
    """Mask known secret values from log output."""
    redacted = text
    if env_vars:
        for key, value in env_vars.items():
            if value and _SENSITIVE_KEY_PATTERN.search(key):
                redacted = redacted.replace(value, "***REDACTED***")
    return redacted
