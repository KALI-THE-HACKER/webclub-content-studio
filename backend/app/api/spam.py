from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator

from app.data.webclub_events import SIG_BY_ID, WEBCLUB_SIGS
from app.services.spam_service import (
    generate_poster_prompt,
    generate_whatsapp_spam_stream,
)

router = APIRouter(prefix="/api/spam", tags=["WhatsApp Spam"])


class SpamRequest(BaseModel):
    sig: str = Field(min_length=2, max_length=50)
    event_name: str = Field(min_length=2, max_length=200, alias="eventName")
    event_description: str = Field(default="", max_length=1000, alias="eventDescription")
    date: str = Field(min_length=2, max_length=100)
    location: str = Field(min_length=2, max_length=250)
    event_type: str = Field(default="offline", alias="eventType")
    prompt: str = Field(default="", max_length=1000)
    previous_spam: str = Field(default="", max_length=5000, alias="previousSpam")

    model_config = {"populate_by_name": True}

    @field_validator("sig")
    @classmethod
    def validate_sig(cls, v: str) -> str:
        sig_id = v.strip().lower()
        if sig_id not in SIG_BY_ID:
            valid = ", ".join(SIG_BY_ID.keys())
            raise ValueError(f"Unknown SIG '{v}'. Must be one of: {valid}.")
        return sig_id

    @field_validator("event_type")
    @classmethod
    def validate_event_type(cls, v: str) -> str:
        v_lower = v.strip().lower()
        if v_lower not in ["offline", "online"]:
            raise ValueError("eventType must be 'offline' or 'online'.")
        return v_lower

    @field_validator("event_name", "date", "location")
    @classmethod
    def validate_non_empty(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 2:
            raise ValueError("Field must contain at least 2 non-space characters.")
        return cleaned


@router.get("/events")
def get_webclub_events(sig: Optional[str] = Query(default=None)):
    """Return all WebClub NITK SIGs and their events, optionally filtered by SIG id."""
    if sig is not None:
        sig_id = sig.strip().lower()
        if sig_id not in SIG_BY_ID:
            raise HTTPException(
                status_code=404,
                detail=f"SIG '{sig}' not found.",
            )
        return {"sigs": [SIG_BY_ID[sig_id]]}

    return {"sigs": WEBCLUB_SIGS}


@router.post("/generate-stream")
async def generate_spam_stream_endpoint(request: SpamRequest):
    """Stream a WhatsApp promotional message for a WebClub NITK event."""
    sig_info = SIG_BY_ID[request.sig]

    # Use catalog description as fallback if the frontend did not supply one
    event_description = request.event_description.strip()
    if not event_description:
        for ev in sig_info["events"]:
            if ev["name"].lower() == request.event_name.lower():
                event_description = ev["description"]
                break

    try:
        stream = generate_whatsapp_spam_stream(
            sig_name=sig_info["name"],
            sig_context=sig_info["tagline"],
            event_name=request.event_name,
            event_description=event_description,
            date=request.date,
            location=request.location,
            event_type=request.event_type,
            custom_prompt=request.prompt,
            previous_spam=request.previous_spam,
        )
        return StreamingResponse(stream, media_type="text/plain; charset=utf-8")
    except RuntimeError as error:
        raise HTTPException(status_code=500, detail=str(error))


@router.post("/generate-poster-prompt")
async def generate_poster_prompt_endpoint(request: SpamRequest):
    """Generate a Canva AI / ChatGPT poster maker prompt for a WebClub NITK event."""
    sig_info = SIG_BY_ID[request.sig]

    event_description = request.event_description.strip()
    if not event_description:
        for ev in sig_info["events"]:
            if ev["name"].lower() == request.event_name.lower():
                event_description = ev["description"]
                break

    try:
        poster_prompt = await generate_poster_prompt(
            sig_name=sig_info["name"],
            sig_tagline=sig_info["tagline"],
            visual_theme=sig_info["visualTheme"],
            event_name=request.event_name,
            event_description=event_description,
            date=request.date,
            location=request.location,
            event_type=request.event_type,
            custom_prompt=request.prompt,
        )
        return {"posterPrompt": poster_prompt}
    except RuntimeError as error:
        if "GEMINI_API_KEY" in str(error):
            raise HTTPException(status_code=500, detail=str(error))
        raise HTTPException(
            status_code=502,
            detail=f"Failed to generate poster prompt: {error}",
        )
    except Exception as error:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to generate poster prompt: {error}",
        )
