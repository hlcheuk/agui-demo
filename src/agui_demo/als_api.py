"""Thin client for the Address Lookup Service (ALS), the HK government address search.

Searches buildings, streets, estates and rural addresses by free text in English
or Chinese, with district, region and geospatial data per record.
Docs: https://data.gov.hk/en-data/dataset/hk-dpo-als_01-als
"""

from __future__ import annotations

import httpx

ALS_BASE = "https://www.als.gov.hk/lookup"

_client = httpx.Client(timeout=30, follow_redirects=True)


def _street(street: dict | None) -> str | None:
    """'6 MONG KOK ROAD' from an EngStreet/ChiStreet element, or None."""
    if not street:
        return None
    name = street.get("StreetName") or ""
    no, no_to = street.get("BuildingNoFrom") or "", street.get("BuildingNoTo")
    if no and no_to and no != no_to:
        no = f"{no}-{no_to}"
    joined = f"{no} {name}".strip()
    return joined or None


def lookup(query: str, n: int = 8) -> list[dict]:
    """Address records matching `query`, best match first.

    Each record has building/street/estate/district/region in English and Chinese,
    plus latitude/longitude when the record has geospatial data.
    """
    resp = _client.get(ALS_BASE, params={"q": query, "n": n}, headers={"Accept": "application/json"})
    resp.raise_for_status()
    hits = []
    for row in resp.json().get("SuggestedAddress") or []:
        prem = (row.get("Address") or {}).get("PremisesAddress") or {}
        eng, chi = prem.get("EngPremisesAddress") or {}, prem.get("ChiPremisesAddress") or {}
        geo = prem.get("GeospatialInformation") or {}
        hits.append(
            {
                "score": float((row.get("ValidationInformation") or {}).get("Score") or 0.0),
                "building_en": eng.get("BuildingName"),
                "building_tc": chi.get("BuildingName"),
                "street_en": _street(eng.get("EngStreet")),
                "street_tc": _street(chi.get("ChiStreet")),
                "estate_en": (eng.get("EngEstate") or {}).get("EstateName"),
                "estate_tc": (chi.get("ChiEstate") or {}).get("EstateName"),
                "district_en": (eng.get("EngDistrict") or {}).get("DcDistrict"),
                "district_tc": (chi.get("ChiDistrict") or {}).get("DcDistrict"),
                "region_en": eng.get("Region"),
                "region_tc": chi.get("Region"),
                "latitude": float(geo["Latitude"]) if geo.get("Latitude") else None,
                "longitude": float(geo["Longitude"]) if geo.get("Longitude") else None,
            }
        )
    return sorted(hits, key=lambda h: -h["score"])
