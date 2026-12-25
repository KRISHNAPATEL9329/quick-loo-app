import base64
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
import hashlib
import hmac
import os
import re
import secrets
import smtplib
import anyio
from bson import ObjectId
from fastapi import APIRouter, HTTPException
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from pydantic import BaseModel, Field
from app.database import db
from app.restroom_routes import ensure_seed_restrooms

router = APIRouter(prefix="/auth", tags=["Auth"])

users_collection = db["users"]
tokens_collection = db["tokens"]
restrooms_collection = db["restrooms"]
otp_collection = db["otp_codes"]
captcha_collection = db["captchas"]

OTP_EXPIRY_MINUTES = 5
OTP_MAX_ATTEMPTS = 5
CAPTCHA_EXPIRY_MINUTES = 5

EMAIL_REGEX = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")
TEN_DIGIT_PHONE_REGEX = re.compile(r"^\d{10}$")
OTP_CODE_REGEX = re.compile(r"^\d{6}$")
CAPTCHA_CODE_REGEX = re.compile(r"^\d{4,6}$")

SEEDED_PARTNER_MANAGERS = [
    {
        "name": "MP Nagar Hotel Partner",
        "email": "manager1@quickloo.local",
        "phone": "9000000001",
        "password": "manager123",
        "restroom_name": "MP Nagar Public Loo",
    },
    {
        "name": "Ashoka Garden Hotel Partner",
        "email": "manager2@quickloo.local",
        "phone": "9000000002",
        "password": "manager123",
        "restroom_name": "Ashoka Garden Family Loo",
    },
    {
        "name": "Rani Kamlapati Hotel Partner",
        "email": "manager3@quickloo.local",
        "phone": "9000000003",
        "password": "manager123",
        "restroom_name": "Rani Kamlapati Link Restroom",
    },
    {
        "name": "New Market Hotel Partner",
        "email": "manager4@quickloo.local",
        "phone": "9000000004",
        "password": "manager123",
        "restroom_name": "New Market Smart Washroom",
    },
]


