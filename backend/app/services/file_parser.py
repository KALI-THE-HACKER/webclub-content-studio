import io
from pathlib import Path

from docx import Document
from pypdf import PdfReader

SUPPORTED_EXTENSIONS = {".txt", ".md", ".pdf", ".docx"}
MAX_FILE_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_EXTRACTED_CHARS = 80_000


class FileExtractionError(ValueError):
    """Raised when an uploaded file is unsupported, invalid, or unreadable."""


def _decode_plain_text(data: bytes) -> str:
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return data.decode("latin-1", errors="replace")


def _extract_pdf_text(data: bytes) -> str:
    try:
        reader = PdfReader(io.BytesIO(data))
        pages = [(page.extract_text() or "").strip() for page in reader.pages]
        return "\n\n".join(text for text in pages if text)
    except Exception as exc:
        raise FileExtractionError(f"Could not read PDF file: {exc}") from exc


def _extract_docx_text(data: bytes) -> str:
    try:
        doc = Document(io.BytesIO(data))
        parts = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
        for table in doc.tables:
            for row in table.rows:
                cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
                if cells:
                    parts.append(" | ".join(cells))
        return "\n\n".join(parts)
    except Exception as exc:
        raise FileExtractionError(f"Could not read DOCX file: {exc}") from exc


def extract_text_from_upload(filename: str, data: bytes) -> tuple[str, int, bool]:
    """Extract plain text from .txt, .md, .pdf, or .docx bytes.

    Returns (text, word_count, was_truncated).
    """
    ext = Path(filename or "").suffix.lower()
    if ext not in SUPPORTED_EXTENSIONS:
        allowed = ", ".join(sorted(SUPPORTED_EXTENSIONS))
        raise FileExtractionError(
            f"Unsupported file type '{ext or 'unknown'}'. Allowed: {allowed}."
        )

    if not data:
        raise FileExtractionError("Uploaded file is empty.")

    if len(data) > MAX_FILE_BYTES:
        raise FileExtractionError("File exceeds the 10 MB size limit.")

    if ext in {".txt", ".md"}:
        raw_text = _decode_plain_text(data)
    elif ext == ".pdf":
        raw_text = _extract_pdf_text(data)
    else:
        raw_text = _extract_docx_text(data)

    cleaned = raw_text.strip()
    if not cleaned:
        raise FileExtractionError("No readable text found in the uploaded file.")

    truncated = False
    if len(cleaned) > MAX_EXTRACTED_CHARS:
        cleaned = cleaned[:MAX_EXTRACTED_CHARS].rstrip()
        truncated = True

    word_count = len(cleaned.split())
    return cleaned, word_count, truncated
