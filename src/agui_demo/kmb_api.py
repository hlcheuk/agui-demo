"""Thin client for the KMB/LWB real-time ETA API and the TD routes & fares dataset.

ETA API docs: https://data.gov.hk/tc-data/dataset/hk-td-tis_21-etakmb
Fare data:    https://data.gov.hk/en-data/dataset/hk-td-tis_23-routes-fares-xml
"""

from __future__ import annotations

import math
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from functools import wraps

import httpx

ETA_BASE = "https://data.etabus.gov.hk/v1/transport/kmb"
ROUTE_FARE_XML = "https://static.data.gov.hk/td/routes-fares-xml/ROUTE_BUS.xml"

HK_TZ = timezone(timedelta(hours=8))
DIRECTIONS = {"O": "outbound", "I": "inbound"}

_client = httpx.Client(timeout=30, follow_redirects=True)


def ttl_cache(seconds: int):
    """Cache a zero-argument loader for `seconds` (static datasets change rarely)."""

    def decorator(fn):
        state: dict = {}

        @wraps(fn)
        def wrapper():
            if "value" not in state or time.monotonic() - state["at"] > seconds:
                state["value"] = fn()
                state["at"] = time.monotonic()
            return state["value"]

        return wrapper

    return decorator


def _get(path: str) -> dict | list:
    resp = _client.get(f"{ETA_BASE}/{path}")
    resp.raise_for_status()
    return resp.json()["data"]


def now_hk() -> datetime:
    return datetime.now(HK_TZ)


# --- Static data (cached) ---------------------------------------------------


@ttl_cache(6 * 3600)
def all_routes() -> list[dict]:
    return _get("route/")


@ttl_cache(6 * 3600)
def all_stops() -> dict[str, dict]:
    return {s["stop"]: s for s in _get("stop/")}


@ttl_cache(24 * 3600)
def route_fares() -> list[dict]:
    """KMB / LWB routes (incl. joint routes) with full adult fare and journey time."""
    resp = _client.get(ROUTE_FARE_XML)
    resp.raise_for_status()
    root = ET.fromstring(resp.content)
    rows = []
    for el in root.iter("ROUTE"):
        row = {child.tag: (child.text or "").strip() for child in el}
        if "KMB" in row.get("COMPANY_CODE", "") or "LWB" in row.get("COMPANY_CODE", ""):
            rows.append(row)
    return rows


# --- Lookups ------------------------------------------------------------------


def find_route_variants(route: str) -> list[dict]:
    route = route.strip().upper()
    return [r for r in all_routes() if r["route"] == route]


def route_stops(route: str, direction: str, service_type: str) -> list[dict]:
    """Ordered stops of one route variant. `direction` is 'O'/'I' or 'outbound'/'inbound'."""
    bound = _normalise_direction(direction)
    data = _get(f"route-stop/{route.strip().upper()}/{DIRECTIONS[bound]}/{service_type}")
    stops = all_stops()
    rows = []
    for rs in data:
        s = stops.get(rs["stop"], {})
        rows.append(
            {
                "seq": int(rs["seq"]),
                "stop_id": rs["stop"],
                "name_en": s.get("name_en", "?"),
                "name_tc": s.get("name_tc", "?"),
                "lat": float(s["lat"]) if s.get("lat") else None,
                "lon": float(s["long"]) if s.get("long") else None,
            }
        )
    return rows


def route_eta(route: str, service_type: str) -> list[dict]:
    """ETAs for every stop of a route (both directions) for one service type."""
    return _get(f"route-eta/{route.strip().upper()}/{service_type}")


def search_stops(query: str, limit: int = 15) -> list[dict]:
    q = query.strip().lower()
    hits = [
        s
        for s in all_stops().values()
        if q in s["name_en"].lower() or q in s["name_tc"] or q in s["name_sc"]
    ]
    return hits[:limit]


def distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in metres (haversine)."""
    r = 6_371_000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def nearby_stops(lat: float, lon: float, radius_m: float = 500, limit: int = 8) -> list[dict]:
    """Stops within `radius_m` of a point, nearest first."""
    hits = []
    for s in all_stops().values():
        d = distance_m(lat, lon, float(s["lat"]), float(s["long"]))
        if d <= radius_m:
            hits.append({**s, "distance_m": round(d)})
    return sorted(hits, key=lambda s: s["distance_m"])[:limit]


def stop_eta(stop_id: str) -> list[dict]:
    return _get(f"stop-eta/{stop_id}")


def minutes_until(eta_iso: str | None) -> int | None:
    if not eta_iso:
        return None
    delta = datetime.fromisoformat(eta_iso) - now_hk()
    return max(0, round(delta.total_seconds() / 60))


def _normalise_direction(direction: str) -> str:
    d = direction.strip().upper()[:1]
    if d not in DIRECTIONS:
        raise ValueError(f"direction must be 'O'/'outbound' or 'I'/'inbound', got {direction!r}")
    return d
