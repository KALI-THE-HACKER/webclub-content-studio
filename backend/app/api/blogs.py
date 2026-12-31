import httpx
from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator

from app.services.blog_service import generate_blog_stream
from app.services.file_parser import FileExtractionError, extract_text_from_upload
from app.services.image_service import generate_image

# Initialize the router with a shared URL prefix (/api/blogs) and Swagger UI tag
router = APIRouter(prefix="/api/blogs", tags=["Blogs"])


# Define Pydantic schema with custom validators to handle casing variations smoothly
class BlogRequest(BaseModel):
    topic: str = Field(min_length=3, max_length=200)
    tone: str = "professional"
    length: str = "medium"
    language: str = "English"
    image_count: int = Field(default=3, ge=0, le=8, alias="imageCount")
    hero_image: bool = Field(default=False, alias="heroImage")
    style: str = "Minimal line art"
    overview: str = Field(default="", max_length=50_000)
    source_text: str = Field(default="", max_length=80_000, alias="sourceText")
    source_filename: str = Field(default="", max_length=255, alias="sourceFilename")

    model_config = {"populate_by_name": True}

    @field_validator("tone")
    @classmethod
    def validate_tone(cls, v: str) -> str:
        # Convert frontend input to lowercase and validate against allowed options
        v_lower = v.lower()
        if v_lower not in ["professional", "casual", "educational"]:
            return "professional"
        return v_lower

    @field_validator("length")
    @classmethod
    def validate_length(cls, v: str) -> str:
        # Convert frontend input to lowercase and validate against allowed options
        v_lower = v.lower()
        if v_lower not in ["short", "medium", "long"]:
            return "medium"
        return v_lower


class ImageRequest(BaseModel):
    topic: str = Field(min_length=3, max_length=200)
    image_count: int = Field(default=3, ge=0, le=8, alias="imageCount")
    hero_image: bool = Field(default=False, alias="heroImage")
    style: str = "Minimal line art"

    model_config = {"populate_by_name": True}


@router.post("/extract-text")
async def extract_text_endpoint(file: UploadFile = File(...)):
    """Extract plain text from an optional .txt, .md, .pdf, or .docx upload."""
    filename = file.filename or ""
    data = await file.read()

    try:
        text, word_count, truncated = extract_text_from_upload(filename, data)
    except FileExtractionError as error:
        raise HTTPException(status_code=422, detail=str(error))

    return {
        "filename": filename,
        "text": text,
        "wordCount": word_count,
        "truncated": truncated,
    }


@router.post("/generate-stream")
async def generate_blog_stream_endpoint(request: BlogRequest):
    """Stream a generated blog article using title plus optional overview/document text."""
    topic = request.topic.strip()
    if len(topic) < 3:
        raise HTTPException(
            status_code=422,
            detail="Topic must contain at least 3 non-space characters.",
        )

    try:
        stream = generate_blog_stream(
            topic=topic,
            tone=request.tone,
            length=request.length,
            language=request.language,
            image_count=request.image_count,
            hero_image=request.hero_image,
            style=request.style,
            overview=request.overview,
            source_text=request.source_text,
            source_filename=request.source_filename,
        )
        return StreamingResponse(stream, media_type="text/plain; charset=utf-8")
    except RuntimeError as error:
        raise HTTPException(status_code=500, detail=str(error))


@router.post("/generate-images")
async def generate_images_endpoint(request: ImageRequest):
    topic = request.topic.strip()

    if len(topic) < 3:
        raise HTTPException(
            status_code=422,
            detail="Topic must contain at least 3 non-space characters.",
        )

    total_images = request.image_count + (1 if request.hero_image else 0)

    images = []

    try:
        for _ in range(total_images):
            image_url = await generate_image(topic=topic, style=request.style)

            images.append(image_url)

        return {"images": images}

    except httpx.HTTPStatusError:
        raise HTTPException(status_code=502, detail="Image generation service returned an error.")

    except httpx.RequestError:
        raise HTTPException(
            status_code=502, detail="Unable to communicate with image generation service."
        )

    except (KeyError, ValueError):
        raise HTTPException(
            status_code=502, detail="Invalid response received from image generation service."
        )
