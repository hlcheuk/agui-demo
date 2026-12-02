"""The map next to the chat, shared between the agent and the web UI as AG-UI state.

It lives in the graph state under "map". Tools draw on it by returning a
`Command(update={"map": {...}})`; ag-ui-langgraph streams the graph state to the
browser (STATE_SNAPSHOT), which renders it. The UI writes back the stop the user
clicked (`selected_stop`), which arrives as run input state on the next message.

Layers (all optional; None clears one):
- route: one route variant, drawn as a line through its ordered stops
- stops: stop markers (nearby / search results)
- area: the circle searched by find_nearby_stops
- place: a pin for a building or street from search_address
- arrivals: {stop_id: stop + ETAs} for each stop checked while answering the current
  question; merged per stop (several ETA calls add up) and cleared on a new question
- selected_stop: owned by the UI - the stop the user clicked on the map
"""

from __future__ import annotations

from agui_demo import kmb_api as api


def merge_map(old: dict | None, new: dict | None) -> dict:
    """Reducer for state["map"]: tools update only the layers they own, and parallel
    tool calls in one step merge instead of clashing. "arrivals" merges per stop."""
    old, new = old or {}, new or {}
    merged = {**old, **new}
    if new.get("arrivals") and old.get("arrivals"):
        merged["arrivals"] = {**old["arrivals"], **new["arrivals"]}
    return merged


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
    """The "route" layer from api.route_stops() rows (which carry lat/lon)."""
    route = route.strip().upper()
    variant = next(
        (v for v in api.find_route_variants(route) if v["bound"] == direction and v["service_type"] == service_type),
        {},
    )
    return {
        "route": route,
        "direction": direction,
        "service_type": service_type,
        "orig_en": variant.get("orig_en", ""),
        "orig_tc": variant.get("orig_tc", ""),
        "dest_en": variant.get("dest_en", ""),
        "dest_tc": variant.get("dest_tc", ""),
        "stops": [s for s in stops if s.get("lat") is not None],
    }


def describe(map_state: dict | None) -> str:
    """What the map shows, for the system prompt - mainly the stop the user clicked."""
    m = map_state or {}
    parts = []
    if route := m.get("route"):
        parts.append(f"route {route['route']} ({route['direction']}) towards {route['dest_en']}")
    if stops := m.get("stops"):
        parts.append(f"{len(stops)} stop markers")
    if place := m.get("place"):
        parts.append(f"a pin at {place['name_en'] or place['name_tc']}")
    if arrivals := m.get("arrivals"):
        parts.append(f"arrival times at {len(arrivals)} stop(s)")
    shown = "The map currently shows " + ", ".join(parts) + "." if parts else "The map is empty."
    if sel := m.get("selected_stop"):
        shown += (
            f" The user has selected the stop {sel['name_en']} / {sel['name_tc']} (stop_id={sel['stop_id']},"
            f" lat={sel['lat']:.5f}, lon={sel['lon']:.5f}) on the map: 'here', 'this stop' or a"
            " question without a place means that stop."
        )
    return shown
