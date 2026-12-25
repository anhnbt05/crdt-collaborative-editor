"""Document workflows exercised through HTTP, including permission and approval boundaries."""

import asyncio
import json
import unicodedata
from dataclasses import asdict

import httpx
import pytest
from conftest import FakeModel, running_app, text_turn, tool_turn

from syncwrite_ai.actions.store import ActionStore
from syncwrite_ai.agent.contracts import ToolCall
from syncwrite_ai.core.errors import ServiceError
from syncwrite_ai.integrations.backend import BackendClient
from syncwrite_ai.rag.retriever import search_documents

CHAT = {"messages": [{"role": "user", "content": "Giúp mình với tài liệu"}]}
ALICE = {"Authorization": "Bearer alice"}
BOB = {"Authorization": "Bearer bob"}


async def test_missing_identity_and_unimplemented_backend_never_call_gemini(backend):
    model = FakeModel()
    async with running_app(backend, model) as client:
        assert (await client.post("/v1/chat", json=CHAT)).status_code == 401
        backend.auth_implemented = False
        response = await client.post("/v1/chat", json=CHAT, headers=ALICE)
        assert response.status_code == 503
        assert response.json()["error"] == "backend_auth_contract_not_implemented"
    assert model.calls == []


async def test_direct_mode_uses_one_model_call_and_forwards_only_user_credentials(backend):
    model = FakeModel(tool_turn("read_document", {"document_id": "doc-1"}))
    async with running_app(backend, model) as client:
        response = await client.post(
            "/v1/chat", json={**CHAT, "response_mode": "direct"}, headers=ALICE
        )
    result = response.json()
    assert response.status_code == 200
    assert result["model_calls"] == 1
    assert result["tool_results"][0]["data"]["id"] == "doc-1"
    assert all(request.headers["Authorization"] == "Bearer alice" for request in backend.requests)
    assert "Bearer alice" not in str(model.calls)
    assert "Cache-Control" in response.headers


async def test_model_loop_preserves_call_ids_and_thought_signatures(backend):
    first = tool_turn("list_documents")
    model = FakeModel(first, text_turn("Bạn có tài liệu CRDT."))
    async with running_app(backend, model) as client:
        response = await client.post("/v1/chat", json=CHAT, headers=ALICE)
    assert response.json()["model_calls"] == 2
    assert response.json()["usage"] == {"input_tokens": 20, "output_tokens": 10}
    second_history = model.calls[1][0]
    assert second_history[-2] == first
    assert second_history[-1].responses[0].call_id == "call-1"


async def test_current_document_and_draft_access_checked_before_model(backend):
    model = FakeModel()
    async with running_app(backend, model) as client:
        response = await client.post(
            "/v1/chat", headers=ALICE, json={**CHAT, "document_id": "doc-2"}
        )
        assert response.status_code == 403
        response = await client.post(
            "/v1/draft",
            headers=ALICE,
            json={
                "instruction": "Viết lại",
                "document_id": "doc-2",
            },
        )
        assert response.status_code == 403
    assert model.calls == []


async def test_proposal_does_not_write_and_confirmation_is_user_bound_single_use(backend):
    model = FakeModel(
        tool_turn(
            "propose_update_document",
            {
                "document_id": "doc-1",
                "expected_revision": "r1",
                "title": "Đổi tên",
            },
        )
    )
    async with running_app(backend, model) as client:
        response = await client.post("/v1/chat", json=CHAT, headers=ALICE)
        result = response.json()
        assert result["status"] == "awaiting_confirmation"
        assert result["model_calls"] == 1
        assert backend.writes == []
        action_id = result["pending_actions"][0]["id"]
        path = f"/v1/actions/{action_id}/confirm"
        assert (await client.post(path, headers=BOB)).status_code == 403
        assert (await client.post(path, headers=ALICE)).json()["applied"] is True
        assert (await client.post(path, headers=ALICE)).status_code == 404
    assert len(backend.writes) == 1
    assert backend.documents["doc-1"]["title"] == "Đổi tên"


