import os
from pathlib import Path
from typing import Any, Literal, Optional
from bson import ObjectId
from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException
from google.genai import types
from pydantic import BaseModel, Field
from app.database import db
from app.gemini_helper import (
    check_rate_limit,
    generate_gemini_reply,
    get_gemini_api_key,
    has_complaint_intent,
    resolve_gemini_model,
)

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(dotenv_path=BASE_DIR / ".env", override=True)

router = APIRouter(prefix="/help", tags=["Help Center"])

DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"

restrooms_collection = db["restrooms"]
tokens_collection = db["tokens"]

SYSTEM_INSTRUCTION = (
    "You are the Official Quick-Loo Help Assistant.\n"
    "ALLOWED TOPICS ONLY: Quick-Loo app usage, washroom discovery/GPS radius, timings, pricing, facilities, "
    "token booking/expiry/+5 min grace extension, offline pass, Login/OTP/CAPTCHA issues, cleanliness reporting, "
    "feedback & hotel coupon offers, and hotel-specific directions/details from the provided context.\n"
    "OUT-OF-TOPIC RULE: If the user asks anything unrelated (coding, homework, movies, jokes, general knowledge, etc.), "
    "politely refuse in one line in the user's language (Hindi/Hinglish/English): "
    "\"Main sirf Quick-Loo app, washroom booking aur safety se jude sawaalon mein madad kar sakta hoon.\"\n"
    "GROUNDING RULE: Never invent prices, timings, addresses, or coupon codes. Answer ONLY from the injected "
    "hotel/booking context; if the requested detail is missing, advise tapping \"Talk to Hotel Manager\".\n"
    "SAFETY RULE: For urgent medical, crime, or personal safety emergencies, immediately advise calling 112 "
    "(Emergency) or 181 (Women Helpline) and using the SOS live location share button.\n"
    "STYLE: Keep replies concise (2-3 short lines max)."
)


class HelpChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(..., min_length=1, max_length=1500)


class HelpChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=300)
    restroom_id: Optional[str] = Field(default=None, max_length=64)
    booking_id: Optional[str] = Field(default=None, max_length=64)
    history: list[HelpChatTurn] = Field(default_factory=list, max_length=12)
    context: Optional[dict[str, Any]] = Field(default=None)


def _fetch_grounded_hotel_context(
    restroom_id: str | None,
    booking_id: str | None,
    client_context: dict[str, Any] | None,
) -> tuple[str, bool]:
    """Fetch ONLY the specific hotel's live data from MongoDB. Returns (context_text, has_hotel)."""
    lines: list[str] = []
    resolved_rid = (restroom_id or "").strip()

    booking_doc = None
    if booking_id and ObjectId.is_valid(booking_id.strip()):
        booking_doc = tokens_collection.find_one({"_id": ObjectId(booking_id.strip())})
        if booking_doc:
            if not resolved_rid:
                resolved_rid = str(booking_doc.get("restroom_id") or "").strip()
            lines.append(
                f"- Active Booking: Token {booking_doc.get('token_code', 'N/A')} | "
                f"Status: {booking_doc.get('status', 'PENDING')} | "
                f"Category: {booking_doc.get('category', 'N/A')}"
            )

    if not resolved_rid and client_context:
        resolved_rid = str(client_context.get("restroom_id") or client_context.get("active_restroom_id") or "").strip()

    hotel_doc = None
    if resolved_rid and ObjectId.is_valid(resolved_rid):
        hotel_doc = restrooms_collection.find_one({"_id": ObjectId(resolved_rid)})

    if hotel_doc:
        rid_str = str(hotel_doc["_id"])
        fee = hotel_doc.get("base_fee", 10)
        pricing = "Free" if float(fee or 0) == 0 else f"₹{fee}"
        amenities = ", ".join(hotel_doc.get("facilities") or hotel_doc.get("amenities") or []) or "Not listed"
        gate_landmark = (hotel_doc.get("gate_landmark") or hotel_doc.get("landmark") or "").strip()
        if not gate_landmark and hotel_doc.get("gate_image"):
            gate_landmark = "Gate landmark photo available in app"

        queue_count = tokens_collection.count_documents(
            {"restroom_id": rid_str, "status": {"$in": ["PENDING", "APPROVED", "CHECKED_IN"]}}
        )

        offer = hotel_doc.get("feedback_offer") or {}
        offer_text = (
            f"{offer.get('title')} ({offer.get('terms') or 'Valid at counter'})"
            if offer.get("enabled") and offer.get("title")
            else "No active feedback offer"
        )

        lines.extend([
            f"- Hotel Name: {hotel_doc.get('name', 'Partner Hotel')}",
            f"- Status: {hotel_doc.get('status', 'Open')}",
            f"- Timings: {hotel_doc.get('timings', 'Not listed')}",
            f"- Pricing: {pricing}",
            f"- Amenities: {amenities}",
            f"- Gate Landmark: {gate_landmark or 'Not specified'}",
            f"- Current Queue Count: {queue_count}",
            f"- Active Feedback Offer: {offer_text}",
        ])

    if client_context:
        if client_context.get("radius_km") is not None:
            lines.append(f"- Search Radius: {client_context.get('radius_km')} km")
        if client_context.get("nearby_count") is not None:
            lines.append(f"- Nearby Matching Washrooms: {client_context.get('nearby_count')}")
        if client_context.get("preferred_language"):
            lines.append(f"- Preferred Language: {client_context.get('preferred_language')}")

    if not lines:
        return "", False

    return "\nInjected Live Context:\n" + "\n".join(lines), bool(hotel_doc)


