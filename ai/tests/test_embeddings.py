from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from conftest import FakeModel

from syncwrite_ai.bootstrap import create_app
from syncwrite_ai.core.config import Settings
from syncwrite_ai.core.embeddings import EmbeddingRequest
from syncwrite_ai.core.errors import ServiceError
from syncwrite_ai.integrations.gemini_embeddings import GeminiEmbeddings

TOKEN = "synthetic-service-token-for-tests-only"
PAYLOAD = {"model": "gemini-embedding-001", "text": "Synthetic passage", "task": "document"}


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "authorization,status", [(None, 401), ("Bearer alice", 401), ("Bearer " + TOKEN, 200)]
)
async def test_internal_endpoint_requires_dedicated_service_credential(authorization, status):
    provider = SimpleNamespace(embed=AsyncMock(return_value=[1.0] * 768), close=AsyncMock())
    model = FakeModel()
    app = create_app(
        Settings(_env_file=None, search_embedding_service_token=TOKEN),
        model=model,
        embeddings=provider,
    )
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            base_url="http://ai.test", transport=httpx.ASGITransport(app)
        ) as client:
            response = await client.post(
                "/v1/internal/embeddings",
                json=PAYLOAD,
                headers={"Authorization": authorization} if authorization else {},
            )
    assert response.status_code == status
    assert provider.embed.await_count == (1 if status == 200 else 0)
    assert not model.calls
    provider.close.assert_awaited_once()
    if status == 200:
        assert len(response.json()["embedding"]["values"]) == 768


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "token,payload,status",
    [
        ("", PAYLOAD, 503),
        (TOKEN, {**PAYLOAD, "model": "another-model"}, 400),
        (TOKEN, {**PAYLOAD, "text": "a" * 1201}, 422),
        (TOKEN, {**PAYLOAD, "task": "invalid"}, 422),
    ],
)
async def test_endpoint_disabled_and_invalid_requests_never_call_provider(token, payload, status):
    provider = SimpleNamespace(embed=AsyncMock(), close=AsyncMock())
    app = create_app(
        Settings(_env_file=None, search_embedding_service_token=token),
        model=FakeModel(),
        embeddings=provider,
    )
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            base_url="http://ai.test", transport=httpx.ASGITransport(app)
        ) as client:
            response = await client.post(
                "/v1/internal/embeddings",
                json=payload,
                headers={"Authorization": "Bearer " + TOKEN},
            )
    assert response.status_code == status
    provider.embed.assert_not_awaited()


@pytest.mark.asyncio
async def test_gemini_adapter_uses_retrieval_contract_and_sanitizes_failures(monkeypatch):
    call = AsyncMock(return_value=SimpleNamespace(embeddings=[SimpleNamespace(values=[1.0] * 768)]))
    close = AsyncMock()
    monkeypatch.setattr(
        "syncwrite_ai.integrations.gemini_embeddings.genai.Client",
        lambda **kwargs: SimpleNamespace(
            aio=SimpleNamespace(models=SimpleNamespace(embed_content=call), aclose=close)
        ),
    )
    adapter = GeminiEmbeddings(Settings(_env_file=None))
    request = EmbeddingRequest(**PAYLOAD, title="Synthetic title")
    assert len(await adapter.embed(request)) == 768
    config = call.call_args.kwargs["config"]
    assert config.task_type == "RETRIEVAL_DOCUMENT"
    assert config.output_dimensionality == 768
    assert config.title == "Synthetic title"
    await adapter.embed(request.model_copy(update={"task": "query"}))
    assert call.call_args.kwargs["config"].task_type == "RETRIEVAL_QUERY"
    assert call.call_args.kwargs["config"].title is None
    call.side_effect = RuntimeError("private upstream body")
    with pytest.raises(ServiceError, match="embedding_unavailable"):
        await adapter.embed(request)
    await adapter.close()
    close.assert_awaited_once()
