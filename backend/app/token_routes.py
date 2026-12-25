from datetime import datetime, timedelta, timezone
import math
import secrets
from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Header, HTTPException
from app.database import db
from app.models import SmartTokenBookRequest, TokenDecision, TokenRequestCreate

router = APIRouter(prefix="/tokens", tags=["Tokens"])
api_token_router = APIRouter(prefix="/api", tags=["Smart Tokens"])

tokens_collection = db["tokens"]
restrooms_collection = db["restrooms"]

ARRIVAL_WINDOW_MINUTES = 15
USAGE_SESSION_MINUTES = 10
TOKEN_EXPIRY_MINUTES = 15
ARRIVAL_RADIUS_METERS = 300.0
ACTIVE_UNCHECKED_STATUSES = {"PENDING", "APPROVED", "ON_THE_WAY", "ARRIVED", "WAITLISTED"}


def _haversine_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def _get_hotel_coords(hotel_doc: dict) -> tuple[float, float] | None:
    loc = hotel_doc.get("location") or {}
    coords = loc.get("coordinates")
    if isinstance(coords, list) and len(coords) == 2:
        return float(coords[1]), float(coords[0])
    if hotel_doc.get("lat") is not None and hotel_doc.get("lng") is not None:
        return float(hotel_doc["lat"]), float(hotel_doc["lng"])
    return None


def _get_category_occupancy(rid: str, category: str, hotel_doc: dict) -> tuple[int, int, int]:
    slots = hotel_doc.get("slots") or {"men": 2, "ladies": 2, "child": 1}
    total = int(slots.get(category, 1) or 1)
    occupied = tokens_collection.count_documents(
        {"restroom_id": rid, "category": category, "status": "CHECKED_IN"}
    )
    free = max(0, total - occupied)
    return total, occupied, free


def _recalculate_waitlist(rid: str, category: str) -> None:
    waiting = list(
        tokens_collection.find(
            {"restroom_id": rid, "category": category, "status": {"$in": ["ARRIVED", "WAITLISTED"]}}
        ).sort("created_at", 1)
    )
    for idx, doc in enumerate(waiting, start=1):
        tokens_collection.update_one(
            {"_id": doc["_id"]},
            {"$set": {"queue_position": idx, "estimated_wait_min": idx * 5}},
        )


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def expire_stale_tokens_for_restroom(restroom_id: str | None = None) -> int:
    """Auto-expire un-checked-in tokens whose 15-minute arrival window elapsed."""
    now = utc_now()
    query: dict = {
        "status": {"$in": list(ACTIVE_UNCHECKED_STATUSES)},
        "expires_at": {"$lt": now},
        "checked_in_at": None,
    }
    if restroom_id and restroom_id.strip():
        query["restroom_id"] = restroom_id.strip()

    res = tokens_collection.update_many(
        query,
        {
            "$set": {
                "status": "EXPIRED",
                "expired_reason": "No check-in before 15-minute timer",
                "updated_at": now,
            }
        },
    )
    return int(res.modified_count or 0)


def _compute_queue_position(doc: dict) -> int | None:
    rid = str(doc.get("restroom_id") or "")
    status = doc.get("status")
    created_at = ensure_utc(doc.get("created_at"))
    if not rid or status not in ACTIVE_UNCHECKED_STATUSES or not created_at:
        return None
    ahead = tokens_collection.count_documents(
        {
            "restroom_id": rid,
            "status": {"$in": list(ACTIVE_UNCHECKED_STATUSES)},
            "created_at": {"$lt": created_at},
        }
    )
    return ahead + 1