class UserRegister(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    email: str | None = Field(default=None, max_length=120)
    phone: str | None = Field(default=None, max_length=20)
    password: str = Field(..., min_length=4, max_length=128)
    role: str = Field(default="user")  # "user" | "manager"
    terms_accepted: bool = Field(default=True)
    dob: str | None = Field(default=None, max_length=20)
    age: int | None = Field(default=None, ge=10, le=120)
    gender: str | None = Field(default=None, max_length=30)
    preferred_language: str = Field(default="English", max_length=30)
    # User-only optional accessibility preference (editable later in profile)
    disability_needs: str | None = Field(default=None, max_length=160)
    notification_permission: str | None = Field(default="default", max_length=30)
    # Manager-only hotel onboarding fields
    managed_restroom_id: str | None = Field(default=None)
    restroom_name: str | None = Field(default=None, max_length=120)
    restroom_address: str | None = Field(default=None, max_length=240)
    city: str | None = Field(default=None, max_length=80)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    proof_photo_url: str | None = Field(default=None, max_length=500)
    id_document_url: str | None = Field(default=None, max_length=500)
    # Optional CAPTCHA (verified if provided)
    captcha_id: str | None = Field(default=None, max_length=64)
    captcha_answer: str | None = Field(default=None, max_length=6)


class UserLogin(BaseModel):
    identifier: str | None = Field(default=None, min_length=3, max_length=120)
    email: str | None = Field(default=None, min_length=3, max_length=120)
    password: str
    role: str = Field(default="user")  # "user" | "manager"


class ForgotPasswordRequest(BaseModel):
    email: str
    role: str = Field(default="user")
    new_password: str = Field(..., min_length=4, max_length=128)


class SendOtpRequest(BaseModel):
    email: str = Field(..., min_length=4, max_length=120)
    role: str = Field(default="user")


class VerifyOtpRequest(BaseModel):
    email: str = Field(..., min_length=4, max_length=120)
    otp: str = Field(..., min_length=6, max_length=6)
    role: str = Field(default="user")
    name: str | None = Field(default=None, max_length=80)
    managed_restroom_id: str | None = Field(default=None)
    restroom_name: str | None = Field(default=None, max_length=120)
    restroom_address: str | None = Field(default=None, max_length=240)


class GoogleSsoRequest(BaseModel):
    id_token: str = Field(..., min_length=10)
    role: str = Field(default="user")
    managed_restroom_id: str | None = Field(default=None)
    restroom_name: str | None = Field(default=None, max_length=120)
    restroom_address: str | None = Field(default=None, max_length=240)


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _validate_email(raw_email: str) -> str:
    cleaned = (raw_email or "").strip().lower()
    if not EMAIL_REGEX.match(cleaned):
        raise HTTPException(status_code=400, detail="Invalid email format.")
    return cleaned


def _validate_phone(raw_phone: str | None) -> str:
    digits = re.sub(r"[\s\-()]", "", (raw_phone or "").strip())
    if digits.startswith("+91") and len(digits) == 13:
        digits = digits[3:]
    elif digits.startswith("91") and len(digits) == 12:
        digits = digits[2:]
    if not TEN_DIGIT_PHONE_REGEX.match(digits):
        raise HTTPException(status_code=400, detail="Mobile number must be 10 digits.")
    return digits


def _compute_age_from_dob(dob_str: str | None, fallback_age: int | None) -> int | None:
    if dob_str and dob_str.strip():
        try:
            born = datetime.strptime(dob_str.strip(), "%Y-%m-%d").date()
            today = _utc_now().date()
            years = today.year - born.year - ((today.month, today.day) < (born.month, born.day))
            if years < 10 or years > 120:
                raise HTTPException(status_code=400, detail="Age must be between 10 and 120 years.")
            return years
        except HTTPException:
            raise
        except ValueError:
            pass
    return fallback_age


def _build_captcha_svg_data_uri(code: str) -> str:
    """Render an inline SVG numeric CAPTCHA challenge without exposing plain HTML text."""
    chars = []
    x_start = 24
    for idx, ch in enumerate(code):
        y = 36 + (idx % 2) * 5 - 2
        rot = (-8, 6, -5, 8, -4)[idx % 5]
        x = x_start + idx * 28
        chars.append(
            f'<text x="{x}" y="{y}" transform="rotate({rot} {x} {y})" '
            f'font-family="monospace" font-size="26" font-weight="800" fill="#0f172a">{ch}</text>'
        )
    line1_y = 18 + secrets.randbelow(16)
    line2_y = 26 + secrets.randbelow(16)
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="52" viewBox="0 0 180 52">'
        '<rect width="180" height="52" rx="10" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.5"/>'
        f'<path d="M8 {line1_y} Q 90 {line2_y} 172 {line1_y}" stroke="#0f766e" stroke-width="1.4" fill="none" opacity="0.45"/>'
        f'<path d="M12 {line2_y + 8} Q 95 {line1_y - 4} 168 {line2_y}" stroke="#94a3b8" stroke-width="1.2" fill="none" opacity="0.55"/>'
        + "".join(chars)
        + "</svg>"
    )
    encoded = base64.b64encode(svg.encode("utf-8")).decode("ascii")
    return f"data:image/svg+xml;base64,{encoded}"


def _verify_and_consume_captcha(captcha_id: str, captcha_answer: str) -> None:
    cid = (captcha_id or "").strip()
    ans = (captcha_answer or "").strip()
    if not cid or not CAPTCHA_CODE_REGEX.match(ans):
        raise HTTPException(status_code=400, detail="Enter the 5-digit numeric CAPTCHA shown on screen.")

    record = captcha_collection.find_one({"captcha_id": cid})
    if not record or record.get("used"):
        raise HTTPException(status_code=400, detail="CAPTCHA expired or already used. Refresh CAPTCHA and retry.")

    now = _utc_now()
    expires_at = _ensure_utc(record.get("expires_at"))
    if expires_at and now > expires_at:
        captcha_collection.update_one({"_id": record["_id"]}, {"$set": {"used": True}})
        raise HTTPException(status_code=400, detail="CAPTCHA expired. Please refresh and try again.")

    if not verify_password(ans, record.get("answer_hash", "")):
        raise HTTPException(status_code=400, detail="Incorrect numeric CAPTCHA. Please check and retry.")

    captcha_collection.update_one(
        {"_id": record["_id"]},
        {"$set": {"used": True, "verified_at": now}},
    )


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 30_000)
    return f"{salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt, expected_hex = stored_hash.split("$", 1)
    except ValueError:
        return False
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 30_000)
    return hmac.compare_digest(dk.hex(), expected_hex)


