"""Ollama Cloud models users can pick from, with prices.

Prices are US$ per 1M tokens from https://ollama.com/pricing (checked 2026-11-24).
Update this table when Ollama changes prices or adds models; only models with tool
calling can drive the agent.
"""

from __future__ import annotations

import logging
import os
import time
from dataclasses import asdict, dataclass

import httpx

log = logging.getLogger(__name__)

OLLAMA_HOST = os.environ.get("OLLAMA_HOST", "https://ollama.com")
DEFAULT_MODEL = os.environ.get("OLLAMA_MODEL", "deepseek-v4.1-flash")


@dataclass(frozen=True)
class Model:
    id: str  # name sent to the Ollama API
    input: float  # US$ per 1M input tokens
    cached_input: float
    output: float  # US$ per 1M output tokens
    offpeak_input: float | None = None  # cheaper outside 12:00–18:00 UTC weekdays, and weekends
    offpeak_output: float | None = None


CATALOG: list[Model] = [
    Model("nemotron-3-super", 0.015, 0.015, 0.60),
    Model("gpt-oss:20b", 0.07, 0.035, 0.30),
    Model("nemotron-3-ultra", 0.10, 0.10, 3.00),
    Model("beam", 0.125, 0.015, 0.40),
    Model("mimo-v2.6-flash", 0.14, 0.0028, 0.28),
    Model("gemma4:31b", 0.14, 0.05, 0.40),
    Model("glm-5.3-flash", 0.15, 0.03, 0.50),
    Model("gpt-oss:120b", 0.15, 0.014, 0.60),
    Model("minimax-m3.1-flash", 0.15, 0.015, 0.60),
    Model("deepseek-v4.1-flash", 0.30, 0.006, 1.20, offpeak_input=0.15, offpeak_output=0.60),
    Model("inkling-2-small", 0.30, 0.03, 1.00),
    Model("mimo-v2.6-pro", 0.435, 0.0036, 0.87),
    Model("minimax-m3", 0.60, 0.12, 2.40),
    Model("mistral-large-4", 0.70, 0.07, 2.10),
    Model("hy4", 0.834, 0.042, 2.501),
    Model("kimi-k2.6", 0.95, 0.16, 4.00),
    Model("kimi-k2.7-code", 0.95, 0.19, 4.00),
    Model("muse-spark-open", 1.25, 0.15, 4.25),
    Model("deepseek-v4-pro:0813", 1.32, 0.044, 3.96, offpeak_input=0.66, offpeak_output=1.98),
    Model("glm-5.2", 1.40, 0.26, 4.40),
    Model("glm-5.3", 1.40, 0.26, 4.40),
    Model("kimi-k3.1-pro", 2.00, 0.20, 10.00),
    Model("kimi-k3", 3.00, 0.30, 15.00),
]

_BY_ID = {m.id: m for m in CATALOG}


def _allowlist() -> set[str] | None:
    """Optional LLM_MODELS=a,b,c env var to offer only some models (e.g. to cap cost)."""
    raw = os.environ.get("LLM_MODELS", "").strip()
    return {m.strip() for m in raw.split(",") if m.strip()} or None


_available: dict = {}


def _tool_capable_on_account() -> set[str] | None:
    """Model names this API key can use that support tool calling (cached for an hour)."""
    if "names" in _available and time.monotonic() - _available["at"] < 3600:
        return _available["names"]
    key = os.environ.get("OLLAMA_API_KEY")
    try:
        resp = httpx.get(
            f"{OLLAMA_HOST}/api/tags",
            headers={"Authorization": f"Bearer {key}"} if key else {},
            timeout=15,
        )
        resp.raise_for_status()
        names = {m["name"] for m in resp.json().get("models", []) if "tools" in (m.get("capabilities") or [])}
    except Exception:  # noqa: BLE001 - fall back to the full catalog
        log.warning("Could not list Ollama models; offering the full catalog", exc_info=True)
        return None
    _available.update(names=names, at=time.monotonic())
    return names


def offered_models() -> list[Model]:
    """Catalog models that are allowed, reachable with this key, and support tools."""
    allowed = _allowlist()
    reachable = _tool_capable_on_account()
    models = [
        m
        for m in CATALOG
        if (allowed is None or m.id in allowed) and (reachable is None or m.id in reachable)
    ]
    return models or [_BY_ID.get(DEFAULT_MODEL, CATALOG[0])]


def resolve(requested: str | None) -> str:
    """The model to use: the user's pick if it's offered, else the default."""
    offered = {m.id for m in offered_models()}
    if requested in offered:
        return requested
    return DEFAULT_MODEL if DEFAULT_MODEL in offered else next(iter(offered))


def catalog_json() -> dict:
    return {"default": resolve(None), "models": [asdict(m) for m in offered_models()]}