def serialize_token(doc: dict) -> dict:
    created_at = ensure_utc(doc.get("created_at"))
    arrival_expires_at = ensure_utc(doc.get("arrival_expires_at") or doc.get("expires_at"))
    session_started_at = ensure_utc(doc.get("session_started_at") or doc.get("checked_in_at"))
    session_expires_at = ensure_utc(doc.get("session_expires_at"))
    expires_at = session_expires_at if doc.get("status") == "CHECKED_IN" and session_expires_at else arrival_expires_at
    checked_in_at = session_started_at
    completed_at = ensure_utc(doc.get("completed_at"))
    now = utc_now()

    current_status = doc.get("status", "PENDING")
    if current_status in {"PENDING", "APPROVED", "ON_THE_WAY"} and not checked_in_at and arrival_expires_at and now > arrival_expires_at:
        current_status = "EXPIRED"
        tokens_collection.update_one(
            {"_id": doc["_id"], "status": {"$in": list(ACTIVE_UNCHECKED_STATUSES)}},
            {
                "$set": {
                    "status": "EXPIRED",
                    "expired_reason": "No check-in before 15-minute timer",
                    "updated_at": now,
                }
            },
        )

    remaining_seconds = 0
    if current_status == "CHECKED_IN" and session_expires_at:
        remaining_seconds = max(0, int((session_expires_at - now).total_seconds()))
    elif current_status in ACTIVE_UNCHECKED_STATUSES and arrival_expires_at and not checked_in_at:
        remaining_seconds = max(0, int((arrival_expires_at - now).total_seconds()))

    # Include gate landmark photo from the linked restroom when available
    gate_image = doc.get("gate_image")
    if gate_image is None and doc.get("restroom_id") and ObjectId.is_valid(str(doc.get("restroom_id"))):
        r_doc = restrooms_collection.find_one(
            {"_id": ObjectId(str(doc["restroom_id"]))},
            {"gate_image": 1},
        )
        if r_doc:
            gate_image = r_doc.get("gate_image")

    return {
        "token_id": str(doc["_id"]),
        "token_code": doc.get("token_code"),
        "verification_code": doc.get("verification_code") or doc.get("token_code"),
        "restroom_id": doc.get("restroom_id"),
        "restroom_name": doc.get("restroom_name"),
        "restroom_address": doc.get("restroom_address"),
        "restroom_location": doc.get("restroom_location"),
        "gate_image": gate_image or None,
        "user_name": doc.get("user_name"),
        "category": doc.get("category", "men"),
        "distance_meters": doc.get("distance_meters"),
        "user_lat": doc.get("user_lat"),
        "user_lon": doc.get("user_lon"),
        "status": current_status,
        "manager_note": doc.get("manager_note"),
        "queue_position": doc.get("queue_position") or _compute_queue_position({**doc, "status": current_status}),
        "estimated_wait_min": doc.get("estimated_wait_min", 0),
        "remaining_seconds": remaining_seconds,
        "grace_extended": bool(doc.get("grace_extended", False)),
        "has_feedback": bool(doc.get("has_feedback", False)),
        "created_at": created_at.isoformat() if created_at else None,
        "expires_at": expires_at.isoformat() if expires_at else None,
        "arrival_expires_at": arrival_expires_at.isoformat() if arrival_expires_at else None,
        "session_started_at": session_started_at.isoformat() if session_started_at else None,
        "session_expires_at": session_expires_at.isoformat() if session_expires_at else None,
        "checked_in_at": checked_in_at.isoformat() if checked_in_at else None,
        "completed_at": completed_at.isoformat() if completed_at else None,
        "responded_at": ensure_utc(doc.get("responded_at")).isoformat() if doc.get("responded_at") else None,
    }


@router.get("")
@router.get("/")
def list_tokens(
    status: str | None = None,
    restroom_id: str | None = None,
    user_name: str | None = None,
    limit: int = 30,
):
    expire_stale_tokens_for_restroom(restroom_id)
    query: dict = {}
    if status and status.upper() != "ALL":
        query["status"] = status.upper()
    if restroom_id and restroom_id.strip():
        query["restroom_id"] = restroom_id.strip()
    if user_name and user_name.strip():
        query["user_name"] = user_name.strip()

    cursor = tokens_collection.find(query).sort("created_at", -1).limit(max(1, min(limit, 100)))
    items = [serialize_token(doc) for doc in cursor]
    return {"tokens": items, "data": items}


