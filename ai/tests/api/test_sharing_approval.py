import pytest
from conftest import FakeModel, running_app, tool_turn

from syncwrite_ai.actions.store import ActionStore

ALICE = {"Authorization": "Bearer alice"}
BOB = {"Authorization": "Bearer bob"}
CHAT = {"messages": [{"role": "user", "content": "Thêm người cộng tác"}]}
SHARE = {
    "document_id": "doc-1",
    "expected_revision": "s1",
    "email": "LINH@example.com",
    "role": "commenter",
}


async def test_sharing_requires_explicit_user_bound_single_use_confirmation(backend):
    model = FakeModel(tool_turn("propose_document_sharing", SHARE))
    async with running_app(backend, model) as client:
        response = await client.post("/v1/chat", json=CHAT, headers=ALICE)
        action = response.json()["pending_actions"][0]
        assert action["preview"] == {
            "title": "CRDT",
            "email": "linh@example.com",
            "previous_role": None,
            "next_role": "commenter",
        }
        assert backend.writes == []
        path = f"/v1/actions/{action['id']}/confirm"
        assert (await client.post(path, headers=BOB)).status_code == 403
        assert (await client.post(path, headers=ALICE)).json()["applied"] is True
        assert (await client.post(path, headers=ALICE)).status_code == 404
    assert len(backend.writes) == 1
    request = backend.writes[0]
    assert request.headers["If-Match"] == '"s1"'
    assert request.headers["Idempotency-Key"] == action["id"]
    assert request.content == b'{"email":"linh@example.com","role":"commenter"}'


@pytest.mark.parametrize("change,status", [("revision", 409), ("role", 403)])
async def test_sharing_confirmation_rechecks_live_state(backend, change, status):
    async with running_app(
        backend, FakeModel(tool_turn("propose_document_sharing", SHARE))
    ) as client:
        proposal = await client.post("/v1/chat", json=CHAT, headers=ALICE)
        action = proposal.json()["pending_actions"][0]
        if change == "revision":
            backend.sharing["revision"] = "s2"
        else:
            backend.roles[("alice", "doc-1")] = "editor"
        response = await client.post(f"/v1/actions/{action['id']}/confirm", headers=ALICE)
        assert response.status_code == status
    assert backend.writes == []


@pytest.mark.parametrize("role", ["commenter", "viewer"])
async def test_read_only_roles_cannot_propose_append_or_rename(backend, role):
    backend.roles[("bob", "doc-1")] = role
    model = FakeModel(
        tool_turn(
            "propose_update_document",
            {
                "document_id": "doc-1",
                "expected_revision": "r1",
                "append_text": "New paragraph",
            },
        )
    )
    async with running_app(backend, model) as client:
        response = await client.post(
            "/v1/chat", json={**CHAT, "response_mode": "direct"}, headers=BOB
        )
        assert response.json()["tool_results"][0]["error"] == "document_access_denied"
        assert response.json()["pending_actions"] == []
    assert backend.writes == []


async def test_proposed_append_waits_for_approval(backend):
    model = FakeModel(
        tool_turn(
            "propose_update_document",
            {
                "document_id": "doc-1",
                "expected_revision": "r1",
                "append_text": "Đoạn mới.",
            },
        )
    )
    async with running_app(backend, model) as client:
        response = await client.post("/v1/chat", json=CHAT, headers=ALICE)
        action = response.json()["pending_actions"][0]
        assert action["preview"]["append"] is True
        assert action["preview"]["after"] == "Đoạn mới."
        assert "Đoạn mới." not in backend.documents["doc-1"]["text"]
        assert (
            await client.post(f"/v1/actions/{action['id']}/confirm", headers=ALICE)
        ).status_code == 200
    assert backend.documents["doc-1"]["text"].endswith("\nĐoạn mới.")


async def test_public_preview_and_input_cannot_mutate_stored_proposal():
    store = ActionStore()
    payload = {"title": "Original"}
    preview = {"after": "Original"}
    action = await store.propose("alice", "create", payload, preview)
    payload["title"] = "Changed input"
    preview["after"] = "Changed input"
    public = action.public()
    public["payload"]["title"] = "Changed response"
    public["preview"]["after"] = "Changed response"
    saved = await store.consume(action.id, "alice")
    assert saved.payload == {"title": "Original"}
    assert saved.preview == {"after": "Original"}
