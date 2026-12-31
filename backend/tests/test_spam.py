from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.data.webclub_events import SIG_BY_ID, WEBCLUB_SIGS
from app.main import app
from app.services.spam_service import GREETING_LINE, _strip_leading_greeting

client = TestClient(app)


class _FakeAsyncStream:
    def __init__(self, chunks: list[str]):
        self._chunks = chunks

    def __aiter__(self):
        async def _gen():
            for text in self._chunks:
                yield SimpleNamespace(text=text)

        return _gen()


class _FakeModels:
    def __init__(
        self, chunks: list[str] | None = None, text: str = "", exc: Exception | None = None
    ):
        self.chunks = chunks or []
        self.text = text
        self.exc = exc
        self.last_prompt = ""

    async def generate_content_stream(self, model: str, contents: str):
        self.last_prompt = contents
        if self.exc:
            raise self.exc
        return _FakeAsyncStream(self.chunks)

    async def generate_content(self, model: str, contents: str):
        self.last_prompt = contents
        if self.exc:
            raise self.exc
        return SimpleNamespace(text=self.text)


class _FakeGenAIClient:
    def __init__(self, models: _FakeModels):
        self.aio = self
        self.models = models

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False


def test_home_and_about_routes():
    assert client.get("/").status_code == 200
    about = client.get("/about")
    assert about.status_code == 200
    assert "project" in about.json()


def test_get_all_webclub_events_schema():
    res = client.get("/api/spam/events")
    assert res.status_code == 200
    sigs = res.json()["sigs"]
    assert len(sigs) == 5
    assert {s["id"] for s in sigs} == {"algorithms", "intelligence", "dev", "systems", "club"}

    for sig in sigs:
        assert sig["name"]
        assert sig["shortName"]
        assert sig["tagline"]
        assert sig["visualTheme"]
        assert len(sig["events"]) > 0
        seen_ids: set[str] = set()
        for event in sig["events"]:
            assert event["id"] not in seen_ids
            seen_ids.add(event["id"])
            assert event["name"]
            assert event["description"]
            assert event["defaultType"] in {"offline", "online"}


def test_get_events_filtered_by_sig():
    res = client.get("/api/spam/events", params={"sig": "algorithms"})
    assert res.status_code == 200
    sigs = res.json()["sigs"]
    assert len(sigs) == 1
    assert sigs[0]["id"] == "algorithms"
    assert len(sigs[0]["events"]) == len(SIG_BY_ID["algorithms"]["events"])


def test_get_events_unknown_sig_returns_404():
    res = client.get("/api/spam/events", params={"sig": "nonexistent"})
    assert res.status_code == 404


def test_strip_leading_greeting_variants():
    assert _strip_leading_greeting("Greetings from Web Enthusiasts’ Club ✨\n\n*Hi!*") == "*Hi!*"
    assert _strip_leading_greeting("*Greetings from Web Enthusiasts' Club*\n\nHello!") == "Hello!"
    assert _strip_leading_greeting("No greeting here\nBody") == "No greeting here\nBody"


def test_generate_stream_validation_errors():
    base = {
        "sig": "algorithms",
        "eventName": "TUX Coder",
        "date": "Jan 15, 2027",
        "location": "LHC-C",
        "eventType": "offline",
    }

    assert client.post("/api/spam/generate-stream", json={**base, "sig": "bad"}).status_code == 422
    assert (
        client.post("/api/spam/generate-stream", json={**base, "eventType": "hybrid"}).status_code
        == 422
    )
    assert client.post("/api/spam/generate-stream", json={**base, "date": " "}).status_code == 422
    assert (
        client.post("/api/spam/generate-stream", json={**base, "location": "x"}).status_code == 422
    )


def test_generate_stream_prepends_greeting_and_deduplicates():
    fake_models = _FakeModels(
        chunks=[
            "Greetings from Web Enthusiasts’ Club ✨\n\n",
            "*TUX Coder is back!*\n📅 Jan 15, 2027",
        ]
    )
    with (
        patch("app.services.spam_service.API_KEY", "test-key"),
        patch("app.services.spam_service.genai.Client", return_value=_FakeGenAIClient(fake_models)),
    ):
        res = client.post(
            "/api/spam/generate-stream",
            json={
                "sig": "algorithms",
                "eventName": "TUX Coder",
                "date": "Jan 15, 2027",
                "location": "WebClub Office",
                "eventType": "offline",
            },
        )

    assert res.status_code == 200
    body = res.text
    assert body.startswith(f"{GREETING_LINE}\n\n")
    assert body.count(GREETING_LINE) == 1
    assert "*TUX Coder is back!*" in body
    # Falls back to catalog description when eventDescription is omitted
    assert "flagship competitive programming team event" in fake_models.last_prompt


def test_generate_stream_regeneration_includes_previous_draft_and_prompt():
    fake_models = _FakeModels(chunks=["*Shorter hype draft!*"])
    with (
        patch("app.services.spam_service.API_KEY", "test-key"),
        patch("app.services.spam_service.genai.Client", return_value=_FakeGenAIClient(fake_models)),
    ):
        res = client.post(
            "/api/spam/generate-stream",
            json={
                "sig": "club",
                "eventName": "Silicon Maze",
                "date": "Sep 30, 2027",
                "location": "Main Building",
                "eventType": "offline",
                "prompt": "Make it shorter and punchier",
                "previousSpam": "Long old message here",
            },
        )

    assert res.status_code == 200
    assert res.text.startswith(f"{GREETING_LINE}\n\n")
    assert "Long old message here" in fake_models.last_prompt
    assert "Make it shorter and punchier" in fake_models.last_prompt


def test_generate_poster_prompt_success():
    fake_models = _FakeModels(
        text="Create a 4:5 (1080x1350) poster for Web Enthusiasts' Club NITK — WEC-CTF."
    )
    with (
        patch("app.services.spam_service.API_KEY", "test-key"),
        patch("app.services.spam_service.genai.Client", return_value=_FakeGenAIClient(fake_models)),
    ):
        res = client.post(
            "/api/spam/generate-poster-prompt",
            json={
                "sig": "systems",
                "eventName": "WEC-CTF",
                "date": "Feb 12, 2027 · 8:00 PM",
                "location": "Online CTF Platform",
                "eventType": "online",
                "prompt": "Cyberpunk terminal aesthetic",
            },
        )

    assert res.status_code == 200
    assert "posterPrompt" in res.json()
    assert "WEC-CTF" in res.json()["posterPrompt"]
    assert "Cyberpunk terminal aesthetic" in fake_models.last_prompt


def test_generate_poster_prompt_error_handling():
    payload = {
        "sig": "dev",
        "eventName": "Let's Get Rusty",
        "date": "Mar 5, 2027",
        "location": "LHC-C",
        "eventType": "offline",
    }

    with patch("app.services.spam_service.API_KEY", None):
        res = client.post("/api/spam/generate-poster-prompt", json=payload)
    assert res.status_code == 500

    fake_models = _FakeModels(exc=RuntimeError("Upstream quota error"))
    with (
        patch("app.services.spam_service.API_KEY", "test-key"),
        patch("app.services.spam_service.genai.Client", return_value=_FakeGenAIClient(fake_models)),
    ):
        res = client.post("/api/spam/generate-poster-prompt", json=payload)
    assert res.status_code == 502


def test_catalog_count_sanity():
    total = sum(len(sig["events"]) for sig in WEBCLUB_SIGS)
    assert total >= 50
