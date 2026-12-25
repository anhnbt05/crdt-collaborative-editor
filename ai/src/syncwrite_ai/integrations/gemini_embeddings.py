"""Bounded Gemini embedding calls from the existing AI service deployment."""

import asyncio
import math

from google import genai
from google.genai import types

from ..core.config import Settings
from ..core.embeddings import EmbeddingRequest
from ..core.errors import ServiceError


class GeminiEmbeddings:
    def __init__(self, settings: Settings):
        self.client = genai.Client(
            api_key=settings.gemini_api_key.get_secret_value(),
            http_options=types.HttpOptions(
                timeout=7000, retry_options=types.HttpRetryOptions(attempts=1)
            ),
        )
        self.slots = asyncio.Semaphore(2)

    async def embed(self, request: EmbeddingRequest) -> list[float]:
        if self.slots.locked():
            raise ServiceError("embedding_busy", 429, retry_after=1)
        async with self.slots:
            try:
                async with asyncio.timeout(7):
                    response = await self.client.aio.models.embed_content(
                        model=request.model,
                        contents=request.text,
                        config=types.EmbedContentConfig(
                            task_type="RETRIEVAL_QUERY"
                            if request.task == "query"
                            else "RETRIEVAL_DOCUMENT",
                            output_dimensionality=768,
                            title=request.title if request.task == "document" else None,
                        ),
                    )
                values = response.embeddings[0].values
                if not values or len(values) != 768 or not all(math.isfinite(x) for x in values):
                    raise ValueError()
                return values
            except Exception as error:
                raise ServiceError("embedding_unavailable", 502) from error

    async def close(self):
        await self.client.aio.aclose()
