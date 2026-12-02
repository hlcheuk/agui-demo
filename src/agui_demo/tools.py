"""LangChain tools exposed to the agent.

ETA and fare tools return JSON so the web UI can render them as cards
(AG-UI "backend tool rendering"); the LLM reads the same JSON.

Tools with something to show on the map return a Command that also updates the
shared map state (see map_state.py); the LLM still sees only the text content.
"""

from __future__ import annotations

import json
from typing import Annotated

from langchain_core.messages import ToolMessage
from langchain_core.tools import InjectedToolCallId, tool
from langgraph.prebuilt import InjectedState
from langgraph.types import Command

from agui_demo import als_api
from agui_demo import kmb_api as api
from agui_demo import map_state

# Each question either follows a route or looks around a place; drawing one clears the other.
# (Arrivals aren't part of either: they add up per question, see agent_node.)
ROUTE_VIEW = {"stops": None, "area": None, "place": None}
PLACE_VIEW = {"route": None}


def _json(data: dict) -> str:
    return json.dumps(data, ensure_ascii=False)


def _draw(content: str, tool_call_id: str, **layers) -> Command:
    """Answer the LLM with `content` and draw `layers` on the shared map."""
    return Command(update={"messages": [ToolMessage(content, tool_call_id=tool_call_id)], "map": layers})


def _eta_item(e: dict) -> dict:
    return {
        "time": e["eta"][11:16] if e.get("eta") else None,
        "minutes": api.minutes_until(e.get("eta")),
        "remark_en": e.get("rmk_en") or "",
        "remark_tc": e.get("rmk_tc") or "",
    }


def _dedupe(rows: list[dict]) -> list[dict]:
    # The API sometimes repeats the same timestamp under different eta_seq values.
    seen, out = set(), []
    for e in sorted(rows, key=lambda e: e["eta_seq"]):
        if e.get("eta") and e["eta"] in seen:
            continue
        seen.add(e.get("eta"))
        out.append(e)
    return out


@tool
def search_route(route: str) -> str:
    """Look up a KMB/LWB bus route number (e.g. '1A', '960', 'A41') and list its
    variants: direction (O=outbound, I=inbound), service_type, origin and destination.
    Call this first to learn which direction/service_type the user means."""
    variants = api.find_route_variants(route)
    if not variants:
        return f"No KMB/LWB route named {route!r}. It may be run by another operator (e.g. Citybus)."
    lines = [
        f"route={v['route']} direction={v['bound']} service_type={v['service_type']}: "
        f"{v['orig_en']} ({v['orig_tc']}) -> {v['dest_en']} ({v['dest_tc']})"
        for v in variants
    ]
    return "\n".join(lines)


@tool
def get_route_stops(
    route: str, direction: str, tool_call_id: Annotated[str, InjectedToolCallId], service_type: str = "1"
) -> str | Command:
    """List the ordered stops (with stop_id) of a route variant.
    direction: 'O' (outbound) or 'I' (inbound). service_type: usually '1'."""
    try:
        bound = api._normalise_direction(direction)
        stops = api.route_stops(route, bound, service_type)
    except Exception as exc:  # noqa: BLE001 - surface API errors to the LLM
        return f"Error: {exc}"
    if not stops:
        return "No stops found for that route/direction/service_type."
    text = "\n".join(f"{s['seq']}. {s['name_en']} / {s['name_tc']} [stop_id={s['stop_id']}]" for s in stops)
    return _draw(text, tool_call_id, **ROUTE_VIEW, route=map_state.route_layer(route, bound, service_type, stops))


