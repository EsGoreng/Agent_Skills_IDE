"""SQLAlchemy declarative base and timestamp helpers."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy.orm import DeclarativeBase


def utc_now() -> datetime:
    """Return timezone-aware UTC timestamp."""
    return datetime.now(UTC)


def new_uuid() -> str:
    """Generate a canonical string UUID."""
    return str(uuid.uuid4())


class Base(DeclarativeBase):
    """Base ORM model for all VSP metadata tables."""
