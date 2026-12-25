"""Search is delegated once and validated before any passage reaches the model."""

import json

import httpx
import pytest

from syncwrite_ai.core.errors import ServiceError
from syncwrite_ai.integrations.backend import BackendClient
from syncwrite_ai.rag.retriever import search_documents


async def test_search_preserves_coverage_and_degraded_status():
    requests = []

    def respond(request):
        requests.append(request)
        return httpx.Response(
            200,
            json={
                "sources": [],
                "coverage": "indexed_accessible_documents",
                "retrieval": "lexical",
                "degraded": True,
                "indexing_pending": True,
            },
        )

    async with httpx.AsyncClient(
        base_url="http://backend.test", transport=httpx.MockTransport(respond)
    ) as client:
        result = await BackendClient(client, "delegated").search_documents("khôi phục")
    assert result.degraded and result.indexing_pending
    assert len(requests) == 1
    assert requests[0].url.path == "/api/ai/search"
    assert requests[0].headers["Authorization"] == "Bearer delegated"
    assert json.loads(requests[0].content) == {"query": "khôi phục"}
    assert requests[0].headers["X-SyncWrite-Search"] == "passages-v1"


async def test_retriever_uses_hybrid_passages_without_replaying_document_reads():
    requests = []
    payload = {
        "sources": [
            {
                "document_id": "doc-1",
                "title": "Report",
                "revision": "r1",
                "start": 0,
                "text": "Current authorized evidence.",
            }
        ],
        "coverage": "indexed_accessible_documents",
        "retrieval": "hybrid",
        "degraded": False,
        "indexing_pending": False,
    }

    def respond(request):
        requests.append(request)
        return httpx.Response(200, json=payload)

    async with httpx.AsyncClient(
        base_url="http://backend.test", transport=httpx.MockTransport(respond)
    ) as client:
        result = await search_documents(BackendClient(client, "delegated"), "question")
    assert result == payload
    assert len(requests) == 1


@pytest.mark.parametrize(
    "payload",
    [
        {"sources": [], "retrieval": "hybrid"},
        {
            "sources": [],
            "coverage": "all_documents",
            "retrieval": "hybrid",
            "degraded": False,
            "indexing_pending": False,
        },
        {
            "sources": [{"document_id": "private"}],
            "coverage": "indexed_accessible_documents",
            "retrieval": "hybrid",
            "degraded": False,
            "indexing_pending": False,
        },
    ],
)
async def test_search_rejects_invalid_backend_contract(payload):
    async with httpx.AsyncClient(
        base_url="http://backend.test",
        transport=httpx.MockTransport(lambda _: httpx.Response(200, json=payload)),
    ) as client:
        with pytest.raises(ServiceError, match="invalid_backend_search"):
            await BackendClient(client, "delegated").search_documents("query")