@tool
def get_bus_eta(
    route: str, direction: str, stop: str, tool_call_id: Annotated[str, InjectedToolCallId], service_type: str = "1"
) -> str | Command:
    """Get real-time arrival times of a route at a stop.
    direction: 'O' or 'I'. stop: part of the stop name (English or Chinese) or the stop
    sequence number from get_route_stops. Returns up to 3 upcoming buses per stop."""
    try:
        bound = api._normalise_direction(direction)
        stops = api.route_stops(route, bound, service_type)
    except Exception as exc:  # noqa: BLE001
        return _json({"error": str(exc)})

    q = stop.strip().lower()
    if q.isdigit():
        matches = [s for s in stops if s["seq"] == int(q)]
    else:
        matches = [s for s in stops if q in s["name_en"].lower() or q in s["name_tc"]]
    if not matches:
        return _json({"error": f"No stop matching {stop!r} on this route. Use get_route_stops to see the stop list."})

    etas = [e for e in api.route_eta(route, service_type) if e["dir"] == bound]
    dest = next((e for e in etas if e.get("dest_en")), {})
    result = {
        "route": route.strip().upper(),
        "direction": bound,
        "destination_en": dest.get("dest_en", ""),
        "destination_tc": dest.get("dest_tc", ""),
        "now": f"{api.now_hk():%H:%M}",
        "stops": [
            {
                "seq": s["seq"],
                "stop_id": s["stop_id"],
                "name_en": s["name_en"],
                "name_tc": s["name_tc"],
                "etas": [_eta_item(e) for e in _dedupe([e for e in etas if e["seq"] == s["seq"]])],
            }
            for s in matches[:5]
        ],
    }
    # Draw the route and pin the arrivals on the first matching stop.
    first = result["stops"][0]
    arrival = map_state.stop_point(
        first["stop_id"],
        now=result["now"],
        routes=[
            {
                "route": result["route"],
                "destination_en": result["destination_en"],
                "destination_tc": result["destination_tc"],
                "etas": first["etas"],
            }
        ],
    )
    layers = {**ROUTE_VIEW, "route": map_state.route_layer(route, bound, service_type, stops)}
    if arrival:
        layers["arrivals"] = {arrival["stop_id"]: arrival}
    return _draw(_json(result), tool_call_id, **layers)


@tool
def find_stops(name: str, tool_call_id: Annotated[str, InjectedToolCallId]) -> str | Command:
    """Search KMB/LWB bus stops by (partial) name in English or Chinese.
    Use when the user mentions a place but not a route."""
    hits = api.search_stops(name)
    if not hits:
        return f"No stops matching {name!r}."
    text = "\n".join(f"{s['name_en']} / {s['name_tc']} [stop_id={s['stop']}]" for s in hits)
    points = [p for s in hits if (p := map_state.stop_point(s["stop"]))]
    return _draw(text, tool_call_id, **PLACE_VIEW, stops=points, area=None, place=None)


@tool
def find_nearby_stops(
    latitude: float,
    longitude: float,
    tool_call_id: Annotated[str, InjectedToolCallId],
    state: Annotated[dict, InjectedState],
    radius_m: int = 500,
) -> str | Command:
    """Find KMB/LWB bus stops near a GPS position (e.g. the user's current location),
    nearest first, with walking distance in metres. Follow up with get_stop_eta on a
    stop_id to see which buses are coming."""
    hits = api.nearby_stops(latitude, longitude, radius_m)
    if not hits:
        return _json({"error": f"No KMB/LWB stops within {radius_m} m."})
    text = _json(
        {
            "stops": [
                {"stop_id": s["stop"], "name_en": s["name_en"], "name_tc": s["name_tc"], "distance_m": s["distance_m"]}
                for s in hits
            ]
        }
    )
    points = [p for s in hits if (p := map_state.stop_point(s["stop"], distance_m=s["distance_m"]))]
    # Keep the search_address pin only if this search is centred on it.
    place = (state.get("map") or {}).get("place")
    if place and api.distance_m(latitude, longitude, place["lat"], place["lon"]) > 100:
        place = None
    area = {"lat": latitude, "lon": longitude, "radius_m": radius_m}
    return _draw(text, tool_call_id, **PLACE_VIEW, stops=points, area=area, place=place)


