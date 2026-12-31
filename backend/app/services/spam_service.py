import os
import re
from pathlib import Path

from dotenv import load_dotenv
from google import genai

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"
load_dotenv(ENV_FILE)

API_KEY = os.getenv("GEMINI_API_KEY")
MODEL_NAME = "gemini-3.5-flash-lite"

GREETING_LINE = "Greetings from Web Enthusiasts\u2019 Club \u2728"

# Matches common variations of the greeting (straight/curly apostrophe, optional emoji)
_LEADING_GREETING_PATTERN = re.compile(
    r"^\s*\*?\s*Greetings\s+from\s+Web\s+Enthusiasts['\u2019]\s*Club\s*(?:✨|\u2728)?\s*\*?\s*\n+",
    re.IGNORECASE,
)


def _strip_leading_greeting(text: str) -> str:
    """Remove a duplicate greeting line if the model outputs one anyway."""
    return _LEADING_GREETING_PATTERN.sub("", text, count=1).lstrip("\n")


async def generate_whatsapp_spam_stream(
    sig_name: str,
    sig_context: str,
    event_name: str,
    event_description: str,
    date: str,
    location: str,
    event_type: str,
    custom_prompt: str = "",
    previous_spam: str = "",
):
    if not API_KEY:
        raise RuntimeError("GEMINI_API_KEY is not configured.")

    mode_label = "Offline (In-Person)" if event_type == "offline" else "Online"
    location_label = "Venue" if event_type == "offline" else "Platform / Link"

    is_regeneration = bool(previous_spam.strip() and custom_prompt.strip())

    regeneration_block = ""
    if is_regeneration:
        regeneration_block = f"""
Previous draft to revise:
\"\"\"
{previous_spam.strip()}
\"\"\"

Revision instructions from the user (follow these carefully):
{custom_prompt.strip()}
"""
    elif custom_prompt.strip():
        regeneration_block = f"""
Additional instructions from the user:
{custom_prompt.strip()}
"""

    prompt = f"""
You are the publicity lead for Web Enthusiasts' Club (WebClub), NITK Surathkal.
Write a crisp, engaging, ready-to-forward WhatsApp announcement ("spam" message) for the following event.

Club & Event Details:
- Organized by: {sig_name} ({sig_context})
- Event Name: {event_name}
- Description: {event_description or "Technical session/event hosted by WebClub NITK."}
- Date: {date}
- Mode: {mode_label}
- {location_label}: {location}
{regeneration_block}

Formatting & Content Rules:
1. Do NOT write the greeting line yourself — it will be prepended automatically. Start directly with the hook/headline line.
2. Use native WhatsApp formatting cleanly: `*bold*` for emphasis (NOT markdown `**bold**`), `_italic_` sparingly, and clear line breaks so it reads great on a phone screen.
3. Include a clean details block with emojis for Date, Mode, and {location_label}.
4. Keep the tone energetic, student-friendly, and authentic to a college tech club (not corporate fluff).
5. End with a clear call to action (e.g., show up / register / bring your laptops if relevant) and sign off briefly as *{sig_name}* / *WebClub NITK*.
6. Return ONLY the WhatsApp message body with no commentary, no code fences, and no meta-notes.
"""

    # Always guarantee the exact required opening greeting
    yield f"{GREETING_LINE}\n\n"

    buffer = ""
    header_checked = False

    async with genai.Client(api_key=API_KEY).aio as client:
        response_stream = await client.models.generate_content_stream(
            model=MODEL_NAME,
            contents=prompt,
        )

        async for chunk in response_stream:
            if not chunk.text:
                continue

            if not header_checked:
                buffer += chunk.text
                # Wait until we have a newline or enough characters to safely check for duplicate greeting
                if "\n" in buffer or len(buffer) >= 80:
                    cleaned = _strip_leading_greeting(buffer)
                    header_checked = True
                    buffer = ""
                    if cleaned:
                        yield cleaned
            else:
                yield chunk.text

    # Flush any remaining buffered text (very short responses)
    if not header_checked and buffer:
        cleaned = _strip_leading_greeting(buffer)
        if cleaned:
            yield cleaned


async def generate_poster_prompt(
    sig_name: str,
    sig_tagline: str,
    visual_theme: str,
    event_name: str,
    event_description: str,
    date: str,
    location: str,
    event_type: str,
    custom_prompt: str = "",
) -> str:
    if not API_KEY:
        raise RuntimeError("GEMINI_API_KEY is not configured.")

    mode_label = "Offline (In-Person)" if event_type == "offline" else "Online"
    location_label = "Venue" if event_type == "offline" else "Platform"

    extra_block = ""
    if custom_prompt.strip():
        extra_block = f"\nUser Style / Content Preferences:\n{custom_prompt.strip()}\n"

    prompt = f"""
You are a creative director helping a college tech club publicity team write an effective image/poster generation prompt for **Canva AI or ChatGPT (GPT Image / DALL-E)**.

Event Details:
- Club: Web Enthusiasts' Club (WebClub), NITK Surathkal
- SIG: {sig_name} — {sig_tagline}
- Recommended Visual Direction: {visual_theme}
- Event Name: {event_name}
- About the Event: {event_description or "Technical event hosted by WebClub NITK."}
- Date: {date}
- Mode: {mode_label}
- {location_label}: {location}
{extra_block}

Write ONE polished, ready-to-paste poster prompt that a student can drop directly into Canva AI or ChatGPT to generate a high-impact event poster.

Requirements for the prompt you write:
1. Specify the aspect ratio (4:5 vertical, 1080x1350px, ideal for WhatsApp & Instagram).
2. Clearly specify the exact text to appear on the poster:
   - Top header: "Web Enthusiasts' Club NITK" and a small badge for "{sig_name}"
   - Main title: "{event_name}"
   - Footer info block: "{date}" | "{mode_label}" | "{location}"
3. Describe the visual style, background imagery/illustration relevant to the event topic, color palette (with cohesive hex or descriptive colors), typography pairing, lighting, and balanced spacing/hierarchy.
4. Instruct the generator to keep text crisp, legible, and free of typos or cluttered extra text.
5. Output ONLY the copy-pasteable poster prompt itself, without introductory chatter or markdown headings.
"""

    async with genai.Client(api_key=API_KEY).aio as client:
        response = await client.models.generate_content(
            model=MODEL_NAME,
            contents=prompt,
        )

    return (response.text or "").strip()