def serialize_user(doc: dict) -> dict:
    role = doc.get("role", "user")
    payload = {
        "user_id": str(doc["_id"]),
        "name": doc.get("name"),
        "email": doc.get("email"),
        "phone": doc.get("phone"),
        "role": role,
        "dob": doc.get("dob"),
        "age": doc.get("age"),
        "gender": doc.get("gender"),
        "preferred_language": doc.get("preferred_language", "English"),
        "notification_permission": doc.get("notification_permission", "default"),
        "managed_restroom_id": doc.get("managed_restroom_id"),
        "verification_status": doc.get("verification_status", "VERIFIED"),
        "auth_provider": doc.get("auth_provider", "password"),
    }
    if role == "user":
        payload["disability_needs"] = doc.get("disability_needs")
    return payload


def _assign_or_create_restroom_for_manager(
    manager_name: str,
    requested_restroom_id: str | None = None,
    restroom_name: str | None = None,
    restroom_address: str | None = None,
    city: str | None = None,
    lat: float | None = None,
    lng: float | None = None,
) -> str:
    if requested_restroom_id and requested_restroom_id.strip():
        rid = requested_restroom_id.strip()
        if not ObjectId.is_valid(rid):
            raise HTTPException(status_code=400, detail="Invalid managed_restroom_id format.")
        restroom = restrooms_collection.find_one({"_id": ObjectId(rid)})
        if not restroom:
            raise HTTPException(status_code=404, detail="Selected restroom does not exist.")
        owner = users_collection.find_one({"role": "manager", "managed_restroom_id": rid})
        if owner:
            raise HTTPException(
                status_code=409,
                detail="This restroom is already managed by another hotel partner account.",
            )
        return rid

    listing_name = (restroom_name or "").strip() or f"{manager_name} Hotel Washroom"
    listing_address = (restroom_address or "").strip() or "Partner Hotel Location, Bhopal"
    listing_city = (city or "").strip() or ("Indore" if "indore" in listing_address.lower() else "Bhopal")
    target_lat = float(lat) if lat is not None else 23.2332
    target_lng = float(lng) if lng is not None else 77.4343

    new_restroom = {
        "name": listing_name,
        "address": listing_address,
        "city": listing_city,
        "location": {"type": "Point", "coordinates": [target_lng, target_lat]},
        "lat": target_lat,
        "lng": target_lng,
        "walk_mins": 2,
        "base_fee": 10,
        "hygiene": "Sanitized & Clean",
        "hygiene_rating": 4.8,
        "is_accessible": True,
        "timings": "Open 24 Hours",
        "facilities": ["Sanitizer", "Clean Water", "Tissue", "Verified Partner"],
        "status": "Open",
        "image": "",
        "images": [],
        "slots": {"men": 2, "ladies": 2, "child": 1},
        "created_at": _utc_now(),
    }
    res = restrooms_collection.insert_one(new_restroom)
    return str(res.inserted_id)


def _ensure_manager_restroom(user_doc: dict) -> dict:
    """Guarantee an authenticated manager always has an isolated managed_restroom_id."""
    if user_doc.get("role") != "manager" or user_doc.get("managed_restroom_id"):
        return user_doc

    assigned_id = _assign_or_create_restroom_for_manager(
        manager_name=user_doc.get("name") or "Hotel Manager"
    )
    users_collection.update_one(
        {"_id": user_doc["_id"]},
        {
            "$set": {
                "managed_restroom_id": assigned_id,
                "updated_at": _utc_now(),
            }
        },
    )
    return users_collection.find_one({"_id": user_doc["_id"]}) or user_doc


def _is_smtp_configured() -> bool:
    return bool(
        os.getenv("SMTP_HOST", "").strip()
        and os.getenv("SMTP_USER", "").strip()
        and os.getenv("SMTP_PASS", "").strip()
    )