@router.get("/queue/{restroom_id}")
def get_restroom_queue_summary(restroom_id: str):
    """Return isolated aggregate queue metrics for a single hotel restroom."""
    rid = restroom_id.strip()
    if not ObjectId.is_valid(rid):
        raise HTTPException(status_code=400, detail="Invalid restroom_id format")

    restroom = restrooms_collection.find_one({"_id": ObjectId(rid)})
    if not restroom:
        raise HTTPException(status_code=404, detail="Restroom not found")

    expire_stale_tokens_for_restroom(rid)
    now = utc_now()
    active_pending = tokens_collection.count_documents({"restroom_id": rid, "status": "PENDING"})
    approved_active = tokens_collection.count_documents(
        {
            "restroom_id": rid,
            "status": "APPROVED",
            "checked_in_at": None,
        }
    )
    approved_recent = tokens_collection.count_documents(
        {
            "restroom_id": rid,
            "status": {"$in": ["APPROVED", "CHECKED_IN", "COMPLETED"]},
            "responded_at": {"$gte": now - timedelta(minutes=15)},
        }
    )
    waiting_total = active_pending + approved_active
    est_wait = waiting_total * 3

    return {
        "restroom_id": rid,
        "restroom_name": restroom.get("name"),
        "pending_count": waiting_total,
        "approved_recent_count": approved_recent,
        "estimated_wait_mins": est_wait,
    }


@router.post("/request", status_code=201)
def request_token(payload: TokenRequestCreate):
    try:
        obj_id = ObjectId(payload.restroom_id)
    except InvalidId:
        raise HTTPException(status_code=400, detail="Invalid restroom_id format")

    restroom = restrooms_collection.find_one({"_id": obj_id})
    if not restroom:
        raise HTTPException(status_code=404, detail="Restroom not found")

    rid = str(restroom["_id"])
    expire_stale_tokens_for_restroom(rid)

    now = utc_now()
    expires_at = now + timedelta(minutes=TOKEN_EXPIRY_MINUTES)
    token_code = f"QL-{secrets.randbelow(9000) + 1000}"
    verification_code = f"{secrets.randbelow(900000) + 100000}"

    doc = {
        "token_code": token_code,
        "verification_code": verification_code,
        "restroom_id": rid,
        "restroom_name": restroom.get("name"),
        "restroom_address": restroom.get("address"),
        "restroom_location": restroom.get("location"),
        "gate_image": restroom.get("gate_image"),
        "user_name": payload.user_name,
        "user_lat": payload.user_lat,
        "user_lon": payload.user_lon,
        "status": "PENDING",
        "manager_note": None,
        "has_feedback": False,
        "created_at": now,
        "expires_at": expires_at,
        "checked_in_at": None,
        "completed_at": None,
        "updated_at": now,
        "responded_at": None,
    }

    result = tokens_collection.insert_one(doc)
    created = tokens_collection.find_one({"_id": result.inserted_id})
    return {
        "message": f"Token generated. Valid for {TOKEN_EXPIRY_MINUTES} minutes.",
        "data": serialize_token(created),
    }


