from copy import deepcopy
from datetime import datetime, timedelta, timezone
import math
from pathlib import Path
import re
import secrets
from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Body, File, HTTPException, UploadFile
from pydantic import BaseModel
from app.database import db
from app.models import RestroomFeedbackCreate, RestroomListingUpdate

router = APIRouter(prefix="/restrooms", tags=["Restrooms"])

restrooms_collection = db["restrooms"]
tokens_collection = db["tokens"]
feedbacks_collection = db["feedbacks"]
coupons_collection = db["coupons"]

BASE_DIR = Path(__file__).resolve().parent.parent
UPLOAD_DIR = BASE_DIR / "static" / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_STATUSES = {"Open", "Cleaning / Busy", "Temporarily Closed"}
ALLOWED_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_PHOTOS_PER_RESTROOM = 5

SEED_RESTROOMS = [
    {
        "_id": ObjectId("6b12e9638f714e7c6ed48d3e"),
        "name": "MP Nagar Public Loo",
        "address": "MP Nagar Zone 1, Bhopal",
        "city": "Bhopal",
        "location": {"type": "Point", "coordinates": [77.4343, 23.2332]},
        "walk_mins": 2,
        "base_fee": 10,
        "hygiene": "Sanitized & Clean",
        "timings": "6:00 AM - 11:00 PM",
        "facilities": ["Sanitizer", "Clean Water", "Tissue", "Verified Partner"],
        "status": "Open",
        "image": "/w1.jpg",
        "images": [],
        "slots": {"men": 3, "ladies": 2, "child": 1},
    },
    {
        "_id": ObjectId("6b15637ea6a26956ec0d2d96"),
        "name": "Ashoka Garden Family Loo",
        "address": "Ashoka Garden, Bhopal",
        "city": "Bhopal",
        "location": {"type": "Point", "coordinates": [77.4275, 23.2665]},
        "walk_mins": 3,
        "base_fee": 5,
        "hygiene": "Clean Water & Tissue",
        "timings": "Open 24 Hours",
        "facilities": ["Family Cabin", "Clean Water", "Tissue", "Baby Care"],
        "status": "Open",
        "image": "/w2.jpg",
        "images": [],
        "slots": {"men": 2, "ladies": 2, "child": 2},
    },
    {
        "_id": ObjectId("6b15637ea6a26956ec0d2d97"),
        "name": "Rani Kamlapati Link Restroom",
        "address": "Habibganj / Rani Kamlapati Area, Bhopal",
        "city": "Bhopal",
        "location": {"type": "Point", "coordinates": [77.4396, 23.2313]},
        "walk_mins": 4,
        "base_fee": 10,
        "hygiene": "24x7 Attendant",
        "timings": "Open 24 Hours",
        "facilities": ["24x7 Attendant", "Wheelchair Ramp", "Sanitizer", "Tissue"],
        "status": "Open",
        "image": "/w3.jpg",
        "images": [],
        "slots": {"men": 4, "ladies": 3, "child": 1},
    },
    {
        "_id": ObjectId("6b15637ea6a26956ec0d2d98"),
        "name": "New Market Smart Washroom",
        "address": "New Market, Bhopal",
        "city": "Bhopal",
        "location": {"type": "Point", "coordinates": [77.4021, 23.2512]},
        "walk_mins": 5,
        "base_fee": 5,
        "hygiene": "Odor-Free & Sanitized",
        "timings": "7:00 AM - 10:30 PM",
        "facilities": ["Auto Flush", "Sanitizer", "Clean Water"],
        "status": "Cleaning / Busy",
        "image": "/w4.jpg",
        "images": [],
        "slots": {"men": 1, "ladies": 2, "child": 1},
    },
    {
        "_id": ObjectId("6b15637ea6a26956ec0d2d99"),
        "name": "Vijay Nagar Express Restroom",
        "address": "Vijay Nagar, Indore",
        "city": "Indore",
        "location": {"type": "Point", "coordinates": [75.8937, 22.7533]},
        "walk_mins": 2,
        "base_fee": 10,
        "hygiene": "24x7 Attendant",
        "timings": "Open 24 Hours",
        "facilities": ["24x7 Attendant", "Sanitizer", "Tissue", "Step-Free"],
        "status": "Open",
        "image": "/w5.jpg",
        "images": [],
        "slots": {"men": 3, "ladies": 3, "child": 2},
    },
    {
        "_id": ObjectId("6b15637ea6a26956ec0d2d9a"),
        "name": "Palasia Hygiene Lounge",
        "address": "AB Road, Palasia, Indore",
        "city": "Indore",
        "location": {"type": "Point", "coordinates": [75.8839, 22.7244]},
        "walk_mins": 4,
        "base_fee": 10,
        "hygiene": "Premium Sanitized",
        "timings": "6:30 AM - 11:30 PM",
        "facilities": ["Premium Lounge", "Hot Water", "Sanitizer", "Accessible"],
        "status": "Open",
        "image": "/w6.jpg",
        "images": [],
        "slots": {"men": 2, "ladies": 2, "child": 1},
    },
]