def _send_email_otp_sync(recipient_email: str, otp_code: str, role_clean: str) -> None:
    smtp_host = os.getenv("SMTP_HOST", "").strip()
    smtp_user = os.getenv("SMTP_USER", "").strip()
    smtp_pass = os.getenv("SMTP_PASS", "").strip()
    smtp_from = os.getenv("SMTP_FROM", "").strip() or smtp_user
    try:
        smtp_port = int(os.getenv("SMTP_PORT", "587").strip() or "587")
    except ValueError:
        smtp_port = 587

    if not smtp_host or not smtp_user or not smtp_pass:
        raise HTTPException(
            status_code=503,
            detail="Email OTP is not configured. Set SMTP_HOST, SMTP_USER, and SMTP_PASS in backend/.env.",
        )

    msg = EmailMessage()
    msg["Subject"] = f"Quick-Loo {role_clean.capitalize()} Verification Code: {otp_code}"
    msg["From"] = smtp_from
    msg["To"] = recipient_email
    msg.set_content(
        f"Your Quick-Loo 6-digit login code is: {otp_code}\n\n"
        f"This code is valid for {OTP_EXPIRY_MINUTES} minutes. "
        "If you did not request this code, you can safely ignore this email."
    )

    try:
        if smtp_port == 465:
            with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=10) as server:
                server.login(smtp_user, smtp_pass)
                server.send_message(msg)
        else:
            with smtplib.SMTP(smtp_host, smtp_port, timeout=10) as server:
                server.ehlo()
                server.starttls()
                server.ehlo()
                server.login(smtp_user, smtp_pass)
                server.send_message(msg)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to send OTP email via SMTP: {exc}",
        )


def ensure_seed_hotel_managers() -> list[dict]:
    """Ensure 4 distinct restrooms and 4 isolated hotel manager accounts exist."""
    id_by_name = ensure_seed_restrooms()
    seeded_accounts = []

    for mgr in SEEDED_PARTNER_MANAGERS:
        target_restroom_id = id_by_name.get(mgr["restroom_name"])
        if not target_restroom_id:
            continue

        existing = users_collection.find_one({"email": mgr["email"], "role": "manager"})
        if existing:
            if existing.get("managed_restroom_id") != target_restroom_id:
                users_collection.update_one(
                    {"_id": existing["_id"]},
                    {
                        "$set": {
                            "managed_restroom_id": target_restroom_id,
                            "updated_at": _utc_now(),
                        }
                    },
                )
                existing = users_collection.find_one({"_id": existing["_id"]})
            user_summary = serialize_user(existing)
        else:
            doc = {
                "name": mgr["name"],
                "email": mgr["email"],
                "phone": mgr["phone"],
                "password_hash": hash_password(mgr["password"]),
                "role": "manager",
                "managed_restroom_id": target_restroom_id,
                "preferred_language": "English",
                "created_at": _utc_now(),
            }
            res = users_collection.insert_one(doc)
            created = users_collection.find_one({"_id": res.inserted_id})
            user_summary = serialize_user(created)

        seeded_accounts.append(
            {
                **user_summary,
                "restroom_name": mgr["restroom_name"],
            }
        )

    return seeded_accounts


@router.get("/captcha")
def create_captcha():
    """Generate a fresh 5-digit numeric CAPTCHA challenge stored server-side."""
    code = f"{secrets.randbelow(90000) + 10000}"
    captcha_id = secrets.token_hex(16)
    now = _utc_now()
    captcha_collection.insert_one(
        {
            "captcha_id": captcha_id,
            "answer_hash": hash_password(code),
            "used": False,
            "created_at": now,
            "expires_at": now + timedelta(minutes=CAPTCHA_EXPIRY_MINUTES),
        }
    )
    return {
        "captcha_id": captcha_id,
        "image_data_uri": _build_captcha_svg_data_uri(code),
        "expires_in_seconds": CAPTCHA_EXPIRY_MINUTES * 60,
    }


@router.get("/config")
def get_auth_config():
    google_client_id = os.getenv("GOOGLE_CLIENT_ID", "").strip() or None
    return {
        "google_client_id": google_client_id,
        "google_configured": bool(google_client_id),
        "smtp_configured": _is_smtp_configured(),
        "otp_expiry_seconds": OTP_EXPIRY_MINUTES * 60,
        "otp_max_attempts": OTP_MAX_ATTEMPTS,
    }


@router.post("/seed-managers")
def seed_managers():
    accounts = ensure_seed_hotel_managers()
    return {
        "message": "4 isolated hotel manager accounts ready in DB",
        "managers": accounts,
    }