@tool
def get_stop_eta(stop_id: str, tool_call_id: Annotated[str, InjectedToolCallId]) -> str | Command:
    """Real-time ETAs of ALL routes calling at a stop (stop_id from find_stops).
    Useful for 'which buses arrive soon at X'."""
    try:
        etas = api.stop_eta(stop_id)
    except Exception as exc:  # noqa: BLE001
        return _json({"error": str(exc)})
    stop = api.all_stops().get(stop_id, {})
    groups: dict[tuple, list] = {}
    for e in etas:
        groups.setdefault((e["route"], e["dir"], e["service_type"]), []).append(e)
    result = {
        "stop_id": stop_id,
        "name_en": stop.get("name_en", ""),
        "name_tc": stop.get("name_tc", ""),
        "now": f"{api.now_hk():%H:%M}",
        "routes": [
            {
                "route": route,
                "destination_en": rows[0]["dest_en"],
                "destination_tc": rows[0]["dest_tc"],
                "etas": [_eta_item(e) for e in _dedupe(rows)],
            }
            for (route, _, _), rows in sorted(groups.items())
        ],
    }
    arrival = map_state.stop_point(stop_id, now=result["now"], routes=result["routes"])
    if not arrival:
        return _json(result)
    return _draw(_json(result), tool_call_id, arrivals={stop_id: arrival})


@tool
def get_route_fare(route: str) -> str:
    """Get the full adult fare (HK$) and typical journey time (minutes) of a KMB/LWB
    route from the Transport Department dataset. This is the fare for the whole
    journey; boarding mid-route may be cheaper (section fares)."""
    name = route.strip().upper()
    rows = [r for r in api.route_fares() if r.get("ROUTE_NAMEE", "").upper() == name]
    if not rows:
        return _json({"error": f"No fare data found for route {route!r}."})
    return _json(
        {
            "route": name,
            "variants": [
                {
                    "company": r["COMPANY_CODE"],
                    "from_en": r["LOC_START_NAMEE"],
                    "from_tc": r["LOC_START_NAMEC"],
                    "to_en": r["LOC_END_NAMEE"],
                    "to_tc": r["LOC_END_NAMEC"],
                    "full_fare": float(r["FULL_FARE"]) if r.get("FULL_FARE") else None,
                    "journey_minutes": int(r["JOURNEY_TIME"]) if r.get("JOURNEY_TIME") else None,
                }
                for r in rows
            ],
        }
    )


@tool
def search_address(query: str, tool_call_id: Annotated[str, InjectedToolCallId], cap: int = 8) -> str | Command:
    """Search Hong Kong buildings, streets and estates by name in English or Chinese
    (the government Address Lookup Service). Each match gives building name, street,
    district, region and lat/lon. For 'near <place name>' questions, take the
    coordinates of the best match and feed them into find_nearby_stops."""
    try:
        hits = als_api.lookup(query, cap)
    except Exception as exc:  # noqa: BLE001 - surface API errors to the LLM
        return f"Error: {exc}"
    if not hits:
        return f"No address matching {query!r}."
    lines = []
    for h in hits:
        name = " / ".join(x for x in (h["building_en"], h["building_tc"]) if x) or "(no building name)"
        detail = " / ".join(x for x in (h["street_en"], h["street_tc"], h["estate_en"], h["estate_tc"]) if x)
        latlon = f" | lat={h['latitude']:.5f} lon={h['longitude']:.5f}" if h["latitude"] and h["longitude"] else ""
        lines.append(
            f"{name}"
            + (f" | {detail}" if detail else "")
            + f" | district: {h['district_en']} / {h['district_tc']}"
            + f" | region: {h['region_en']} / {h['region_tc']}"
            + latlon
        )
    text = "\n".join(lines)
    best = next((h for h in hits if h["latitude"] and h["longitude"]), None)
    if not best:
        return text
    place = {
        "name_en": best["building_en"] or best["estate_en"] or best["street_en"] or query,
        "name_tc": best["building_tc"] or best["estate_tc"] or best["street_tc"] or query,
        "lat": best["latitude"],
        "lon": best["longitude"],
    }
    return _draw(text, tool_call_id, **PLACE_VIEW, place=place, stops=None, area=None)


ALL_TOOLS = [
    search_route,
    get_route_stops,
    get_bus_eta,
    find_stops,
    find_nearby_stops,
    get_stop_eta,
    get_route_fare,
    search_address,
]
