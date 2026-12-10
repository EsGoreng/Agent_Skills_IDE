"""Registry mapping provider adapter types to adapter implementations (SRS 9.3)."""

from __future__ import annotations

from app.adapters.antigravity import AntigravityAdapter
from app.adapters.base import BaseProviderAdapter
from app.adapters.claude import ClaudeAdapter
from app.adapters.gemini import GeminiAdapter
from app.adapters.generic import GenericAdapter
from app.adapters.kiro import KiroAdapter


class AdapterRegistry:
    def __init__(self) -> None:
        self._adapters: dict[str, BaseProviderAdapter] = {
            "claude": ClaudeAdapter(),
            "gemini": GeminiAdapter(),
            "kiro": KiroAdapter(),
            "antigravity": AntigravityAdapter(),
            "generic": GenericAdapter(),
        }

    def get(self, adapter_type: str) -> BaseProviderAdapter:
        adapter = self._adapters.get(adapter_type)
        if adapter is None:
            raise KeyError(f"Unknown provider adapter type: '{adapter_type}'")
        return adapter

    def list_all(self) -> list[BaseProviderAdapter]:
        return list(self._adapters.values())

    def builtin_non_generic(self) -> list[BaseProviderAdapter]:
        return [a for k, a in self._adapters.items() if k != "generic"]


adapter_registry = AdapterRegistry()
