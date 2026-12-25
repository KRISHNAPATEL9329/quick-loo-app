from fastapi import APIRouter, Query
import httpx
from app.database import db
from app.models import RestroomCreate

router = APIRouter(prefix="/loos", tags=["Loos"])
restrooms_collection = db["restrooms"]

OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]


def serialize_restroom(doc: dict) -> dict:
    return {
        "id": str(doc.get("_id")),
        "name": doc.get("name"),
        "address": doc.get("address"),
        "is_clean": doc.get("is_clean", True),
        "is_accessible": doc.get("is_accessible", True),
        "location": doc.get("location"),
    }


@router.post("/", status_code=201)
def create_loo(restroom: RestroomCreate):
    doc = restroom.model_dump()
    result = restrooms_collection.insert_one(doc)
    created = restrooms_collection.find_one({"_id": result.inserted_id})
    return {"message": "Restroom added", "data": serialize_restroom(created)}


@router.get("/")
def list_loos():
    docs = restrooms_collection.find()
    items = [serialize_restroom(doc) for doc in docs]
    return {"count": len(items), "results": items}


@router.get("/nearby")
async def get_nearby_loos(
    lat: float = Query(..., description="User latitude, e.g., 22.7196"),
    lon: float = Query(..., description="User longitude, e.g., 75.8577"),
    radius: int = Query(5000, ge=100, le=20000, description="Search radius in meters"),
):
    overpass_query = f"""
    [out:json][timeout:15];
    (
      node["amenity"="toilets"](around:{radius},{lat},{lon});
      way["amenity"="toilets"](around:{radius},{lat},{lon});
    );
    out center;
    """

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            for url in OVERPASS_URLS:
                try:
                    response = await client.post(url, data={"data": overpass_query})
                    if response.status_code == 200:
                        data = response.json()
                        loos = []
                        for element in data.get("elements", []):
                            tags = element.get("tags", {}) or {}
                            center = element.get("center") or {}
                            item_lat = element.get("lat") if element.get("lat") is not None else center.get("lat")
                            item_lon = element.get("lon") if element.get("lon") is not None else center.get("lon")

                            loos.append(
                                {
                                    "osm_id": element.get("id"),
                                    "name": tags.get("name", "Public Toilet"),
                                    "lat": item_lat,
                                    "lon": item_lon,
                                    "fee": tags.get("fee", "unknown"),
                                    "wheelchair": tags.get("wheelchair", "unknown"),
                                    "opening_hours": tags.get("opening_hours", "unknown"),
                                }
                            )
                        return {"source": "openstreetmap", "count": len(loos), "results": loos}
                except Exception:
                    continue
    except Exception as exc:
        return {"source": "fallback", "warning": str(exc), "count": 0, "results": []}

    return {"source": "fallback", "count": 0, "results": []}