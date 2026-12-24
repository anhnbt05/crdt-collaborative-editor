import json

import httpx
import pytest
from pydantic import SecretStr

from syncwrite_ai.core.errors import ServiceError
from syncwrite_ai.integrations.tavily import TavilySearch


async def test_basic_search_limits_content_and_never_fetches_result_urls():
    requests = []

    def handle(request):
        requests.append(request)
        return httpx.Response(
            200,
            json={
                "results": [
                    {
                        "title": "Reference",
                        "url": "https://example.org/facts",
                        "content": "a" * 1000,
                    },
                    {"title": "Duplicate", "url": "https://example.org/facts", "content": "Same"},
                    {"title": "Bad", "url": "javascript:alert(1)", "content": "Bad"},
                    {"title": "Private", "url": "http://127.0.0.1/private", "content": "Private"},
                    {
                        "title": "Credentials",
                        "url": "https://user:pass@example.org",
                        "content": "Bad",
                    },
                ]
            },
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        hits = await TavilySearch(client, SecretStr("private-test-key")).search("CRDT overview")
    assert len(requests) == 1
    assert str(requests[0].url) == "https://api.tavily.com/search"
    assert requests[0].headers["Authorization"] == "Bearer private-test-key"
    payload = json.loads(requests[0].content)
    assert payload["query"] == "CRDT overview"
    assert payload["search_depth"] == "basic"
    assert payload["auto_parameters"] is False
    assert payload["include_raw_content"] is False
    assert payload["include_answer"] is False
    assert payload["include_images"] is False
    assert "private-test-key" not in requests[0].content.decode()
    assert len(hits) == 1
    assert len(hits[0].snippet) == 600


@pytest.mark.parametrize(
    "status,code",
    [
        (432, "web_search_quota_exhausted"),
        (433, "web_search_quota_exhausted"),
        (429, "web_search_rate_limited"),
        (401, "web_search_unavailable"),
        (500, "web_search_unavailable"),
        (302, "web_search_unavailable"),
    ],
)
async def test_provider_errors_are_recoverable_and_do_not_expose_provider_details(status, code):
    async with httpx.AsyncClient(
        transport=httpx.MockTransport(
            lambda _: httpx.Response(status, text="private provider details")
        )
    ) as client:
        with pytest.raises(ServiceError) as raised:
            await TavilySearch(client, SecretStr("private-test-key")).search("CRDT")
    assert raised.value.code == code
    assert raised.value.status == 400
    assert raised.value.public_data() == {"error": code}


@pytest.mark.parametrize("body", [b"x" * 262145, b"not json", b"{}", b"[]"])
async def test_oversized_or_malformed_payloads_are_rejected(body):
    async with httpx.AsyncClient(
        transport=httpx.MockTransport(lambda _: httpx.Response(200, content=body))
    ) as client:
        with pytest.raises(ServiceError, match="web_search_unavailable"):
            await TavilySearch(client, SecretStr("test-key")).search("CRDT")


async def test_timeout_is_not_retried():
    requests = []

    def handle(request):
        requests.append(request)
        raise httpx.ReadTimeout("private transport details")

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        with pytest.raises(ServiceError, match="web_search_unavailable"):
            await TavilySearch(client, SecretStr("test-key")).search("CRDT")
    assert len(requests) == 1
