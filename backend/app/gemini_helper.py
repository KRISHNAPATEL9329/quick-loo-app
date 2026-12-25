import logging
import os
from pathlib import Path
import time
from dotenv import load_dotenv
from google import genai
from google.genai import types

BASE_DIR = Path(__file__).resolve().parent.parent
ENV_PATH = BASE_DIR / ".env"
load_dotenv(dotenv_path=ENV_PATH, override=True)

DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"
PREFERRED_FALLBACKS = (
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash",
    "gemini-2.0-flash",
    "gemini-2.0-flash-lite",
    "gemini-1.5-flash",
    "gemini-1.5-pro",
)

logger = logging.getLogger("quickloo.gemini")

_cached_model: str | None = None
_checked_startup: bool = False
_rate_buckets: dict[str, list[float]] = {}

COMPLAINT_KEYWORDS = (
    "ganda",
    "dirty",
    "paani nahi",
    "no water",
    "lock",
    "toot",
    "sikayat",
    "shikayat",
    "complaint",
    "refund",
    "smell",
    "badbu",
    "soap",
    "tissue",
    "broken",
    "overcharg",
)


def check_rate_limit(key: str, max_requests: int = 15, window_seconds: int = 60) -> bool:
    """Return True if allowed, False if rate-limited."""
    now = time.time()
    bucket = [t for t in _rate_buckets.get(key, []) if now - t < window_seconds]
    if len(bucket) >= max_requests:
        _rate_buckets[key] = bucket
        return False
    bucket.append(now)
    _rate_buckets[key] = bucket
    return True


def has_complaint_intent(text: str) -> bool:
    lower = (text or "").lower()
    return any(k in lower for k in COMPLAINT_KEYWORDS)


def get_gemini_api_key() -> str:
    load_dotenv(dotenv_path=ENV_PATH, override=False)
    return os.getenv("GEMINI_API_KEY", "").strip()


def _normalize_model_name(name: str) -> str:
    return (name or "").strip().removeprefix("models/")


def resolve_gemini_model(
    api_key: str | None = None,
    force_refresh: bool = False,
    exclude_models: set[str] | None = None,
) -> str:
    """Resolve and cache a valid Gemini text model using client.models.list() once."""
    global _cached_model, _checked_startup

    excluded = {_normalize_model_name(m) for m in (exclude_models or set())}
    configured = _normalize_model_name(os.getenv("GEMINI_MODEL", DEFAULT_GEMINI_MODEL)) or DEFAULT_GEMINI_MODEL
    if _cached_model and not force_refresh and _cached_model not in excluded:
        return _cached_model

    key = (api_key or get_gemini_api_key()).strip()
    if not key:
        return configured

    try:
        client = genai.Client(api_key=key)
        available: list[str] = []
        for m in client.models.list():
            m_name = _normalize_model_name(getattr(m, "name", "") or "")
            methods = getattr(m, "supported_actions", None) or getattr(m, "supported_generation_methods", None) or []
            if m_name and m_name not in excluded and (not methods or "generateContent" in methods):
                available.append(m_name)

        if configured in available:
            _cached_model = configured
        else:
            fallback = next((cand for cand in PREFERRED_FALLBACKS if cand in available), None)
            if not fallback:
                fallback = next((m for m in available if "gemini" in m and "embedding" not in m), None)
            _cached_model = fallback or configured
            if not _checked_startup or force_refresh:
                logger.warning(
                    "Model '%s' unavailable; falling back to '%s'.",
                    configured,
                    _cached_model,
                )

        if not _checked_startup:
            logger.info("Quick-Loo Gemini model resolved: %s (available count=%d)", _cached_model, len(available))
            _checked_startup = True
    except Exception as exc:
        if not _checked_startup:
            logger.warning("Could not list Gemini models on startup (%s); using '%s'.", exc, configured)
            _checked_startup = True
        _cached_model = configured

    return _cached_model


def generate_gemini_reply(
    *,
    api_key: str,
    system_instruction: str,
    contents: list[types.Content],
    temperature: float = 0.2,
    max_output_tokens: int = 240,
) -> tuple[str, str]:
    """Call Gemini via google-genai SDK with automatic 404 model fallback. Returns (reply_text, model_used)."""
    model_name = resolve_gemini_model(api_key)
    client = genai.Client(api_key=api_key)
    config = types.GenerateContentConfig(
        system_instruction=system_instruction,
        temperature=temperature,
        max_output_tokens=max_output_tokens,
    )

    try:
        response = client.models.generate_content(
            model=model_name,
            contents=contents,
            config=config,
        )
    except Exception as exc:
        err_str = str(exc)
        status_code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
        logger.error("Gemini API error (status=%s, model=%s): %s", status_code, model_name, err_str)

        if status_code == 404 or "404" in err_str or "NOT_FOUND" in err_str.upper():
            fallback_model = resolve_gemini_model(
                api_key, force_refresh=True, exclude_models={model_name}
            )
            if fallback_model != model_name:
                model_name = fallback_model
                response = client.models.generate_content(
                    model=model_name,
                    contents=contents,
                    config=config,
                )
            else:
                raise
        else:
            raise

    reply_text = (getattr(response, "text", None) or "").strip()
    return reply_text, model_name
