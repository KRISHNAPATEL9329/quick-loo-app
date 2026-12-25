from datetime import datetime, timezone
import logging
from typing import Literal, Optional
from bson import ObjectId
from fastapi import APIRouter, HTTPException, Query
from google.genai import types
from pydantic import BaseModel, Field
from app.database import db
from app.gemini_helper import (
    check_rate_limit,
    generate_gemini_reply,
    get_gemini_api_key,
    has_complaint_intent,
)
from app.restroom_routes import _build_queue_summary_map, serialize_restroom

logger = logging.getLogger("quickloo.chat")

router = APIRouter(prefix="/api/chat", tags=["Booking Chat"])

tokens_collection = db["tokens"]
restrooms_collection = db["restrooms"]
chats_collection = db["booking_chats"]

DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"


class BookingMessageCreate(BaseModel):
    sender_role: Literal["user", "manager"]
    sender_name: str = Field(default="Guest", min_length=1, max_length=80)
    text: str = Field(..., min_length=1, max_length=1200)
    restroom_id: Optional[str] = Field(default=None)


class BookingAiReplyRequest(BaseModel):
    token_id: str = Field(..., min_length=1)
    user_message: Optional[str] = Field(default=None, max_length=1200)
    language_hint: Optional[str] = Field(default=None, max_length=30)


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _parse_token_doc(token_id: str, restroom_id: str | None = None) -> dict:
    clean_tid = (token_id or "").strip()
    if not clean_tid:
        raise HTTPException(status_code=400, detail="token_id is required.")

    token_doc = None
    if ObjectId.is_valid(clean_tid):
        token_doc = tokens_collection.find_one({"_id": ObjectId(clean_tid)})
    else:
        token_doc = tokens_collection.find_one({"token_code": clean_tid.upper()})

    if not token_doc:
        raise HTTPException(status_code=404, detail="Booking token not found.")

    if restroom_id and restroom_id.strip():
        if str(token_doc.get("restroom_id") or "") != restroom_id.strip():
            raise HTTPException(
                status_code=403,
                detail="Access denied: this booking chat belongs to another hotel.",
            )
    return token_doc


def _serialize_message(doc: dict) -> dict:
    created = _ensure_utc(doc.get("created_at"))
    return {
        "message_id": str(doc["_id"]),
        "token_id": doc.get("token_id"),
        "restroom_id": doc.get("restroom_id"),
        "sender_role": doc.get("sender_role", "user"),  # "user" | "manager" | "ai_assistant"
        "sender_name": doc.get("sender_name", "User"),
        "text": doc.get("text", ""),
        "is_ai": bool(doc.get("is_ai", False)),
        "created_at": created.isoformat() if created else None,
    }


@router.get("/booking/{token_id}")
def get_booking_chat(
    token_id: str,
    restroom_id: Optional[str] = Query(default=None),
    limit: int = Query(default=60, ge=1, le=200),
):
    token_doc = _parse_token_doc(token_id, restroom_id)
    rid = str(token_doc.get("restroom_id") or "")

    cursor = (
        chats_collection.find({"token_id": token_id, "restroom_id": rid})
        .sort("created_at", 1)
        .limit(limit)
    )
    messages = [_serialize_message(m) for m in cursor]
    manager_replied = any(m["sender_role"] == "manager" for m in messages)

    hotel_summary = None
    if ObjectId.is_valid(rid):
        hotel_doc = restrooms_collection.find_one({"_id": ObjectId(rid)})
        if hotel_doc:
            qmap = _build_queue_summary_map([rid])
            hotel_summary = serialize_restroom(hotel_doc, queue_summary=qmap.get(rid))

    return {
        "token_id": token_id,
        "token_code": token_doc.get("token_code"),
        "token_status": token_doc.get("status", "PENDING"),
        "restroom_id": rid,
        "restroom_name": token_doc.get("restroom_name"),
        "manager_replied": manager_replied,
        "hotel": hotel_summary,
        "messages": messages,
    }


@router.post("/booking/{token_id}/message", status_code=201)
def post_booking_message(token_id: str, payload: BookingMessageCreate):
    token_doc = _parse_token_doc(token_id, payload.restroom_id)
    rid = str(token_doc.get("restroom_id") or "")

    clean_text = payload.text.strip()
    if not clean_text:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    now = _utc_now()
    msg_doc = {
        "token_id": token_id,
        "restroom_id": rid,
        "sender_role": payload.sender_role,
        "sender_name": payload.sender_name.strip() or ("Manager" if payload.sender_role == "manager" else "Guest"),
        "text": clean_text,
        "is_ai": False,
        "created_at": now,
    }
    res = chats_collection.insert_one(msg_doc)
    created = chats_collection.find_one({"_id": res.inserted_id})
    return {"message": _serialize_message(created)}