class RestroomStatusUpdate(BaseModel):
    status: str  # "Open" | "Cleaning / Busy" | "Temporarily Closed"


class RestroomPhotoDelete(BaseModel):
    image_url: str


def _parse_object_id(restroom_id: str) -> ObjectId:
    try:
        return ObjectId(restroom_id)
    except InvalidId:
        raise HTTPException(status_code=400, detail="Invalid restroom_id format")


def _normalize_status(raw_status: str) -> str:
    normalized = "Open" if raw_status == "Open & Ready" else raw_status.strip()
    if normalized not in ALLOWED_STATUSES:
        raise HTTPException(status_code=400, detail="Invalid status value")
    return normalized


def _extract_coords(doc: dict) -> tuple[float, float]:
    loc = doc.get("location") or {}
    coords = loc.get("coordinates") if isinstance(loc, dict) else None
    if isinstance(coords, list) and len(coords) >= 2:
        return float(coords[0]), float(coords[1])
    lng = float(doc.get("lng", 77.4343))
    lat = float(doc.get("lat", 23.2332))
    return lng, lat


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _build_queue_summary_map(restroom_ids: list[str] | None = None) -> dict[str, dict]:
    """Compute per-hotel isolated active queue counts and expire ghost tokens."""
    now = datetime.now(timezone.utc)
    query: dict = {"status": {"$in": ["PENDING", "APPROVED"]}}
    if restroom_ids:
        query["restroom_id"] = {"$in": restroom_ids}

    summary: dict[str, dict] = {}
    expired_ids: list[ObjectId] = []

    for doc in tokens_collection.find(
        query,
        {"restroom_id": 1, "status": 1, "expires_at": 1, "checked_in_at": 1, "responded_at": 1},
    ):
        rid = str(doc.get("restroom_id") or "")
        if not rid:
            continue
        bucket = summary.setdefault(
            rid,
            {"pending_count": 0, "approved_recent_count": 0, "estimated_wait_mins": 0},
        )
        status = doc.get("status")
        checked_in = doc.get("checked_in_at") is not None
        exp = _ensure_utc(doc.get("expires_at"))

        if not checked_in and exp and now > exp:
            expired_ids.append(doc["_id"])
            continue

        if status == "PENDING":
            bucket["pending_count"] += 1
        elif status == "APPROVED":
            if not checked_in:
                bucket["pending_count"] += 1
            resp = _ensure_utc(doc.get("responded_at"))
            if resp and resp >= now - timedelta(minutes=15):
                bucket["approved_recent_count"] += 1

    if expired_ids:
        tokens_collection.update_many(
            {"_id": {"$in": expired_ids}, "status": {"$in": ["PENDING", "APPROVED"]}, "checked_in_at": None},
            {
                "$set": {
                    "status": "EXPIRED",
                    "expired_reason": "No check-in before 15-minute timer",
                    "updated_at": now,
                }
            },
        )

    for bucket in summary.values():
        bucket["estimated_wait_mins"] = bucket["pending_count"] * 3

    return summary


