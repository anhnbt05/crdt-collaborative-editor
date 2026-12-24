import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

from conftest import FakeModel, running_app, text_turn, tool_turn

from syncwrite_ai.core.errors import ServiceError
from syncwrite_ai.core.web import WebSearchHit

ALICE = {"Authorization": "Bearer alice"}
HIT = WebSearchHit(
    title="CRDT reference", url="https://example.org/crdt", snippet="Replicas converge."
)


async def test_web_sources_survive_streaming_and_history_without_becoming_document_references(
    backend,
):
    search = SimpleNamespace(search=AsyncMock(return_value=[HIT]))
    model = FakeModel(
        tool_turn("search_web", {"query": "CRDT reference"}), text_turn("Replicas converge.")
    )
    async with running_app(backend, model, web_search=search) as client:
        session = await client.post("/v1/session", headers=ALICE)
        assert session.json()["web_search"] is True
        conversation = await client.post("/v1/conversations", headers=ALICE)
        path = "/v1/conversations/" + conversation.json()["id"]
        response = await client.post(
            path + "/messages",
            headers=ALICE,
            json={"content": "Please search the web for a CRDT reference."},
        )
        frames = [
            json.loads(frame.split("data: ", 1)[1]) for frame in response.text.strip().split("\n\n")
        ]
        assert frames[-1]["sources"] == [HIT.model_dump(exclude={"snippet"})]
        history = (await client.get(path, headers=ALICE)).json()["messages"]
        assert history[-1]["web_sources"] == frames[-1]["sources"]
        assert history[-1]["document_ids"] == []
        assert model.calls[0][0][-1].context["web_search_available"] is True
        assert (
            model.calls[1][0][-1].responses[0].result["data"]["results"][0]["snippet"]
            == HIT.snippet
        )
    search.search.assert_awaited_once_with("CRDT reference")
    assert all(request.url.path == "/api/ai/session" for request in backend.requests)
    assert backend.writes == []


async def test_one_search_per_turn_and_free_quota_error_do_not_disable_followup_chat(backend):
    search = SimpleNamespace(
        search=AsyncMock(side_effect=ServiceError("web_search_quota_exhausted"))
    )
    model = FakeModel(
        tool_turn("search_web", {"query": "CRDT reference"}),
        tool_turn("search_web", {"query": "Another reference"}),
        text_turn("Public search quota is unavailable."),
        text_turn("CRDT means conflict-free replicated data type."),
    )
    async with running_app(backend, model, web_search=search) as client:
        first = await client.post(
            "/v1/chat",
            headers=ALICE,
            json={"messages": [{"role": "user", "content": "Search the web for CRDT."}]},
        )
        outcomes = first.json()["tool_results"]
        assert [item["error"] for item in outcomes] == [
            "web_search_quota_exhausted",
            "tool_usage_limit",
        ]
        followup = await client.post(
            "/v1/chat",
            headers=ALICE,
            json={"messages": [{"role": "user", "content": "What does CRDT stand for?"}]},
        )
        assert followup.json()["text"] == "CRDT means conflict-free replicated data type."
    assert search.search.await_count == 1
    assert backend.writes == []


async def test_missing_configuration_is_truthful_and_does_not_block_general_knowledge(backend):
    model = FakeModel(
        tool_turn("search_web", {"query": "CRDT"}), text_turn("Web search is not configured.")
    )
    async with running_app(backend, model) as client:
        session = await client.post("/v1/session", headers=ALICE)
        assert session.json()["web_search"] is False
        response = await client.post(
            "/v1/chat",
            headers=ALICE,
            json={"messages": [{"role": "user", "content": "Search the web for CRDT."}]},
        )
    assert response.json()["tool_results"][0]["error"] == "web_search_not_configured"
    assert model.calls[0][0][-1].context["web_search_available"] is False
    assert backend.writes == []
