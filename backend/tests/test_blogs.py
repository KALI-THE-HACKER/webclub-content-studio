import io
from types import SimpleNamespace
from unittest.mock import patch

from docx import Document
from fastapi.testclient import TestClient

from app.main import app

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
    def __init__(self, chunks: list[str]):
        self.chunks = chunks
        self.last_prompt = ""

    async def generate_content_stream(self, model: str, contents: str):
        self.last_prompt = contents
        return _FakeAsyncStream(self.chunks)


class _FakeGenAIClient:
    def __init__(self, models: _FakeModels):
        self.aio = self
        self.models = models

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False


def test_extract_text_from_txt_and_md():
    for filename, content in [
        ("notes.txt", "These are my unstructured blog notes."),
        ("outline.md", "# Heading\n\n- Point one\n- Point two"),
    ]:
        res = client.post(
            "/api/blogs/extract-text",
            files={"file": (filename, content.encode("utf-8"), "text/plain")},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["filename"] == filename
        assert body["wordCount"] > 0
        assert body["truncated"] is False
        assert content.split()[0] in body["text"]


def test_extract_text_from_docx():
    doc = Document()
    doc.add_paragraph("First paragraph from Word document.")
    doc.add_paragraph("Second key takeaway for the blog post.")
    buf = io.BytesIO()
    doc.save(buf)

    res = client.post(
        "/api/blogs/extract-text",
        files={
            "file": (
                "draft.docx",
                buf.getvalue(),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["filename"] == "draft.docx"
    assert "First paragraph from Word document." in body["text"]
    assert "Second key takeaway" in body["text"]


def test_extract_text_from_pdf():
    # Minimal valid single-page PDF with embedded text "Hello PDF Blog"
    minimal_pdf = (
        b"%PDF-1.4\n"
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n"
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n"
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] "
        b"/Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n"
        b"4 0 obj << /Length 49 >> stream\n"
        b"BT /F1 18 Tf 20 80 Td (Hello PDF Blog) Tj ET\n"
        b"endstream endobj\n"
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n"
        b"xref\n0 6\n"
        b"0000000000 65535 f \n"
        b"0000000009 00000 n \n"
        b"0000000058 00000 n \n"
        b"0000000115 00000 n \n"
        b"0000000241 00000 n \n"
        b"0000000340 00000 n \n"
        b"trailer << /Size 6 /Root 1 0 R >>\nstartxref\n410\n%%EOF\n"
    )
    res = client.post(
        "/api/blogs/extract-text",
        files={"file": ("notes.pdf", minimal_pdf, "application/pdf")},
    )
    assert res.status_code == 200
    assert "Hello PDF Blog" in res.json()["text"]


def test_extract_text_rejects_unsupported_and_empty_files():
    bad_ext = client.post(
        "/api/blogs/extract-text",
        files={"file": ("script.exe", b"nope", "application/octet-stream")},
    )
    assert bad_ext.status_code == 422

    empty = client.post(
        "/api/blogs/extract-text",
        files={"file": ("empty.txt", b"   ", "text/plain")},
    )
    assert empty.status_code == 422


def test_generate_blog_stream_includes_optional_overview_and_source_text():
    fake_models = _FakeModels(chunks=["# Great Title\n\n", "Article content."])
    with (
        patch("app.services.blog_service.API_KEY", "test-key"),
        patch("app.services.blog_service.genai.Client", return_value=_FakeGenAIClient(fake_models)),
    ):
        res = client.post(
            "/api/blogs/generate-stream",
            json={
                "topic": "Designing resilient systems",
                "overview": "Unstructured notes about retries, timeouts, and observability.",
                "sourceText": "Uploaded reference details about circuit breakers.",
                "sourceFilename": "notes.md",
                "tone": "educational",
                "length": "medium",
                "language": "English",
                "imageCount": 0,
                "heroImage": False,
            },
        )

    assert res.status_code == 200
    assert "# Great Title" in res.text
    assert "retries, timeouts, and observability" in fake_models.last_prompt
    assert "circuit breakers" in fake_models.last_prompt
    assert "notes.md" in fake_models.last_prompt


def test_generate_blog_stream_works_without_optional_fields():
    fake_models = _FakeModels(chunks=["# Title Only\n\nGenerated cleanly."])
    with (
        patch("app.services.blog_service.API_KEY", "test-key"),
        patch("app.services.blog_service.genai.Client", return_value=_FakeGenAIClient(fake_models)),
    ):
        res = client.post(
            "/api/blogs/generate-stream",
            json={
                "topic": "Minimalist software design",
                "tone": "professional",
                "length": "short",
                "language": "English",
            },
        )

    assert res.status_code == 200
    assert "Title Only" in res.text
    assert "Additional Source Material" not in fake_models.last_prompt