def _collect_images(doc: dict) -> list[str]:
    raw_list = doc.get("images")
    images: list[str] = []
    if isinstance(raw_list, list):
        for item in raw_list:
            if isinstance(item, str) and item.strip() and item.strip() not in images:
                images.append(item.strip())
    primary = (doc.get("image") or "").strip()
    if primary and primary.startswith("/static/uploads/") and primary not in images:
        images.insert(0, primary)
    return images[:MAX_PHOTOS_PER_RESTROOM]


def _serialize_offer(raw: dict | None) -> dict | None:
    if not isinstance(raw, dict):
        return None
    title = (raw.get("title") or "").strip()
    enabled = bool(raw.get("enabled", False)) and bool(title)
    return {
        "enabled": enabled,
        "title": title,
        "terms": (raw.get("terms") or "").strip(),
        "coupon_prefix": (raw.get("coupon_prefix") or "QLR").strip().upper(),
    }


def _serialize_coupon(doc: dict) -> dict:
    created = doc.get("created_at")
    redeemed = doc.get("redeemed_at")
    return {
        "id": str(doc["_id"]),
        "code": doc.get("code", ""),
        "restroom_id": doc.get("restroom_id", ""),
        "hotel_name": doc.get("hotel_name", "Partner Hotel"),
        "offer_title": doc.get("offer_title", ""),
        "offer_terms": doc.get("offer_terms", ""),
        "token_id": doc.get("token_id"),
        "user_name": doc.get("user_name", "Guest"),
        "status": doc.get("status", "active"),
        "created_at": created.isoformat() if isinstance(created, datetime) else None,
        "redeemed_at": redeemed.isoformat() if isinstance(redeemed, datetime) else None,
    }


def serialize_restroom(
    doc: dict,
    user_lat: float | None = None,
    user_lon: float | None = None,
    queue_summary: dict | None = None,
) -> dict:
    lng, lat = _extract_coords(doc)
    address = doc.get("address") or doc.get("area") or ""
    distance_km = None
    walk_mins = doc.get("walk_mins", 3)
    if user_lat is not None and user_lon is not None:
        distance_km = round(_haversine_km(user_lat, user_lon, lat, lng), 2)
        walk_mins = max(1, round((distance_km / 4.5) * 60))

    rid = str(doc["_id"])
    default_rating = 4.9 if "Premium" in (doc.get("hygiene") or "") or "24x7" in (doc.get("hygiene") or "") else 4.7
    hygiene_rating = float(doc.get("hygiene_rating", default_rating))
    review_count = int(doc.get("review_count", 0) or 0)
    is_accessible = bool(doc.get("is_accessible", True))
    facilities = doc.get("facilities") or doc.get("amenities") or ["Sanitizer", "Clean Water", "Tissue", "Verified Partner"]
    queue = queue_summary or {"pending_count": 0, "approved_recent_count": 0, "estimated_wait_mins": 0}
    images = _collect_images(doc)
    primary_image = images[0] if images else (doc.get("image") or "")
    gate_image = (doc.get("gate_image") or "").strip() or None
    base_fee = doc.get("base_fee", 10)

    return {
        "id": rid,
        "name": doc.get("name", "Washroom"),
        "address": address,
        "area": address,
        "city": doc.get("city", "Bhopal"),
        "lat": lat,
        "lng": lng,
        "distance_km": distance_km,
        "walk_mins": walk_mins,
        "base_fee": base_fee,
        "is_free": float(base_fee or 0) == 0,
        "hygiene": doc.get("hygiene", "Sanitized & Clean"),
        "hygiene_rating": round(hygiene_rating, 1),
        "review_count": review_count,
        "is_accessible": is_accessible,
        "timings": doc.get("timings") or "Open 24 Hours",
        "facilities": facilities,
        "amenities": facilities,
        "queue_summary": queue,
        "status": doc.get("status", "Open"),
        "image": primary_image,
        "images": images,
        "gate_image": gate_image,
        "slots": doc.get("slots") or {"men": 3, "ladies": 2, "child": 1},
        "feedback_offer": _serialize_offer(doc.get("feedback_offer")),
    }


