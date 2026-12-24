from conftest import FakeModel, running_app, text_turn, tool_turn

ALICE = {"Authorization": "Bearer alice"}


async def test_default_budget_completes_a_multistep_proposal_without_applying_it(backend):
    model = FakeModel(
        tool_turn("list_documents"),
        tool_turn("search_documents", {"query": "CRDT"}),
        tool_turn("read_document", {"document_id": "doc-1"}),
        tool_turn(
            "propose_update_document",
            {
                "document_id": "doc-1",
                "expected_revision": "r1",
                "title": "Meeting notes",
                "append_text": "The meeting starts at nine.",
            },
        ),
    )
    async with running_app(backend, model) as client:
        response = await client.post(
            "/v1/chat",
            headers=ALICE,
            json={
                "messages": [
                    {
                        "role": "user",
                        "content": (
                            "Find CRDT, rename it Meeting notes and append: "
                            "The meeting starts at nine."
                        ),
                    }
                ]
            },
        )
    result = response.json()
    assert result["status"] == "awaiting_confirmation"
    assert result["model_calls"] == 4
    assert len(result["pending_actions"]) == 1
    assert backend.writes == []


async def test_repeated_tool_plan_stops_reading_and_finishes_without_tools(backend):
    model = FakeModel(
        tool_turn("list_documents"),
        tool_turn("list_documents"),
        text_turn("I found the accessible documents. Which one should I open?"),
    )
    async with running_app(backend, model) as client:
        response = await client.post(
            "/v1/chat",
            headers=ALICE,
            json={
                "messages": [{"role": "user", "content": "Show my documents."}],
            },
        )
    result = response.json()
    assert result["message_code"] == "tool_loop_detected"
    assert result["tool_calls"] == 1
    assert model.calls[-1][2] is False
    assert sum(request.url.path == "/api/ai/documents" for request in backend.requests) == 1
    assert backend.writes == []


async def test_last_model_call_is_reserved_for_an_answer_after_tool_reads(backend):
    model = FakeModel(
        tool_turn("list_documents"),
        tool_turn("read_document", {"document_id": "doc-1"}),
        text_turn("The document describes convergence."),
    )
    async with running_app(backend, model, max_model_calls=3) as client:
        response = await client.post(
            "/v1/chat",
            headers=ALICE,
            json={
                "messages": [{"role": "user", "content": "Summarize my document."}],
            },
        )
    assert response.json()["text"] == "The document describes convergence."
    assert response.json()["model_calls"] == 3
    assert [use_tools for _, _, use_tools in model.calls] == [True, True, False]


async def test_current_document_metadata_supports_a_single_call_rename(backend):
    model = FakeModel(
        tool_turn(
            "propose_update_document",
            {
                "document_id": "doc-1",
                "expected_revision": "r1",
                "title": "Meeting notes",
            },
        )
    )
    async with running_app(backend, model) as client:
        response = await client.post(
            "/v1/chat",
            headers=ALICE,
            json={
                "document_id": "doc-1",
                "messages": [{"role": "user", "content": "Rename this document Meeting notes."}],
            },
        )
    context = model.calls[0][0][-1].context
    assert context["current_document"] == {
        "id": "doc-1",
        "title": "CRDT",
        "revision": "r1",
        "role": "owner",
    }
    assert "text" not in context["current_document"]
    assert response.json()["model_calls"] == 1
    assert response.json()["status"] == "awaiting_confirmation"
    assert backend.writes == []


async def test_final_answer_cannot_stage_a_new_tool_action(backend):
    model = FakeModel(
        tool_turn("read_document", {"document_id": "doc-1"}),
        tool_turn(
            "propose_delete_document",
            {
                "document_id": "doc-1",
                "expected_revision": "r1",
            },
        ),
    )
    async with running_app(backend, model, max_model_calls=2) as client:
        response = await client.post(
            "/v1/chat",
            headers=ALICE,
            json={
                "messages": [{"role": "user", "content": "Read then propose deletion."}],
            },
        )
    result = response.json()
    assert result["status"] == "limit_reached"
    assert result["tool_calls"] == 1
    assert result["pending_actions"] == []
    assert backend.writes == []


async def test_source_explanation_and_title_proposal_survive_the_same_turn(backend):
    turn = tool_turn(
        "propose_update_document",
        {
            "document_id": "doc-1",
            "expected_revision": "r1",
            "title": "Duyên mình lỡ",
        },
    )
    turn.text = "Mình chỉ chuẩn bị đổi tên. Hãy cung cấp đoạn nguồn để xử lý nội dung."
    model = FakeModel(turn)
    async with running_app(backend, model) as client:
        response = await client.post(
            "/v1/chat",
            headers=ALICE,
            json={
                "document_id": "doc-1",
                "messages": [
                    {
                        "role": "user",
                        "content": (
                            "Đổi tên thành Duyên mình lỡ và chép lời gốc của bài hát; "
                            "mình chưa gửi lời."
                        ),
                    }
                ],
            },
        )
    result = response.json()
    assert result["text"] == turn.text
    assert result["status"] == "awaiting_confirmation"
    assert result["pending_actions"][0]["preview"]["next_title"] == "Duyên mình lỡ"
    assert result["pending_actions"][0]["preview"]["after"] is None
    assert backend.writes == []


async def test_revision_conflict_allows_a_fresh_read_instead_of_a_false_loop_stop(backend):
    class ChangedDocumentModel(FakeModel):
        async def generate(self, contents, instruction, *, use_tools):
            if len(self.calls) == 1:
                backend.documents["doc-1"]["revision"] = "r2"
            return await super().generate(contents, instruction, use_tools=use_tools)

    model = ChangedDocumentModel(
        tool_turn("read_document", {"document_id": "doc-1"}),
        tool_turn(
            "propose_update_document",
            {
                "document_id": "doc-1",
                "expected_revision": "r1",
                "title": "Meeting notes",
            },
        ),
        tool_turn("read_document", {"document_id": "doc-1"}),
        tool_turn(
            "propose_update_document",
            {
                "document_id": "doc-1",
                "expected_revision": "r2",
                "title": "Meeting notes",
            },
        ),
    )
    async with running_app(backend, model) as client:
        response = await client.post(
            "/v1/chat",
            headers=ALICE,
            json={
                "messages": [{"role": "user", "content": "Rename the document Meeting notes."}],
            },
        )
    result = response.json()
    assert result["status"] == "awaiting_confirmation"
    assert result["model_calls"] == 4
    assert len(result["pending_actions"]) == 1
    assert backend.writes == []
