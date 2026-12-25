import math
from typing import Optional
import httpx
from bson import ObjectId
from fastapi import APIRouter, HTTPException, Query
from app.database import db

router = APIRouter(prefix="/route", tags=["Route Guidance"])


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


@router.get("/")
async def get_route_guidance(
    from_lat: float = Query(..., ge=-90, le=90),
    from_lon: float = Query(..., ge=-180, le=180),
    restroom_id: Optional[str] = Query(default=None),
    to_lat: Optional[float] = Query(default=None, ge=-90, le=90),
    to_lon: Optional[float] = Query(default=None, ge=-180, le=180),
    mode: str = Query(default="walking", pattern="^(walking|bike|driving)$"),
):
    target_name = "Selected Washroom"
    target_address = ""

    if restroom_id:
        if not ObjectId.is_valid(restroom_id):
            raise HTTPException(status_code=400, detail="Invalid restroom_id format")
        loo = db["restrooms"].find_one({"_id": ObjectId(restroom_id)}) or db["loos"].find_one(
            {"_id": ObjectId(restroom_id)}
        )
        if not loo:
            raise HTTPException(status_code=404, detail="Restroom not found")
        target_name = loo.get("name", target_name)
        target_address = loo.get("address") or loo.get("area") or ""
        loc = loo.get("location") or {}
        coords = loc.get("coordinates")
        if coords and len(coords) == 2:
            to_lon, to_lat = float(coords[0]), float(coords[1])
        elif loo.get("lat") is not None and (loo.get("lng") is not None or loo.get("lon") is not None):
            to_lat = float(loo["lat"])
            to_lon = float(loo.get("lng") if loo.get("lng") is not None else loo.get("lon"))

    if to_lat is None or to_lon is None:
        raise HTTPException(status_code=400, detail="Provide either restroom_id or both to_lat and to_lon")

    profile = "foot" if mode == "walking" else "bike" if mode == "bike" else "driving"
    osrm_url = (
        f"https://router.project-osrm.org/route/v1/{profile}/"
        f"{from_lon},{from_lat};{to_lon},{to_lat}?overview=full&geometries=geojson&steps=true"
    )

    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            res = await client.get(osrm_url)
            res.raise_for_status()
            data = res.json()

        routes = data.get("routes") or []
        if routes:
            best = routes[0]
            distance_km = round(best["distance"] / 1000, 2)
            duration_min = max(1, round(best["duration"] / 60))
            coordinates = [
                [pt[1], pt[0]] for pt in best["geometry"]["coordinates"]
            ]  # [lat, lon] for map libraries
            steps = []
            for leg in best.get("legs", []):
                for st in leg.get("steps", []):
                    maneuver = st.get("maneuver", {})
                    m_type = maneuver.get("type", "continue").replace("-", " ").strip().title()
                    modifier = (maneuver.get("modifier") or "").replace("-", " ").strip()
                    road = (st.get("name") or "").strip()
                    action = f"{m_type} {modifier}".strip()
                    instruction = f"{action} on {road}" if road else action
                    steps.append(
                        {
                            "instruction": instruction,
                            "distance_meters": round(st.get("distance", 0)),
                            "duration_seconds": round(st.get("duration", 0)),
                        }
                    )

            return {
                "restroom_id": restroom_id,
                "destination": target_name,
                "destination_address": target_address,
                "destination_lat": to_lat,
                "destination_lon": to_lon,
                "from_lat": from_lat,
                "from_lon": from_lon,
                "mode": mode,
                "source": "osrm",
                "distance_km": distance_km,
                "estimated_minutes": duration_min,
                "path_lat_lon": coordinates,
                "steps": steps,
            }
    except Exception:
        pass

    # Fallback if OSRM is unreachable
    dist_km = round(_haversine_km(from_lat, from_lon, to_lat, to_lon), 2)
    speed_kmh = 5.0 if mode == "walking" else 15.0 if mode == "bike" else 25.0
    est_min = max(1, round((dist_km / speed_kmh) * 60))
    return {
        "restroom_id": restroom_id,
        "destination": target_name,
        "destination_address": target_address,
        "destination_lat": to_lat,
        "destination_lon": to_lon,
        "from_lat": from_lat,
        "from_lon": from_lon,
        "mode": mode,
        "source": "fallback",
        "distance_km": dist_km,
        "estimated_minutes": est_min,
        "path_lat_lon": [[from_lat, from_lon], [to_lat, to_lon]],
        "steps": [
            {
                "instruction": f"Head directly toward {target_name}",
                "distance_meters": round(dist_km * 1000),
                "duration_seconds": est_min * 60,
            }
        ],
    }