@router.get("/{token_id}")
def get_token_status(token_id: str, restroom_id: str | None = None):
    try:
        obj_id = ObjectId(token_id)
    except InvalidId:
        raise HTTPException(status_code=400, detail="Invalid token_id format")

    doc = tokens_collection.find_one({"_id": obj_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Token not found")

    if restroom_id and restroom_id.strip():
        if doc.get("restroom_id") != restroom_id.strip():
            raise HTTPException(
                status_code=403,
                detail="This token belongs to another hotel restroom.",
            )

    return {"data": serialize_token(doc)}


@router.post("/{token_id}/decision")
def decide_token(token_id: str, payload: TokenDecision):
    try:
        obj_id = ObjectId(token_id)
    except InvalidId:
        raise HTTPException(status_code=400, detail="Invalid token_id format")

    doc = tokens_collection.find_one({"_id": obj_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Token not found")

    if payload.restroom_id and payload.restroom_id.strip():
        if doc.get("restroom_id") != payload.restroom_id.strip():
            raise HTTPException(
                status_code=403,
                detail="This token belongs to another hotel restroom.",
            )

    now = utc_now()
    expires_at = ensure_utc(doc.get("expires_at"))
    current_status = doc.get("status", "PENDING")

    if current_status in ACTIVE_UNCHECKED_STATUSES and not doc.get("checked_in_at") and expires_at and now > expires_at:
        tokens_collection.update_one(
            {"_id": obj_id},
            {"$set": {"status": "EXPIRED", "expired_reason": "No check-in before 15-minute timer", "updated_at": now}},
        )
        raise HTTPException(status_code=400, detail="Token expired after 15 minutes without check-in")

    decision = payload.decision
    updates: dict = {"updated_at": now}
    if payload.manager_note is not None:
        updates["manager_note"] = payload.manager_note

    if decision in ("APPROVED", "REJECTED"):
        if current_status != "PENDING":
            raise HTTPException(status_code=400, detail=f"Token already {current_status}")
        updates["status"] = decision
        updates["responded_at"] = now
    elif decision == "CHECKED_IN":
        if current_status not in ("PENDING", "APPROVED"):
            raise HTTPException(status_code=400, detail=f"Cannot check in token with status {current_status}")
        updates["status"] = "CHECKED_IN"
        updates["checked_in_at"] = now
        if not doc.get("responded_at"):
            updates["responded_at"] = now
    elif decision == "COMPLETED":
        if current_status not in ("PENDING", "APPROVED", "CHECKED_IN"):
            raise HTTPException(status_code=400, detail=f"Cannot complete token with status {current_status}")
        updates["status"] = "COMPLETED"
        updates["completed_at"] = now
        if not doc.get("checked_in_at"):
            updates["checked_in_at"] = now
        if not doc.get("responded_at"):
            updates["responded_at"] = now

    tokens_collection.update_one({"_id": obj_id}, {"$set": updates})
    updated = tokens_collection.find_one({"_id": obj_id})
    return {"message": f"Token {decision.lower()}", "data": serialize_token(updated)}


@router.post("/{token_id}/complete")
def complete_token_visit(token_id: str):
    """Allow user or desk to mark an approved/checked-in visit completed so feedback can be submitted."""
    try:
        obj_id = ObjectId(token_id)
    except InvalidId:
        raise HTTPException(status_code=400, detail="Invalid token_id format")

    doc = tokens_collection.find_one({"_id": obj_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Token not found")

    now = utc_now()
    current_status = doc.get("status", "PENDING")
    expires_at = ensure_utc(doc.get("expires_at"))

    if current_status in ACTIVE_UNCHECKED_STATUSES and not doc.get("checked_in_at") and expires_at and now > expires_at:
        tokens_collection.update_one(
            {"_id": obj_id},
            {"$set": {"status": "EXPIRED", "updated_at": now}},
        )
        raise HTTPException(status_code=400, detail="Token already expired.")

    if current_status in ("REJECTED", "EXPIRED"):
        raise HTTPException(status_code=400, detail=f"Cannot complete a {current_status.lower()} token.")

    tokens_collection.update_one(
        {"_id": obj_id},
        {
            "$set": {
                "status": "COMPLETED",
                "completed_at": now,
                "checked_in_at": doc.get("checked_in_at") or now,
                "responded_at": doc.get("responded_at") or now,
                "updated_at": now,
            }
        },
    )
    updated = tokens_collection.find_one({"_id": obj_id})
    return {"message": "Visit marked completed", "data": serialize_token(updated)}


def _find_token_by_id_or_code(token_id: str) -> dict:
    clean = (token_id or "").strip()
    doc = None
    if ObjectId.is_valid(clean):
        doc = tokens_collection.find_one({"_id": ObjectId(clean)})
    else:
        doc = tokens_collection.find_one({"token_code": clean.upper()})
    if not doc:
        raise HTTPException(status_code=404, detail="Token not found")
    return doc


@api_token_router.post("/tokens/book", status_code=201)
def book_smart_token(payload: SmartTokenBookRequest):
    rid = (payload.hotel_id or payload.restroom_id or "").strip()
    if not rid or not ObjectId.is_valid(rid):
        raise HTTPException(status_code=400, detail="Valid hotel_id or restroom_id is required.")

    hotel = restrooms_collection.find_one({"_id": ObjectId(rid)})
    if not hotel:
        raise HTTPException(status_code=404, detail="Hotel/Restroom not found.")

    if hotel.get("status") == "Temporarily Closed":
        raise HTTPException(status_code=400, detail="This washroom is temporarily closed.")

    expire_stale_tokens_for_restroom(rid)

    now = utc_now()
    distance_m = None
    coords = _get_hotel_coords(hotel)
    if payload.user_lat is not None and payload.user_lon is not None and coords:
        distance_m = round(_haversine_meters(payload.user_lat, payload.user_lon, coords[0], coords[1]), 1)

    category = payload.category or "men"
    _total, _occ, free_stalls = _get_category_occupancy(rid, category, hotel)

    if distance_m is not None and distance_m <= ARRIVAL_RADIUS_METERS:
        status = "ARRIVED" if free_stalls > 0 else "WAITLISTED"
        arrival_expires_at = now + timedelta(minutes=ARRIVAL_WINDOW_MINUTES)
    else:
        status = "ON_THE_WAY"
        arrival_expires_at = now + timedelta(minutes=ARRIVAL_WINDOW_MINUTES)

    code_num = secrets.randbelow(9000) + 1000
    token_code = f"QL-{code_num}"
    doc = {
        "restroom_id": rid,
        "restroom_name": hotel.get("name", "Partner Hotel"),
        "restroom_address": hotel.get("address") or hotel.get("area") or "",
        "restroom_location": hotel.get("location"),
        "gate_image": hotel.get("gate_image"),
        "user_name": (payload.user_name or "Guest").strip(),
        "category": category,
        "user_lat": payload.user_lat,
        "user_lon": payload.user_lon,
        "distance_meters": distance_m,
        "token_code": token_code,
        "verification_code": token_code,
        "status": status,
        "stall_locked": False,
        "queue_position": None,
        "estimated_wait_min": 0,
        "grace_extended": False,
        "has_feedback": False,
        "created_at": now,
        "updated_at": now,
        "expires_at": arrival_expires_at,
        "arrival_expires_at": arrival_expires_at,
        "session_started_at": None,
        "session_expires_at": None,
        "checked_in_at": None,
        "completed_at": None,
    }
    res = tokens_collection.insert_one(doc)
    if status in {"ARRIVED", "WAITLISTED"}:
        _recalculate_waitlist(rid, category)
    saved = tokens_collection.find_one({"_id": res.inserted_id})
    return {
        "message": f"Token {token_code} issued ({status}).",
        "stall_locked": False,
        "data": serialize_token(saved),
    }


@api_token_router.post("/tokens/{token_id}/arrive")
def mark_token_arrived(token_id: str):
    doc = _find_token_by_id_or_code(token_id)
    rid = str(doc.get("restroom_id") or "")
    category = doc.get("category", "men")
    hotel = restrooms_collection.find_one({"_id": ObjectId(rid)}) if ObjectId.is_valid(rid) else None
    _total, _occ, free_stalls = _get_category_occupancy(rid, category, hotel or {})

    now = utc_now()
    new_status = "ARRIVED" if free_stalls > 0 else "WAITLISTED"
    tokens_collection.update_one(
        {"_id": doc["_id"]},
        {"$set": {"status": new_status, "updated_at": now}},
    )
    _recalculate_waitlist(rid, category)
    updated = tokens_collection.find_one({"_id": doc["_id"]})
    return {"message": f"Marked as {new_status}.", "data": serialize_token(updated)}


@api_token_router.post("/tokens/{token_id}/check-in")
def check_in_token(token_id: str, x_user_role: str | None = Header(default=None)):
    if x_user_role and x_user_role.lower() == "user":
        raise HTTPException(status_code=403, detail="Only verified hotel managers can check in tokens.")
    doc = _find_token_by_id_or_code(token_id)
    rid = str(doc.get("restroom_id") or "")
    category = doc.get("category", "men")
    hotel = restrooms_collection.find_one({"_id": ObjectId(rid)}) if ObjectId.is_valid(rid) else None
    if not hotel:
        raise HTTPException(status_code=404, detail="Hotel not found.")

    total, occupied, free_stalls = _get_category_occupancy(rid, category, hotel)
    if free_stalls <= 0:
        raise HTTPException(
            status_code=409,
            detail=f"All {category} stalls ({total}) are currently occupied. Please wait for check-out.",
        )

    now = utc_now()
    session_expires = now + timedelta(minutes=USAGE_SESSION_MINUTES)
    tokens_collection.update_one(
        {"_id": doc["_id"]},
        {
            "$set": {
                "status": "CHECKED_IN",
                "stall_locked": True,
                "queue_position": None,
                "estimated_wait_min": 0,
                "session_started_at": now,
                "session_expires_at": session_expires,
                "checked_in_at": now,
                "expires_at": session_expires,
                "updated_at": now,
            }
        },
    )
    _recalculate_waitlist(rid, category)
    updated = tokens_collection.find_one({"_id": doc["_id"]})
    return {"message": "Checked in! 10-minute usage timer started.", "data": serialize_token(updated)}


@api_token_router.post("/tokens/{token_id}/check-out")
def check_out_token(token_id: str, x_user_role: str | None = Header(default=None)):
    if x_user_role and x_user_role.lower() == "user":
        raise HTTPException(status_code=403, detail="Only verified hotel managers can check out tokens.")
    doc = _find_token_by_id_or_code(token_id)
    rid = str(doc.get("restroom_id") or "")
    category = doc.get("category", "men")
    now = utc_now()

    tokens_collection.update_one(
        {"_id": doc["_id"]},
        {
            "$set": {
                "status": "COMPLETED",
                "stall_locked": False,
                "completed_at": now,
                "updated_at": now,
            }
        },
    )
    _recalculate_waitlist(rid, category)
    updated = tokens_collection.find_one({"_id": doc["_id"]})
    return {"message": "Checked out! Stall released.", "data": serialize_token(updated)}


@api_token_router.post("/tokens/{token_id}/extend")
def extend_token_session(token_id: str):
    doc = _find_token_by_id_or_code(token_id)
    if doc.get("status") != "CHECKED_IN":
        raise HTTPException(status_code=400, detail="Only CHECKED_IN sessions can be extended.")
    if doc.get("grace_extended"):
        raise HTTPException(status_code=409, detail="Extension already used for this session.")

    rid = str(doc.get("restroom_id") or "")
    category = doc.get("category", "men")
    waitlist_count = tokens_collection.count_documents(
        {"restroom_id": rid, "category": category, "status": {"$in": ["ARRIVED", "WAITLISTED"]}}
    )

    current_exp = ensure_utc(doc.get("session_expires_at") or doc.get("expires_at")) or utc_now()
    if waitlist_count == 0:
        extra_minutes = 5
        msg = "Session extended by +5 minutes."
        peak_hour = False
    else:
        extra_minutes = 2
        msg = "Peak hour active: waitlist users are waiting. Only +2 min grace buffer granted."
        peak_hour = True

    new_exp = current_exp + timedelta(minutes=extra_minutes)
    tokens_collection.update_one(
        {"_id": doc["_id"]},
        {
            "$set": {
                "session_expires_at": new_exp,
                "expires_at": new_exp,
                "grace_extended": True,
                "updated_at": utc_now(),
            }
        },
    )
    updated = tokens_collection.find_one({"_id": doc["_id"]})
    return {
        "message": msg,
        "peak_hour": peak_hour,
        "extra_minutes": extra_minutes,
        "data": serialize_token(updated),
    }


@api_token_router.get("/hotel/{hotel_id}/tokens")
def get_hotel_grouped_tokens(hotel_id: str, x_user_role: str | None = Header(default=None)):
    if x_user_role and x_user_role.lower() == "user":
        raise HTTPException(status_code=403, detail="Only verified hotel managers can view hotel token queues.")
    rid = hotel_id.strip()
    if not ObjectId.is_valid(rid):
        raise HTTPException(status_code=400, detail="Invalid hotel_id format.")

    hotel = restrooms_collection.find_one({"_id": ObjectId(rid)})
    if not hotel:
        raise HTTPException(status_code=404, detail="Hotel not found.")

    expire_stale_tokens_for_restroom(rid)

    active_inside = [
        serialize_token(d)
        for d in tokens_collection.find({"restroom_id": rid, "status": "CHECKED_IN"}).sort("session_started_at", 1)
    ]
    waiting_at_venue = [
        serialize_token(d)
        for d in tokens_collection.find(
            {"restroom_id": rid, "status": {"$in": ["ARRIVED", "WAITLISTED", "APPROVED", "PENDING"]}}
        ).sort("created_at", 1)
    ]
    coming_soon = [
        serialize_token(d)
        for d in tokens_collection.find({"restroom_id": rid, "status": "ON_THE_WAY"}).sort("created_at", 1)
    ]

    slot_summary = {}
    for cat in ("men", "ladies", "child"):
        total, occ, free = _get_category_occupancy(rid, cat, hotel)
        slot_summary[cat] = {"total": total, "occupied": occ, "free": free}

    return {
        "hotel_id": rid,
        "slot_summary": slot_summary,
        "active_inside": active_inside,
        "waiting_at_venue": waiting_at_venue,
        "coming_soon": coming_soon,
    }