@pytest.mark.parametrize("change,expected_status", [("revoke", 403), ("revision", 409)])
async def test_confirmation_rechecks_backend_acl_and_revision(backend, change, expected_status):
    model = FakeModel(
        tool_turn(
            "propose_delete_document",
            {
                "document_id": "doc-1",
                "expected_revision": "r1",
            },
        )
    )
    async with running_app(backend, model) as client:
        response = await client.post("/v1/chat", json=CHAT, headers=ALICE)
        action_id = response.json()["pending_actions"][0]["id"]
        if change == "revoke":
            backend.roles[("alice", "doc-1")] = "viewer"
        else:
            backend.documents["doc-1"]["revision"] = "r2"
        response = await client.post(f"/v1/actions/{action_id}/confirm", headers=ALICE)
        assert response.status_code == expected_status
    assert backend.writes == []


async def test_viewer_cannot_propose_writes_and_model_cannot_self_confirm(backend):
    model = FakeModel(
        tool_turn(
            "propose_delete_document",
            {
                "document_id": "doc-1",
                "expected_revision": "r1",
            },
        ),
        tool_turn("confirm_action", {"action_id": "invented"}),
    )
    async with running_app(backend, model) as client:
        first = await client.post("/v1/chat", json={**CHAT, "response_mode": "direct"}, headers=BOB)
        assert first.json()["tool_results"][0]["error"] == "document_access_denied"
        second = await client.post(
            "/v1/chat", json={**CHAT, "response_mode": "direct"}, headers=BOB
        )
        assert second.json()["tool_results"][0]["error"] == "unknown_tool"
    assert backend.writes == []


async def test_create_and_exact_text_replacement(backend):
    model = FakeModel(
        tool_turn("propose_create_document", {"title": "Mới", "text": " Nội dung "}),
        tool_turn(
            "propose_update_document",
            {
                "document_id": "doc-1",
                "expected_revision": "r1",
                "find_text": "hội tụ",
                "replacement": "đạt tính hội tụ",
            },
        ),
    )
    async with running_app(backend, model) as client:
        for _ in range(2):
            response = await client.post("/v1/chat", json=CHAT, headers=ALICE)
            action_id = response.json()["pending_actions"][0]["id"]
            response = await client.post(f"/v1/actions/{action_id}/confirm", headers=ALICE)
            assert response.status_code == 200
    assert json.loads(backend.writes[0].content)["text"] == " Nội dung "
    assert backend.documents["doc-1"]["text"] == "CRDT giúp cộng tác đạt tính hội tụ."


async def search(backend, query):
    async with httpx.AsyncClient(
        base_url="http://backend.test", transport=httpx.MockTransport(backend.handle)
    ) as http:
        return await search_documents(BackendClient(http, "alice"), query)


async def test_rag_is_permission_scoped_and_rechecks_stale_candidates(backend):
    backend.search_result["document_ids"] = ["doc-2", "deleted", "doc-1"]
    result = await search(backend, "CRDT hội tụ PRIVATE")
    assert {source["document_id"] for source in result["sources"]} == {"doc-1"}
    assert "PRIVATE DOCUMENT SECRET" not in json.dumps(result)
    assert result["retrieval"] == "lexical"
    assert result["coverage"] == "all_accessible_documents"


async def test_rag_reads_only_candidates_and_reports_partial_coverage(backend):
    backend.search_result = {"document_ids": [], "has_more": True, "incomplete": True}
    result = await search(backend, "CRDT")
    assert result == {
        "sources": [],
        "coverage": "partial_some_documents_not_searched",
        "more_matching_documents": True,
        "retrieval": "lexical",
    }
    assert [request.url.path for request in backend.requests] == ["/api/ai/search"]


async def test_rag_finds_late_passages_and_decomposed_vietnamese(backend):
    backend.documents["doc-1"]["text"] = "x " * 40000 + unicodedata.normalize("NFD", "báo cáo")
    result = await search(backend, "báo cáo")
    assert result["sources"][0]["start"] > 60000