@router.post("/register", status_code=201)
def register_user(payload: UserRegister):
    if not payload.terms_accepted:
        raise HTTPException(status_code=400, detail="Please agree to the Terms & Conditions.")

    if payload.captcha_id and payload.captcha_answer:
        _verify_and_consume_captcha(payload.captcha_id, payload.captcha_answer)

    role_clean = "manager" if str(payload.role).lower() == "manager" else "user"

    email_clean = _validate_email(payload.email) if (payload.email and payload.email.strip()) else None
    phone_clean = _validate_phone(payload.phone) if (payload.phone and payload.phone.strip()) else None

    if role_clean == "user" and not email_clean and not phone_clean:
        raise HTTPException(status_code=400, detail="Please provide a 10-digit Mobile Number or Email.")
    if role_clean == "manager" and (not email_clean or not phone_clean):
        raise HTTPException(status_code=400, detail="Both 10-digit Mobile Number and Email are required for Hotel Partner signup.")

    if email_clean and users_collection.find_one({"email": email_clean, "role": role_clean}):
        raise HTTPException(
            status_code=400,
            detail=f"This email is already registered as {role_clean}.",
        )
    if phone_clean and users_collection.find_one({"phone": phone_clean, "role": role_clean}):
        raise HTTPException(
            status_code=400,
            detail=f"This mobile number is already registered as {role_clean}.",
        )

    computed_age = _compute_age_from_dob(payload.dob, payload.age) if (payload.dob or payload.age) else None

    lang_clean = (payload.preferred_language or "English").strip()
    if lang_clean not in {"Hindi", "English", "Hinglish"}:
        lang_clean = "English"

    managed_restroom_id = None
    verification_status = "VERIFIED"
    if role_clean == "manager":
        if not (payload.restroom_name and payload.restroom_name.strip()):
            raise HTTPException(status_code=400, detail="Hotel / Venue Name is required for Hotel Partner signup.")
        if not (payload.restroom_address and payload.restroom_address.strip()):
            raise HTTPException(status_code=400, detail="Hotel Address is required for Hotel Partner signup.")
        verification_status = "PENDING_VERIFICATION"
        managed_restroom_id = _assign_or_create_restroom_for_manager(
            manager_name=payload.name.strip(),
            requested_restroom_id=payload.managed_restroom_id,
            restroom_name=payload.restroom_name,
            restroom_address=payload.restroom_address,
            city=payload.city,
            lat=payload.lat,
            lng=payload.lng,
        )
        if managed_restroom_id and ObjectId.is_valid(managed_restroom_id):
            restrooms_collection.update_one(
                {"_id": ObjectId(managed_restroom_id)},
                {"$set": {"verification_status": "PENDING_VERIFICATION"}},
            )

    doc = {
        "name": payload.name.strip(),
        "email": email_clean,
        "phone": phone_clean,
        "password_hash": hash_password(payload.password),
        "role": role_clean,
        "verification_status": verification_status,
        "dob": payload.dob.strip() if payload.dob else None,
        "age": computed_age,
        "gender": (payload.gender or "Prefer not to say").strip() if payload.gender else None,
        "preferred_language": lang_clean,
        "disability_needs": (payload.disability_needs or "").strip() if role_clean == "user" and payload.disability_needs else None,
        "notification_permission": (payload.notification_permission or "default").strip(),
        "managed_restroom_id": managed_restroom_id,
        "proof_photo_url": payload.proof_photo_url.strip() if payload.proof_photo_url else None,
        "id_document_url": payload.id_document_url.strip() if payload.id_document_url else None,
        "auth_provider": "password",
        "created_at": _utc_now(),
    }
    res = users_collection.insert_one(doc)
    created = users_collection.find_one({"_id": res.inserted_id})
    return {"message": "Registration successful", "user": serialize_user(created)}


