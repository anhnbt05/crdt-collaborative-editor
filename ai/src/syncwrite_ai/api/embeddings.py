"""Service-authenticated embedding endpoint; no document or account operations."""

from secrets import compare_digest

from fastapi import APIRouter

from ..core.embeddings import EmbeddingRequest
from ..core.errors import ServiceError
from .dependencies import BearerCredential, Runtime

router = APIRouter()


@router.post("/v1/internal/embeddings")
async def embed(request: EmbeddingRequest, services: Runtime, credential: BearerCredential):
    expected = services.settings.search_embedding_service_token.get_secret_value()
    if not expected or services.embeddings is None:
        raise ServiceError("embedding_service_unavailable", 503)
    if (
        not credential
        or len(credential.credentials) > 256
        or not compare_digest(credential.credentials.encode(), expected.encode())
    ):
        raise ServiceError("authentication_required", 401)
    if request.model != services.settings.search_embedding_model:
        raise ServiceError("invalid_embedding_model", 400)
    return {"embedding": {"values": await services.embeddings.embed(request)}}