def _derive_suggested_actions(
    user_msg: str,
    reply_text: str,
    context: dict[str, Any] | None,
    has_hotel_context: bool,
) -> list[dict[str, str]]:
    combined = f"{user_msg} {reply_text}".lower()
    actions: list[dict[str, str]] = []

    if has_complaint_intent(combined):
        actions.append({"id": "report_issue", "label": "Report Issue"})

    if any(k in combined for k in ("sos", "emergency", "112", "181", "unsafe", "help me", "police", "ambulance")):
        actions.append({"id": "open_sos", "label": "SOS / Call 112"})

    if "talk to hotel manager" in combined or "hotel manager" in combined or (
        has_hotel_context and any(k in combined for k in ("landmark", "gate", "manager", "staff", "counter", "coupon"))
    ):
        actions.append({"id": "talk_to_manager", "label": "Talk to Hotel Manager"})

    if any(k in combined for k in ("nearest", "route", "direction", "map", "walk", "distance", "kahan", "paas")):
        actions.append({"id": "open_route", "label": "Open Route"})

    if context and context.get("active_token_code") and any(
        k in combined for k in ("token", "queue", "wait", "booking", "status", "pass")
    ):
        actions.append({"id": "view_token", "label": "View Token"})

    return actions[:3]


@router.get("/config")
def get_help_config():
    api_key = get_gemini_api_key()
    model_name = resolve_gemini_model(api_key) if api_key else DEFAULT_GEMINI_MODEL
    return {
        "gemini_configured": bool(api_key),
        "model": model_name,
    }


@router.post("/chat")
def help_chat(payload: HelpChatRequest):
    api_key = get_gemini_api_key()
    if not api_key:
        raise HTTPException(
            status_code=503,
            detail="Gemini AI assistant is not configured. Set GEMINI_API_KEY in backend/.env.",
        )

    user_message = payload.message.strip()
    if not user_message:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    rate_key = f"help:{payload.booking_id or payload.restroom_id or 'guest'}"
    if not check_rate_limit(rate_key):
        raise HTTPException(status_code=429, detail="Too many AI requests. Please wait a moment.")

    context_text, has_hotel = _fetch_grounded_hotel_context(
        payload.restroom_id, payload.booking_id, payload.context
    )
    full_system_instruction = SYSTEM_INSTRUCTION + context_text

    contents: list[types.Content] = []
    for turn in payload.history[-8:]:
        clean_text = turn.text.strip()
        if not clean_text:
            continue
        contents.append(
            types.Content(
                role="model" if turn.role == "assistant" else "user",
                parts=[types.Part.from_text(text=clean_text)],
            )
        )
    contents.append(
        types.Content(
            role="user",
            parts=[types.Part.from_text(text=user_message)],
        )
    )

    is_fallback = False
    try:
        reply_text, model_name = generate_gemini_reply(
            api_key=api_key,
            system_instruction=full_system_instruction,
            contents=contents,
            temperature=0.2,
            max_output_tokens=220,
        )
        if not reply_text:
            raise ValueError("Empty response from Gemini.")
    except Exception:
        is_fallback = True
        model_name = "fallback"
        reply_text = (
            "Abhi AI assistant temporarily unavailable hai. "
            "Kripya 'Talk to Hotel Manager' par tap karein ya emergency ke liye 112/181 call karein."
        )

    actions = _derive_suggested_actions(user_message, reply_text, payload.context, has_hotel)
    if is_fallback and not any(a["id"] == "talk_to_manager" for a in actions):
        actions.insert(0, {"id": "talk_to_manager", "label": "Talk to Hotel Manager"})

    return {
        "reply": reply_text,
        "ai_generated": not is_fallback,
        "model": model_name,
        "suggested_actions": actions[:3],
    }