@router.post("/ai-reply")
async def generate_booking_ai_reply(payload: BookingAiReplyRequest):
    token_doc = _parse_token_doc(payload.token_id)
    if not check_rate_limit(f"chat:{str(token_doc['_id'])}"):
        raise HTTPException(status_code=429, detail="Too many AI requests. Please wait a moment.")
    rid = str(token_doc.get("restroom_id") or "")

    history_docs = list(
        chats_collection.find({"token_id": payload.token_id, "restroom_id": rid})
        .sort("created_at", 1)
        .limit(30)
    )

    # Check whether a human manager already replied after the latest user message
    last_user_idx = -1
    last_manager_idx = -1
    for idx, m in enumerate(history_docs):
        if m.get("sender_role") == "user":
            last_user_idx = idx
        elif m.get("sender_role") == "manager":
            last_manager_idx = idx

    if last_manager_idx > last_user_idx and last_manager_idx != -1:
        return {"skipped": True, "reason": "Human manager has already replied.", "message": None}

    latest_user_text = (payload.user_message or "").strip()
    if not latest_user_text and last_user_idx >= 0:
        latest_user_text = (history_docs[last_user_idx].get("text") or "").strip()
    if not latest_user_text:
        raise HTTPException(status_code=400, detail="No user message available for AI reply.")

    api_key = get_gemini_api_key()
    if not api_key:
        logger.warning("GEMINI_API_KEY missing; returning fallback hotel desk reply.")
        fallback_text = (
            f"Thanks for messaging {hotel['name']}! Your token {token_doc.get('token_code')} is "
            f"{token_doc.get('status', 'PENDING')}. Our desk manager will reply shortly."
        )
        ai_doc = {
            "token_id": str(token_doc["_id"]),
            "restroom_id": rid,
            "sender_role": "ai_assistant",
            "sender_name": f"{hotel['name']} AI Desk",
            "text": fallback_text,
            "is_ai": True,
            "created_at": _utc_now(),
        }
        ins = chats_collection.insert_one(ai_doc)
        saved = chats_collection.find_one({"_id": ins.inserted_id})
        return {
            "skipped": False,
            "ai_generated": False,
            "fallback": True,
            "model": "fallback",
            "message": _serialize_message(saved),
        }

    hotel_doc = restrooms_collection.find_one({"_id": ObjectId(rid)}) if ObjectId.is_valid(rid) else None
    qmap = _build_queue_summary_map([rid]) if rid else {}
    hotel = serialize_restroom(hotel_doc, queue_summary=qmap.get(rid)) if hotel_doc else {
        "name": token_doc.get("restroom_name") or "Partner Hotel",
        "address": token_doc.get("restroom_address") or "",
        "base_fee": 10,
        "is_free": False,
        "status": "Open",
        "hygiene": "Sanitized & Clean",
        "timings": "Open 24 Hours",
        "facilities": ["Sanitizer", "Clean Water"],
        "is_accessible": True,
        "slots": {"men": 2, "ladies": 2, "child": 1},
        "queue_summary": {"pending_count": 0, "estimated_wait_mins": 0},
    }

    q = hotel.get("queue_summary") or {}
    slots = hotel.get("slots") or {}
    facilities_str = ", ".join(hotel.get("facilities") or ["Sanitizer", "Clean Water"])
    price_str = "Free (₹0)" if hotel.get("is_free") or float(hotel.get("base_fee") or 0) == 0 else f"₹{hotel.get('base_fee')}"
    lang_hint = (payload.language_hint or "").strip()

    system_prompt = (
        f"You are the 24/7 AI Reception & Washroom Desk Assistant for '{hotel['name']}'. "
        "You are replying in an active booking chat while the human hotel manager is away/busy. "
        "Use ONLY these verified live facts for this specific hotel:\n"
        f"- Hotel / Washroom: {hotel['name']}\n"
        f"- Address / Entrance Area: {hotel.get('address') or 'See map pin'}\n"
        f"- GPS Coordinates: {hotel.get('lat')}, {hotel.get('lng')}\n"
        f"- Pricing: {price_str}\n"
        f"- Current Status: {hotel.get('status')} ({hotel.get('hygiene')})\n"
        f"- Open Timings: {hotel.get('timings', 'Open 24 Hours')}\n"
        f"- Facilities: {facilities_str}\n"
        f"- Wheelchair / Step-Free Accessible: {'Yes' if hotel.get('is_accessible') else 'Standard entry'}\n"
        f"- Available Stalls: Men {slots.get('men', 0)}, Ladies {slots.get('ladies', 0)}, Child {slots.get('child', 0)}\n"
        f"- Live Queue for this Hotel: {q.get('pending_count', 0)} waiting, est. wait ~{q.get('estimated_wait_mins', 0)} mins\n"
        f"- User's Booking Token: {token_doc.get('token_code')} (Status: {token_doc.get('status')})\n"
        "\nRules:\n"
        "1. Reply naturally in the same language as the user's message (Hindi, Hinglish, or English"
        + (f"; user prefers {lang_hint}" if lang_hint else "")
        + ").\n"
        "2. Directly answer the user's specific question concisely and naturally (1 to 3 short sentences) — do NOT repeat a generic greeting or template.\n"
        "3. Stay focused on Quick-Loo app, washroom booking/token, timings, hygiene, queue, and safety; politely refuse off-topic questions.\n"
        "4. Never invent facilities or prices not listed above. If a human manager confirmation is needed, say you have logged the note for the front desk."
    )

    contents: list[types.Content] = []
    for m in history_docs[-5:]:
        txt = (m.get("text") or "").strip()
        if not txt:
            continue
        contents.append(
            types.Content(
                role="user" if m.get("sender_role") == "user" else "model",
                parts=[types.Part.from_text(text=txt)],
            )
        )
    if not contents or contents[-1].role != "user":
        contents.append(types.Content(role="user", parts=[types.Part.from_text(text=latest_user_text)]))

    model_used = "fallback"
    is_fallback = False
    try:
        reply_text, model_used = generate_gemini_reply(
            api_key=api_key,
            system_instruction=system_prompt,
            contents=contents,
            temperature=0.2,
            max_output_tokens=260,
        )
        if not reply_text:
            raise ValueError("Empty response from Gemini.")
    except Exception as exc:
        status_code = getattr(exc, "code", None) or getattr(exc, "status_code", None) or "unknown"
        logger.error("POST /api/chat/ai-reply upstream failure (status=%s): %s", status_code, exc)
        is_fallback = True
        reply_text = (
            f"Hi! For {hotel['name']} (Token {token_doc.get('token_code')}, "
            f"Status: {token_doc.get('status', 'PENDING')}), timings are {hotel.get('timings', 'Open 24 Hours')}. "
            "Our hotel manager will assist you shortly."
        )

    ai_doc = {
        "token_id": str(token_doc["_id"]),
        "restroom_id": rid,
        "sender_role": "ai_assistant",
        "sender_name": f"{hotel['name']} AI Desk",
        "text": reply_text,
        "is_ai": True,
        "created_at": _utc_now(),
    }
    ins = chats_collection.insert_one(ai_doc)
    saved = chats_collection.find_one({"_id": ins.inserted_id})
    suggested_actions: list[dict[str, str]] = []
    combined = f"{latest_user_text} {reply_text}".lower()
    if has_complaint_intent(combined):
        suggested_actions.append({"id": "report_issue", "label": "Report Issue"})
    if any(k in combined for k in ("direction", "route", "map", "kahan", "paas", "walk", "landmark", "gate")):
        suggested_actions.append({"id": "open_route", "label": "Directions"})
    if any(k in combined for k in ("token", "status", "pass", "expiry", "expire")):
        suggested_actions.append({"id": "view_token", "label": "View Token"})
    if is_fallback or any(k in combined for k in ("manager", "staff", "desk", "talk to")):
        suggested_actions.append({"id": "talk_to_manager", "label": "Talk to Hotel Manager"})

    return {
        "skipped": False,
        "ai_generated": not is_fallback,
        "fallback": is_fallback,
        "model": model_used,
        "suggested_actions": suggested_actions[:3],
        "message": _serialize_message(saved),
    }