@router.post("/login")
def login_user(payload: UserLogin):
    raw_identifier = (payload.identifier or payload.email or "").strip()
    if not raw_identifier:
        raise HTTPException(status_code=400, detail="Enter Email or 10-digit Mobile number.")

    role_clean = "manager" if payload.role == "manager" else "user"
    digits = re.sub(r"[\s\-()]", "", raw_identifier)
    if digits.startswith("+91") and len(digits) == 13:
        digits = digits[3:]
    elif digits.startswith("91") and len(digits) == 12:
        digits = digits[2:]

    if TEN_DIGIT_PHONE_REGEX.match(digits):
        user = users_collection.find_one(
            {
                "role": role_clean,
                "$or": [{"phone": digits}, {"email": f"{digits}@quickloo.local"}],
            }
        )
    else:
        email_clean = _validate_email(raw_identifier)
        user = users_collection.find_one({"email": email_clean, "role": role_clean})

    if not user or not verify_password(payload.password, user.get("password_hash", "")):
        raise HTTPException(
            status_code=401,
            detail=f"Invalid {role_clean} credentials or wrong role selected.",
        )

    user = _ensure_manager_restroom(user)
    return {"message": "Login successful", "user": serialize_user(user)}


@router.post("/send-otp")
async def send_otp(payload: SendOtpRequest):
    role_clean = "manager" if payload.role == "manager" else "user"
    email_clean = _validate_email(payload.email)

    otp_code = f"{secrets.randbelow(900000) + 100000}"
    await anyio.to_thread.run_sync(_send_email_otp_sync, email_clean, otp_code, role_clean)

    now = _utc_now()
    expires_at = now + timedelta(minutes=OTP_EXPIRY_MINUTES)
    otp_doc = {
        "email": email_clean,
        "role": role_clean,
        "otp_hash": hash_password(otp_code),
        "attempts": 0,
        "max_attempts": OTP_MAX_ATTEMPTS,
        "verified": False,
        "created_at": now,
        "expires_at": expires_at,
    }

    existing = otp_collection.find_one({"email": email_clean, "role": role_clean})
    if existing:
        otp_collection.update_one({"_id": existing["_id"]}, {"$set": otp_doc})
    else:
        otp_collection.insert_one(otp_doc)

    return {
        "message": f"6-digit OTP sent to {email_clean}. Valid for {OTP_EXPIRY_MINUTES} minutes.",
        "email": email_clean,
        "role": role_clean,
        "expires_in_seconds": OTP_EXPIRY_MINUTES * 60,
        "max_attempts": OTP_MAX_ATTEMPTS,
    }


@router.post("/verify-otp")
def verify_otp(payload: VerifyOtpRequest):
    role_clean = "manager" if payload.role == "manager" else "user"
    email_clean = _validate_email(payload.email)

    otp_clean = payload.otp.strip()
    if not OTP_CODE_REGEX.match(otp_clean):
        raise HTTPException(status_code=400, detail="OTP must be a 6-digit numeric code.")

    record = otp_collection.find_one({"email": email_clean, "role": role_clean})
    if not record or record.get("verified"):
        raise HTTPException(
            status_code=400,
            detail="No active OTP found for this email. Please request a new OTP.",
        )

    now = _utc_now()
    expires_at = _ensure_utc(record.get("expires_at"))
    if expires_at and now > expires_at:
        raise HTTPException(
            status_code=400,
            detail="OTP expired after 5 minutes. Please request a new OTP.",
        )

    attempts = int(record.get("attempts", 0))
    max_attempts = int(record.get("max_attempts", OTP_MAX_ATTEMPTS))
    if attempts >= max_attempts:
        raise HTTPException(
            status_code=429,
            detail="Maximum OTP attempts exceeded. Please request a new OTP.",
        )

    if not verify_password(otp_clean, record.get("otp_hash", "")):
        next_attempts = attempts + 1
        otp_collection.update_one(
            {"_id": record["_id"]},
            {"$set": {"attempts": next_attempts, "updated_at": now}},
        )
        remaining = max(0, max_attempts - next_attempts)
        if remaining == 0:
            raise HTTPException(
                status_code=429,
                detail="Maximum OTP attempts exceeded. Please request a new OTP.",
            )
        raise HTTPException(
            status_code=401,
            detail=f"Invalid OTP. {remaining} attempt(s) remaining.",
        )

    otp_collection.update_one(
        {"_id": record["_id"]},
        {"$set": {"verified": True, "verified_at": now}},
    )

    user = users_collection.find_one({"email": email_clean, "role": role_clean})
    if user:
        user = _ensure_manager_restroom(user)
        return {
            "message": "Email OTP verified. Login successful.",
            "user": serialize_user(user),
        }

    derived_name = email_clean.split("@")[0] or "QuickLoo User"
    display_name = (payload.name or "").strip() or (
        f"{derived_name} Partner" if role_clean == "manager" else derived_name
    )
    managed_restroom_id = None
    if role_clean == "manager":
        managed_restroom_id = _assign_or_create_restroom_for_manager(
            manager_name=display_name,
            requested_restroom_id=payload.managed_restroom_id,
            restroom_name=payload.restroom_name,
            restroom_address=payload.restroom_address,
        )

    new_user = {
        "name": display_name,
        "email": email_clean,
        "phone": None,
        "password_hash": hash_password(secrets.token_hex(16)),
        "role": role_clean,
        "managed_restroom_id": managed_restroom_id,
        "auth_provider": "email_otp",
        "otp_verified": True,
        "created_at": now,
    }
    res = users_collection.insert_one(new_user)
    created = users_collection.find_one({"_id": res.inserted_id})
    return {
        "message": "Email OTP verified. Account ready.",
        "user": serialize_user(created),
    }


