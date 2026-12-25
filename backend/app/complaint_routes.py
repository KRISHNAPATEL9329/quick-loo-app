from datetime import datetime, timezone
from typing import Literal, Optional
from bson import ObjectId
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field
from app.database import db

router = APIRouter(prefix="/api/complaints", tags=["Hotel Complaints"])

complaints_collection = db["hotel_complaints"]
restrooms_collection = db["restrooms"]

ComplaintCategory = Literal[
    "Cleanliness/Dirty",
    "No Water",
    "Broken Lock/Door",
    "No Soap/Tissue",
    "Bad Smell",
    "Overcharging/Staff",
    "Safety",
    "Other",
]

ComplaintSeverity = Literal["Low", "Medium", "High/Urgent"]
ComplaintStatus = Literal["OPEN", "IN_PROGRESS", "RESOLVED"]


class ComplaintCreate(BaseModel):
    hotel_id: Optional[str] = Field(default=None, max_length=64)
    restroom_id: Optional[str] = Field(default=None, max_length=64)
    token_id: Optional[str] = Field(default=None, max_length=64)
    user_id: Optional[str] = Field(default=None, max_length=64)
    user_name: str = Field(default="Guest", max_length=80)
    category: ComplaintCategory = "Cleanliness/Dirty"
    severity: ComplaintSeverity = "Medium"
    description: str = Field(..., min_length=3, max_length=800)
    photo_url: Optional[str] = Field(default=None, max_length=500)


class ComplaintStatusUpdate(BaseModel):
    status: Literal["IN_PROGRESS", "RESOLVED"]
    manager_note: Optional[str] = Field(default=None, max_length=400)


def _serialize_complaint(doc: dict) -> dict:
    created = doc.get("created_at")
    updated = doc.get("updated_at")
    return {
        "id": str(doc["_id"]),
        "hotel_id": doc.get("hotel_id", ""),
        "restroom_id": doc.get("restroom_id", ""),
        "hotel_name": doc.get("hotel_name", "Partner Hotel"),
        "token_id": doc.get("token_id"),
        "user_id": doc.get("user_id"),
        "user_name": doc.get("user_name", "Guest"),
        "category": doc.get("category", "Other"),
        "severity": doc.get("severity", "Medium"),
        "description": doc.get("description", ""),
        "photo_url": doc.get("photo_url"),
        "status": doc.get("status", "OPEN"),
        "manager_note": doc.get("manager_note"),
        "created_at": created.isoformat() if isinstance(created, datetime) else None,
        "updated_at": updated.isoformat() if isinstance(updated, datetime) else None,
    }


@router.post("", status_code=201)
def create_complaint(payload: ComplaintCreate):
    rid = (payload.hotel_id or payload.restroom_id or "").strip()
    if not rid or not ObjectId.is_valid(rid):
        raise HTTPException(status_code=400, detail="Valid hotel_id or restroom_id is required.")

    hotel = restrooms_collection.find_one({"_id": ObjectId(rid)})
    if not hotel:
        raise HTTPException(status_code=404, detail="Hotel/Restroom not found.")

    now = datetime.now(timezone.utc)
    doc = {
        "hotel_id": rid,
        "restroom_id": rid,
        "hotel_name": hotel.get("name", "Partner Hotel"),
        "token_id": payload.token_id.strip() if payload.token_id else None,
        "user_id": payload.user_id.strip() if payload.user_id else None,
        "user_name": (payload.user_name or "Guest").strip(),
        "category": payload.category,
        "severity": payload.severity,
        "description": payload.description.strip(),
        "photo_url": payload.photo_url.strip() if payload.photo_url else None,
        "status": "OPEN",
        "manager_note": None,
        "created_at": now,
        "updated_at": now,
    }
    res = complaints_collection.insert_one(doc)
    doc["_id"] = res.inserted_id
    return {
        "message": "Aapki shikayat hotel manager ko bhej di gayi hai.",
        "complaint": _serialize_complaint(doc),
    }


@router.get("/hotel/{hotel_id}")
def list_hotel_complaints(
    hotel_id: str,
    status: Optional[ComplaintStatus] = Query(default=None),
    limit: int = Query(default=30, ge=1, le=100),
):
    rid = hotel_id.strip()
    if not ObjectId.is_valid(rid):
        raise HTTPException(status_code=400, detail="Invalid hotel_id format.")

    query: dict = {"hotel_id": rid}
    if status:
        query["status"] = status

    cursor = complaints_collection.find(query).sort("created_at", -1).limit(limit)
    items = [_serialize_complaint(doc) for doc in cursor]
    return {"hotel_id": rid, "count": len(items), "complaints": items}


@router.patch("/{complaint_id}/status")
def update_complaint_status(complaint_id: str, payload: ComplaintStatusUpdate):
    cid = complaint_id.strip()
    if not ObjectId.is_valid(cid):
        raise HTTPException(status_code=400, detail="Invalid complaint_id format.")

    existing = complaints_collection.find_one({"_id": ObjectId(cid)})
    if not existing:
        raise HTTPException(status_code=404, detail="Complaint not found.")

    now = datetime.now(timezone.utc)
    update_fields: dict = {"status": payload.status, "updated_at": now}
    if payload.manager_note is not None:
        update_fields["manager_note"] = payload.manager_note.strip() or None

    complaints_collection.update_one({"_id": ObjectId(cid)}, {"$set": update_fields})
    updated = complaints_collection.find_one({"_id": ObjectId(cid)})
    return {
        "message": f"Complaint marked as {payload.status}.",
        "complaint": _serialize_complaint(updated),
    }