def ensure_seed_restrooms() -> dict[str, str]:
    """Ensure all default restrooms exist in MongoDB and return {seed_name: id_str}."""
    id_by_name: dict[str, str] = {}
    for seed_doc in SEED_RESTROOMS:
        existing = restrooms_collection.find_one({"_id": seed_doc["_id"]}) or restrooms_collection.find_one(
            {"name": seed_doc["name"]}
        )
        if existing:
            id_by_name[seed_doc["name"]] = str(existing["_id"])
        else:
            to_insert = deepcopy(seed_doc)
            res = restrooms_collection.insert_one(to_insert)
            id_by_name[seed_doc["name"]] = str(res.inserted_id)
    return id_by_name


@router.get("/nearby")
def get_nearby_restrooms(
    lon: float = 77.4343,
    lat: float = 23.2332,
    max_distance_m: int = 2000,
    strict_radius: bool = True,
    limit: int = 50,
):
    docs = list(
        restrooms_collection.find({"verification_status": {"$ne": "PENDING_VERIFICATION"}}).limit(
            max(1, min(limit, 100))
        )
    )
    queue_map = _build_queue_summary_map([str(d["_id"]) for d in docs])
    items = [
        serialize_restroom(
            doc,
            user_lat=lat,
            user_lon=lon,
            queue_summary=queue_map.get(str(doc["_id"])),
        )
        for doc in docs
    ]

    if strict_radius and max_distance_m > 0:
        max_km = max_distance_m / 1000.0
        items = [
            item
            for item in items
            if item.get("distance_km") is not None and item["distance_km"] <= max_km
        ]

    items.sort(key=lambda item: item["distance_km"] if item.get("distance_km") is not None else 999999)
    return {
        "restrooms": items,
        "data": items,
        "radius_km": round(max_distance_m / 1000.0, 2),
        "strict_radius": strict_radius,
        "total_in_radius": len(items),
    }