@router.post("/google")
async def google_sso(payload: GoogleSsoRequest):
    role_clean = "manager" if payload.role == "manager" else "user"
    google_client_id = os.getenv("GOOGLE_CLIENT_ID", "").strip()
    if not google_client_id:
        raise HTTPException(
            status_code=503,
            detail="Google SSO is not configured. Set GOOGLE_CLIENT_ID in backend/.env.",
        )

    token_val = payload.id_token.strip()
    try:
        idinfo = await anyio.to_thread.run_sync(
            lambda: google_id_token.verify_oauth2_token(
                token_val,
                google_requests.Request(),
                google_client_id,
            )
        )
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=f"Invalid Google ID token: {exc}")
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Google token verification failed: {exc}")

    email_verified = idinfo.get("email_verified") in (True, "true", "True")
    if not email_verified or not idinfo.get("email"):
        raise HTTPException(status_code=401, detail="Google account email is not verified.")

    verified_email = _validate_email(idinfo["email"])
    verified_name = (idinfo.get("name") or verified_email.split("@")[0]).strip()
    verified_sub = idinfo.get("sub")

    now = _utc_now()
    user = users_collection.find_one({"email": verified_email, "role": role_clean})
    if user:
        updates = {"updated_at": now}
        if verified_sub and not user.get("google_sub"):
            updates["google_sub"] = verified_sub
        if user.get("auth_provider") is None:
            updates["auth_provider"] = "google"
        users_collection.update_one({"_id": user["_id"]}, {"$set": updates})
        user = users_collection.find_one({"_id": user["_id"]})
        user = _ensure_manager_restroom(user)
        return {
            "message": "Google Sign-In successful",
            "user": serialize_user(user),
        }

    managed_restroom_id = None
    if role_clean == "manager":
        managed_restroom_id = _assign_or_create_restroom_for_manager(
            manager_name=verified_name,
            requested_restroom_id=payload.managed_restroom_id,
            restroom_name=payload.restroom_name,
            restroom_address=payload.restroom_address,
        )

    doc = {
        "name": verified_name,
        "email": verified_email,
        "phone": None,
        "password_hash": hash_password(secrets.token_hex(16)),
        "role": role_clean,
        "managed_restroom_id": managed_restroom_id,
        "auth_provider": "google",
        "google_sub": verified_sub,
        "created_at": now,
    }
    res = users_collection.insert_one(doc)
    created = users_collection.find_one({"_id": res.inserted_id})
    return {
        "message": "Google account connected & signed in",
        "user": serialize_user(created),
    }


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest):
    email_clean = _validate_email(payload.email)
    role_clean = "manager" if payload.role == "manager" else "user"

    user = users_collection.find_one({"email": email_clean, "role": role_clean})
    if not user:
        raise HTTPException(
            status_code=404,
            detail=f"No {role_clean} account found with this email.",
        )

    users_collection.update_one(
        {"_id": user["_id"]},
        {
            "$set": {
                "password_hash": hash_password(payload.new_password),
                "updated_at": _utc_now(),
            }
        },
    )
    return {"message": f"{role_clean.capitalize()} password updated successfully."}


@router.get("/history/{user_name}")
def get_user_tokens(user_name: str):
    from app.token_routes import serialize_token

    cursor = tokens_collection.find({"user_name": user_name}).sort("created_at", -1).limit(20)
    items = [serialize_token(doc) for doc in cursor]
    return {"tokens": items}
