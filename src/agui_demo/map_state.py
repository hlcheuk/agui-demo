"""The map next to the chat, shared between the agent and the web UI as AG-UI state.

It lives in the graph state under "map". Tools draw on it by returning a
`Command(update={"map": {...}})`; ag-ui-langgraph streams the graph state to the
browser (STATE_SNAPSHOT), which renders it. The UI writes back the stop the user
clicked (`selected_stop`), which arrives as run input state on the next message.

Layers drawn by tools - each a dict keyed by id, so one question can show several
(e.g. a journey: two places, a search circle around each, every route looked up):
- routes: route variants, drawn as lines through their ordered stops
- stops: stop markers (nearby / search results)
- areas: the circles searched by find_nearby_stops
- places: pins for buildings or streets from search_address
- arrivals: stops whose ETAs were checked, with the ETAs

Everything drawn for one question adds up; the first drawing for a new question
starts a fresh map (see tools_node). Other keys:
- question: number of the user's latest question (set by agent_node)
- drawn_for: the question the layers belong to (set by tools_node)
- answer_routes: route numbers the final answer mentions, to highlight (agent_node)
- selected_stop: owned by the UI - the stop the user clicked on the map
"""

from __future__ import annotations

import re

from agui_demo import kmb_api as api

LAYERS = ("routes", "stops", "areas", "places", "arrivals")


def merge_map(old: dict | None, new: dict | None) -> dict:
    """Reducer for state["map"]: layers merge item by item, so parallel tool calls and
    successive steps of one question add up. An update for a different question
    (`drawn_for` changed) replaces the layers instead."""
    old, new = old or {}, new or {}
    merged = {**old, **new}
    if new.get("drawn_for", old.get("drawn_for")) == old.get("drawn_for"):
        for key in LAYERS:
            if new.get(key) and old.get(key):
                merged[key] = {**old[key], **new[key]}
    return merged


def add_drawing(current: dict | None, drawn: dict) -> dict:
    """The whole map after tools drew `drawn`: added to the current question's layers,
    or on a fresh map if the layers are from an earlier question."""
    current = current or {}
    question = current.get("question")
    if current.get("drawn_for") != question:
        # Keep what isn't a layer (the user's selection, the question number).
        current = {**current, **dict.fromkeys(LAYERS), "answer_routes": None}
    return {**merge_map(current, drawn), "drawn_for": question}


def routes_mentioned(routes: dict, text: str) -> list[str]:
    """Route numbers on the map that `text` (the agent's answer) mentions."""
    numbers = {r["route"] for r in routes.values()}
    return sorted(n for n in numbers if re.search(rf"(?<![A-Za-z0-9]){re.escape(n)}(?![A-Za-z0-9])", text, re.I))


def stop_point(stop_id: str, **extra) -> dict | None:
    """A stop as a map point, or None if the stop isn't in the stop list."""
    s = api.all_stops().get(stop_id)
    if not s:
        return None
    return {
        "stop_id": stop_id,
        "name_en": s["name_en"],
        "name_tc": s["name_tc"],
        "lat": float(s["lat"]),
        "lon": float(s["long"]),
        **extra,
    }


def route_layer(route: str, direction: str, service_type: str, stops: list[dict]) -> dict:
    """{key: route} for the "routes" layer, from api.route_stops() rows (with lat/lon)."""
    route = route.strip().upper()
    variant = next(
        (v for v in api.find_route_variants(route) if v["bound"] == direction and v["service_type"] == service_type),
        {},
    )
    key = f"{route}-{direction}-{service_type}"
    return {
        key: {
            "key": key,
            "route": route,
            "direction": direction,
            "service_type": service_type,
            "orig_en": variant.get("orig_en", ""),
            "orig_tc": variant.get("orig_tc", ""),
            "dest_en": variant.get("dest_en", ""),
            "dest_tc": variant.get("dest_tc", ""),
            "stops": [s for s in stops if s.get("lat") is not None],
        }
    }


def point_key(lat: float, lon: float) -> str:
    return f"{lat:.5f},{lon:.5f}"


def describe(map_state: dict | None) -> str:
    """What the map shows, for the system prompt - mainly the stop the user clicked."""
    m = map_state or {}
    parts = []
    if routes := m.get("routes"):
        parts.append("routes " + ", ".join(f"{r['route']} towards {r['dest_en']}" for r in routes.values()))
    if stops := m.get("stops"):
        parts.append(f"{len(stops)} stop markers")
    if places := m.get("places"):
        parts.append("pins at " + ", ".join(p["name_en"] or p["name_tc"] for p in places.values()))
    if arrivals := m.get("arrivals"):
        parts.append(f"arrival times at {len(arrivals)} stop(s)")
    shown = "The map currently shows " + "; ".join(parts) + "." if parts else "The map is empty."
    if sel := m.get("selected_stop"):
        shown += (
            f" The user has selected the stop {sel['name_en']} / {sel['name_tc']} (stop_id={sel['stop_id']},"
            f" lat={sel['lat']:.5f}, lon={sel['lon']:.5f}) on the map: 'here', 'this stop' or a"
            " question without a place means that stop."
        )
    return shown
