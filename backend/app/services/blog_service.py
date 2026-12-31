import os
from pathlib import Path

from dotenv import load_dotenv
from google import genai

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"
load_dotenv(ENV_FILE)

API_KEY = os.getenv("GEMINI_API_KEY")
MODEL_NAME = "gemini-3.5-flash-lite"


async def generate_blog_stream(
    topic: str,
    tone: str,
    length: str,
    language: str,
    image_count: int,
    hero_image: bool,
    style: str,
    overview: str = "",
    source_text: str = "",
    source_filename: str = "",
):
    if not API_KEY:
        raise RuntimeError("GEMINI_API_KEY is not configured.")

    context_sections: list[str] = []
    if overview.strip():
        context_sections.append(
            f'User\'s Overview / Unstructured Notes:\n"""\n{overview.strip()}\n"""'
        )
    if source_text.strip():
        label = source_filename.strip() or "uploaded document"
        context_sections.append(f'Reference Document ({label}):\n"""\n{source_text.strip()}\n"""')

    context_block = ""
    if context_sections:
        joined = "\n\n".join(context_sections)
        context_block = f"""
    Additional Source Material (use this to shape the article, preserving key points, facts, and ideas while turning unstructured notes into polished, cohesive prose):
    {joined}
"""

    prompt = f"""
    You are a professional blog writer.

    Write a blog about: {topic}

    Tone: {tone}
    Length: {length}

    Length guidelines:
    - Short: approximately 300-500 words.
    - Medium: approximately 600-900 words.
    - Long: approximately 1000-1500 words.
    Language: {language}
{context_block}
    Requirements:
    1. Give the blog a clear, engaging title.
    2. Write an introduction.
    3. Include 3 to 5 sections with meaningful headings.
    4. Finish with a conclusion.
    5. Return only the blog content, without discussing these instructions.
    """

    async with genai.Client(api_key=API_KEY).aio as client:
        response_stream = await client.models.generate_content_stream(
            model=MODEL_NAME,
            contents=prompt,
        )

        async for chunk in response_stream:
            if chunk.text:
                yield chunk.text