@router.get("/{restroom_id}")
def get_restroom(restroom_id: str):
    obj_id = _parse_object_id(restroom_id)
    doc = restrooms_collection.find_one({"_id": obj_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Restroom not found")
    rid = str(doc["_id"])
    queue_map = _build_queue_summary_map([rid])
    return {"data": serialize_restroom(doc, queue_summary=queue_map.get(rid))}


@router.patch("/{restroom_id}/status")
def update_restroom_status(restroom_id: str, payload: RestroomStatusUpdate):
    obj_id = _parse_object_id(restroom_id)
    normalized_status = _normalize_status(payload.status)

    result = restrooms_collection.update_one(
        {"_id": obj_id},
        {"$set": {"status": normalized_status}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Restroom not found")

    updated = restrooms_collection.find_one({"_id": obj_id})
    return {
        "message": "Washroom status updated",
        "data": serialize_restroom(updated),
    }


@router.patch("/{restroom_id}")
def update_restroom_listing(restroom_id: str, payload: RestroomListingUpdate):
    obj_id = _parse_object_id(restroom_id)
    existing = restrooms_collection.find_one({"_id": obj_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Restroom not found")

    updates: dict = {}
    if payload.name is not None:
        updates["name"] = payload.name.strip()
    if payload.address is not None:
        updates["address"] = payload.address.strip()
    if payload.city is not None:
        updates["city"] = payload.city.strip()
    if payload.is_free is True:
        updates["base_fee"] = 0
    elif payload.base_fee is not None:
        fee = int(payload.base_fee) if float(payload.base_fee).is_integer() else round(float(payload.base_fee), 2)
        updates["base_fee"] = fee
    if payload.hygiene is not None:
        updates["hygiene"] = payload.hygiene.strip()
    if payload.status is not None:
        updates["status"] = _normalize_status(payload.status)
    if payload.timings is not None:
        updates["timings"] = payload.timings.strip() or "Open 24 Hours"
    if payload.facilities is not None or payload.amenities is not None:
        raw_fac = payload.facilities if payload.facilities is not None else payload.amenities
        clean_fac = [f.strip() for f in (raw_fac or []) if isinstance(f, str) and f.strip()]
        updates["facilities"] = clean_fac[:12]
        updates["amenities"] = clean_fac[:12]
    if payload.slots is not None:
        updates["slots"] = payload.slots.model_dump()
    if payload.is_accessible is not None:
        updates["is_accessible"] = bool(payload.is_accessible)
    if payload.hygiene_rating is not None:
        updates["hygiene_rating"] = round(float(payload.hygiene_rating), 1)

    if payload.lat is not None or payload.lng is not None:
        cur_lng, cur_lat = _extract_coords(existing)
        new_lat = float(payload.lat) if payload.lat is not None else cur_lat
        new_lng = float(payload.lng) if payload.lng is not None else cur_lng
        updates["lat"] = new_lat
        updates["lng"] = new_lng
        updates["location"] = {"type": "Point", "coordinates": [new_lng, new_lat]}

    if not updates:
        raise HTTPException(status_code=400, detail="No valid fields provided to update")

    restrooms_collection.update_one({"_id": obj_id}, {"$set": updates})
    updated = restrooms_collection.find_one({"_id": obj_id})
    return {
        "message": "Washroom listing updated",
        "data": serialize_restroom(updated),
    }


async def _save_uploaded_image(restroom_id: str, file: UploadFile) -> str:
    original_name = file.filename or "photo.jpg"
    ext = Path(original_name).suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Unsupported image format. Please upload JPG, PNG, WEBP, or GIF.",
        )

    if file.content_type and not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Uploaded file must be an image.")

    contents = await file.read()
    if not contents:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(contents) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="Image exceeds 10 MB limit.")

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    filename = f"{restroom_id}_{secrets.token_hex(8)}{ext}"
    dest_path = UPLOAD_DIR / filename
    dest_path.write_bytes(contents)
    return f"/static/uploads/{filename}"


@router.post("/{restroom_id}/upload-photo")
async def upload_restroom_photo(restroom_id: str, file: UploadFile = File(...)):
    obj_id = _parse_object_id(restroom_id)
    existing = restrooms_collection.find_one({"_id": obj_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Restroom not found")

    image_url = await _save_uploaded_image(restroom_id, file)
    images = _collect_images(existing)
    images.append(image_url)
    if len(images) > MAX_PHOTOS_PER_RESTROOM:
        removed = images.pop(0)
        if removed.startswith("/static/uploads/"):
            old_file = UPLOAD_DIR / Path(removed).name
            if old_file.exists():
                try:
                    old_file.unlink()
                except OSError:
                    pass

    restrooms_collection.update_one(
        {"_id": obj_id},
        {"$set": {"image": images[0], "images": images}},
    )
    updated = restrooms_collection.find_one({"_id": obj_id})
    return {
        "message": "Washroom photo uploaded",
        "image_url": image_url,
        "images": images,
        "data": serialize_restroom(updated),
    }


@router.post("/{restroom_id}/upload-photos")
async def upload_multiple_restroom_photos(
    restroom_id: str,
    files: list[UploadFile] = File(...),
):
    obj_id = _parse_object_id(restroom_id)
    existing = restrooms_collection.find_one({"_id": obj_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Restroom not found")

    if not files:
        raise HTTPException(status_code=400, detail="Select at least one image file.")

    images = _collect_images(existing)
    available_slots = MAX_PHOTOS_PER_RESTROOM - len(images)
    if available_slots <= 0:
        raise HTTPException(
            status_code=400,
            detail=f"Maximum {MAX_PHOTOS_PER_RESTROOM} photos allowed per washroom. Remove one before uploading.",
        )

    uploaded_urls = []
    for file in files[:available_slots]:
        url = await _save_uploaded_image(restroom_id, file)
        uploaded_urls.append(url)
        images.append(url)

    restrooms_collection.update_one(
        {"_id": obj_id},
        {"$set": {"image": images[0], "images": images}},
    )
    updated = restrooms_collection.find_one({"_id": obj_id})
    return {
        "message": f"Uploaded {len(uploaded_urls)} photo(s)",
        "uploaded": uploaded_urls,
        "images": images,
        "data": serialize_restroom(updated),
    }


@router.delete("/{restroom_id}/photos")
def delete_restroom_photo(restroom_id: str, payload: RestroomPhotoDelete = Body(...)):
    obj_id = _parse_object_id(restroom_id)
    existing = restrooms_collection.find_one({"_id": obj_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Restroom not found")

    target_url = (payload.image_url or "").strip()
    images = _collect_images(existing)
    filtered = [img for img in images if img != target_url]

    if target_url.startswith("/static/uploads/"):
        target_file = UPLOAD_DIR / Path(target_url).name
        if target_file.exists():
            try:
                target_file.unlink()
            except OSError:
                pass

    next_primary = filtered[0] if filtered else ""
    restrooms_collection.update_one(
        {"_id": obj_id},
        {"$set": {"image": next_primary, "images": filtered}},
    )
    updated = restrooms_collection.find_one({"_id": obj_id})
    return {
        "message": "Photo removed",
        "images": filtered,
        "data": serialize_restroom(updated),
    }


@router.post("/{restroom_id}/upload-gate-photo")
async def upload_gate_landmark_photo(restroom_id: str, file: UploadFile = File(...)):
    """Upload a dedicated Main Entrance / Gate Landmark Photo separate from interior washroom photos."""
    obj_id = _parse_object_id(restroom_id)
    existing = restrooms_collection.find_one({"_id": obj_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Restroom not found")

    prev_gate = existing.get("gate_image") or ""
    gate_url = await _save_uploaded_image(f"{restroom_id}_gate", file)

    if isinstance(prev_gate, str) and prev_gate.startswith("/static/uploads/"):
        old_file = UPLOAD_DIR / Path(prev_gate).name
        if old_file.exists():
            try:
                old_file.unlink()
            except OSError:
                pass

    restrooms_collection.update_one({"_id": obj_id}, {"$set": {"gate_image": gate_url}})
    updated = restrooms_collection.find_one({"_id": obj_id})
    return {
        "message": "Main entrance / gate landmark photo updated",
        "gate_image": gate_url,
        "data": serialize_restroom(updated),
    }


@router.delete("/{restroom_id}/gate-photo")
def delete_gate_landmark_photo(restroom_id: str):
    obj_id = _parse_object_id(restroom_id)
    existing = restrooms_collection.find_one({"_id": obj_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Restroom not found")

    prev_gate = existing.get("gate_image") or ""
    if isinstance(prev_gate, str) and prev_gate.startswith("/static/uploads/"):
        old_file = UPLOAD_DIR / Path(prev_gate).name
        if old_file.exists():
            try:
                old_file.unlink()
            except OSError:
                pass

    restrooms_collection.update_one({"_id": obj_id}, {"$set": {"gate_image": None}})
    updated = restrooms_collection.find_one({"_id": obj_id})
    return {
        "message": "Gate landmark photo removed",
        "data": serialize_restroom(updated),
    }


def _recalculate_restroom_rating(restroom_id_str: str) -> tuple[float, int]:
    """Recalculate average rating and review count from all stored reviews for this restroom."""
    reviews = list(feedbacks_collection.find({"restroom_id": restroom_id_str}, {"rating": 1}))
    total = len(reviews)
    if total == 0:
        return 4.8, 0
    avg = round(sum(int(r.get("rating", 5)) for r in reviews) / total, 1)
    return avg, total


@router.post("/{restroom_id}/feedback", status_code=201)
def submit_restroom_feedback(restroom_id: str, payload: RestroomFeedbackCreate):
    obj_id = _parse_object_id(restroom_id)
    existing = restrooms_collection.find_one({"_id": obj_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Restroom not found")

    rid = str(existing["_id"])
    clean_tags = [t.strip() for t in payload.tags if isinstance(t, str) and t.strip()][:8]
    clean_comment = (payload.comment or "").strip() or None
    now = datetime.now(timezone.utc)

    if payload.token_id and ObjectId.is_valid(payload.token_id.strip()):
        tid_obj = ObjectId(payload.token_id.strip())
        token_doc = tokens_collection.find_one({"_id": tid_obj})
        if token_doc and str(token_doc.get("restroom_id") or "") == rid:
            if token_doc.get("has_feedback"):
                raise HTTPException(status_code=409, detail="Feedback already submitted for this visit.")
            tokens_collection.update_one(
                {"_id": tid_obj},
                {"$set": {"has_feedback": True, "feedback_rating": payload.rating, "updated_at": now}},
            )

    review_doc = {
        "restroom_id": rid,
        "token_id": payload.token_id.strip() if payload.token_id else None,
        "user_name": (payload.user_name or "Guest").strip(),
        "rating": int(payload.rating),
        "tags": clean_tags,
        "comment": clean_comment,
        "created_at": now,
    }
    res = feedbacks_collection.insert_one(review_doc)

    avg_rating, review_count = _recalculate_restroom_rating(rid)
    restrooms_collection.update_one(
        {"_id": obj_id},
        {"$set": {"hygiene_rating": avg_rating, "review_count": review_count}},
    )
    updated = restrooms_collection.find_one({"_id": obj_id})

    reward_coupon = None
    offer = _serialize_offer(existing.get("feedback_offer"))
    if offer and offer["enabled"] and offer["title"]:
        prefix = re.sub(r"[^A-Z0-9]", "", offer.get("coupon_prefix") or "QLR")[:10] or "QLR"
        code = f"{prefix}-{secrets.token_hex(3).upper()}"
        coupon_doc = {
            "code": code,
            "restroom_id": rid,
            "hotel_name": existing.get("name", "Partner Hotel"),
            "offer_title": offer["title"],
            "offer_terms": offer.get("terms", ""),
            "token_id": payload.token_id.strip() if payload.token_id else None,
            "user_name": (payload.user_name or "Guest").strip(),
            "status": "active",
            "created_at": now,
            "redeemed_at": None,
        }
        c_res = coupons_collection.insert_one(coupon_doc)
        coupon_doc["_id"] = c_res.inserted_id
        reward_coupon = _serialize_coupon(coupon_doc)

    return {
        "message": "Thank you for your feedback!",
        "feedback_id": str(res.inserted_id),
        "hygiene_rating": avg_rating,
        "review_count": review_count,
        "reward_coupon": reward_coupon,
        "data": serialize_restroom(updated),
    }


@router.get("/{restroom_id}/feedback")
def list_restroom_feedback(restroom_id: str, limit: int = 20):
    obj_id = _parse_object_id(restroom_id)
    existing = restrooms_collection.find_one({"_id": obj_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Restroom not found")

    rid = str(existing["_id"])
    cursor = feedbacks_collection.find({"restroom_id": rid}).sort("created_at", -1).limit(max(1, min(limit, 50)))
    items = []
    for doc in cursor:
        created = _ensure_utc(doc.get("created_at"))
        items.append(
            {
                "feedback_id": str(doc["_id"]),
                "user_name": doc.get("user_name", "Guest"),
                "rating": int(doc.get("rating", 5)),
                "tags": doc.get("tags") or [],
                "comment": doc.get("comment"),
                "created_at": created.isoformat() if created else None,
            }
        )
    return {
        "restroom_id": rid,
        "hygiene_rating": existing.get("hygiene_rating", 4.8),
        "review_count": existing.get("review_count", len(items)),
        "reviews": items,
    }


@router.post("/seed")
def seed_restrooms():
    id_by_name = ensure_seed_restrooms()
    return {"message": "All restrooms ready in DB", "ids": list(id_by_name.values())}


class RestroomOfferUpdate(BaseModel):
    enabled: bool = False
    title: str = ""
    terms: str = ""
    coupon_prefix: str = "QLR"


class CouponCodeAction(BaseModel):
    code: str


@router.patch("/{restroom_id}/offer")
def update_restroom_offer(restroom_id: str, payload: RestroomOfferUpdate):
    obj_id = _parse_object_id(restroom_id)
    existing = restrooms_collection.find_one({"_id": obj_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Restroom not found")

    clean_title = (payload.title or "").strip()
    if payload.enabled and not clean_title:
        raise HTTPException(status_code=400, detail="Offer title is required when enabling an offer.")

    clean_prefix = re.sub(r"[^A-Z0-9]", "", (payload.coupon_prefix or "QLR").upper())[:10] or "QLR"
    offer_doc = {
        "enabled": bool(payload.enabled),
        "title": clean_title,
        "terms": (payload.terms or "").strip(),
        "coupon_prefix": clean_prefix,
        "updated_at": datetime.now(timezone.utc),
    }

    restrooms_collection.update_one({"_id": obj_id}, {"$set": {"feedback_offer": offer_doc}})
    updated = restrooms_collection.find_one({"_id": obj_id})
    return {
        "message": "Feedback offer updated successfully",
        "feedback_offer": _serialize_offer(offer_doc),
        "data": serialize_restroom(updated),
    }


@router.get("/{restroom_id}/coupons")
def list_restroom_coupons(restroom_id: str, limit: int = 25):
    obj_id = _parse_object_id(restroom_id)
    existing = restrooms_collection.find_one({"_id": obj_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Restroom not found")

    rid = str(existing["_id"])
    cursor = (
        coupons_collection.find({"restroom_id": rid})
        .sort("created_at", -1)
        .limit(max(1, min(limit, 50)))
    )
    return {"restroom_id": rid, "coupons": [_serialize_coupon(doc) for doc in cursor]}


@router.post("/{restroom_id}/coupons/verify")
def verify_restroom_coupon(restroom_id: str, payload: CouponCodeAction):
    obj_id = _parse_object_id(restroom_id)
    existing = restrooms_collection.find_one({"_id": obj_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Restroom not found")

    rid = str(existing["_id"])
    clean_code = (payload.code or "").strip().upper()
    if not clean_code:
        raise HTTPException(status_code=400, detail="Coupon code is required")

    coupon = coupons_collection.find_one({"code": clean_code, "restroom_id": rid})
    if not coupon:
        raise HTTPException(status_code=404, detail="Coupon not found for this hotel")

    return {"valid": coupon.get("status") == "active", "coupon": _serialize_coupon(coupon)}


@router.post("/{restroom_id}/coupons/redeem")
def redeem_restroom_coupon(restroom_id: str, payload: CouponCodeAction):
    obj_id = _parse_object_id(restroom_id)
    existing = restrooms_collection.find_one({"_id": obj_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Restroom not found")

    rid = str(existing["_id"])
    clean_code = (payload.code or "").strip().upper()
    if not clean_code:
        raise HTTPException(status_code=400, detail="Coupon code is required")

    coupon = coupons_collection.find_one({"code": clean_code, "restroom_id": rid})
    if not coupon:
        raise HTTPException(status_code=404, detail="Coupon not found for this hotel")

    if coupon.get("status") == "redeemed":
        raise HTTPException(status_code=409, detail="Coupon has already been redeemed")

    now = datetime.now(timezone.utc)
    coupons_collection.update_one(
        {"_id": coupon["_id"]},
        {"$set": {"status": "redeemed", "redeemed_at": now}},
    )
    updated_coupon = coupons_collection.find_one({"_id": coupon["_id"]})
    return {
        "message": "Coupon redeemed successfully!",
        "coupon": _serialize_coupon(updated_coupon),
    }