@router.get("/hotel/{restroom_id}/threads")
def list_hotel_chat_threads(restroom_id: str, limit: int = Query(default=20, ge=1, le=50)):
    """Return isolated booking chat threads strictly belonging to a single hotel restroom."""
    rid = restroom_id.strip()
    if not ObjectId.is_valid(rid):
        raise HTTPException(status_code=400, detail="Invalid restroom_id format.")

    token_docs = list(
        tokens_collection.find({"restroom_id": rid})
        .sort("created_at", -1)
        .limit(limit)
    )

    threads = []
    for t in token_docs:
        tid = str(t["_id"])
        msgs = list(
            chats_collection.find({"token_id": tid, "restroom_id": rid})
            .sort("created_at", 1)
            .limit(40)
        )
        serialized_msgs = [_serialize_message(m) for m in msgs]
        last_msg = serialized_msgs[-1] if serialized_msgs else None
        needs_human_reply = bool(
            last_msg and last_msg["sender_role"] in ("user", "ai_assistant")
        )
        threads.append(
            {
                "token_id": tid,
                "token_code": t.get("token_code"),
                "token_status": t.get("status", "PENDING"),
                "user_name": t.get("user_name", "Guest"),
                "message_count": len(serialized_msgs),
                "needs_human_reply": needs_human_reply,
                "last_message": last_msg,
                "messages": serialized_msgs,
            }
        )

    return {"restroom_id": rid, "threads": threads}