async def test_rag_explains_a_backend_without_document_search(backend):
    backend.search_result = None
    with pytest.raises(ServiceError) as error:
        await search(backend, "CRDT")
    assert (error.value.code, error.value.status) == ("document_search_unavailable", 404)


async def test_rag_supplies_sources_to_gemini_and_returns_them_to_client(backend):
    model = FakeModel(
        tool_turn("search_documents", {"query": "CRDT"}),
        text_turn("[CRDT](document:doc-1) đề cập tính hội tụ."),
    )
    async with running_app(backend, model) as client:
        response = await client.post("/v1/chat", json=CHAT, headers=ALICE)
    assert response.json()["sources"][0]["document_id"] == "doc-1"
    model_context = json.dumps(
        [asdict(content) for content in model.calls[1][0]], ensure_ascii=False
    )
    assert "CRDT giúp cộng tác hội tụ" in model_context
    assert "PRIVATE DOCUMENT SECRET" not in model_context


async def test_draft_uses_one_call_without_tools_or_document_write(backend):
    model = FakeModel(text_turn("CRDT hỗ trợ cộng tác và bảo đảm hội tụ."))
    async with running_app(backend, model) as client:
        response = await client.post(
            "/v1/draft",
            headers=ALICE,
            json={
                "instruction": "Chỉnh câu văn",
                "document_id": "doc-1",
            },
        )
    assert response.json()["applied"] is False
    assert response.json()["base_revision"] == "r1"
    assert model.calls[0][2] is False
    assert backend.writes == []


async def test_unknown_and_path_traversal_tools_do_not_call_arbitrary_urls(backend):
    model = FakeModel(tool_turn("read_document", {"document_id": "../admin/documents"}))
    async with running_app(backend, model) as client:
        response = await client.post(
            "/v1/chat", headers=ALICE, json={**CHAT, "response_mode": "direct"}
        )
    assert response.json()["tool_results"][0]["error"] == "invalid_document_id"
    assert [str(request.url.path) for request in backend.requests] == ["/api/ai/session"]


async def test_model_and_tool_call_budgets_are_hard_limits(backend):
    model = FakeModel(tool_turn("list_documents"), tool_turn("list_documents"))
    async with running_app(backend, model, max_model_calls=2) as client:
        response = await client.post("/v1/chat", headers=ALICE, json=CHAT)
    assert response.json()["status"] == "limit_reached"
    assert response.json()["model_calls"] == 2
    excessive = ModelTurnForExcessiveCalls()
    async with running_app(backend, FakeModel(excessive), max_tool_calls=1) as client:
        response = await client.post("/v1/chat", headers=ALICE, json=CHAT)
    assert response.json()["tool_calls"] == 0


def ModelTurnForExcessiveCalls():
    turn = tool_turn("list_documents")
    turn.calls.append(ToolCall("list_documents", {}))
    return turn


async def test_action_expiry_and_concurrent_single_use():
    expired = ActionStore(ttl_seconds=-1)
    action = await expired.propose("alice", "delete", {})
    with pytest.raises(ServiceError, match="action_missing_or_expired"):
        await expired.consume(action.id, "alice")
    store = ActionStore()
    action = await store.propose("alice", "delete", {})
    results = await asyncio.gather(
        store.consume(action.id, "alice"), store.consume(action.id, "alice"), return_exceptions=True
    )
    assert sum(isinstance(item, ServiceError) for item in results) == 1


async def test_body_limits_and_identity_injection_rejected(backend):
    model = FakeModel()
    async with running_app(backend, model) as client:
        response = await client.post("/v1/chat", headers=ALICE, json={**CHAT, "user_id": "admin"})
        assert response.status_code == 422
        response = await client.post("/v1/chat", headers=ALICE, content=b"x" * 70000)
        assert response.status_code == 413
    assert model.calls == []
