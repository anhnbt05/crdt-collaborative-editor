import json

import pytest
from conftest import FakeModel, running_app, text_turn, tool_turn

from syncwrite_ai.agent.contracts import UserMessage
from syncwrite_ai.prompts.agent import SYSTEM_V2
from syncwrite_ai.prompts.content import CONTENT_POLICY
from syncwrite_ai.prompts.drafting import DRAFT_V2
from syncwrite_ai.prompts.formatting import FORMATTING_POLICY
from syncwrite_ai.prompts.language import LANGUAGE_POLICY
from syncwrite_ai.prompts.local import LOCAL_V1

ALICE = {"Authorization": "Bearer alice"}


def test_prompts_share_english_language_policy():
    for prompt in (SYSTEM_V2, DRAFT_V2, LOCAL_V1):
        assert prompt.isascii()
        assert LANGUAGE_POLICY in prompt
        assert FORMATTING_POLICY in prompt
        assert CONTENT_POLICY in prompt
    assert "latest user request" in LANGUAGE_POLICY
    assert "English -> English; Vietnamese -> Vietnamese" in LANGUAGE_POLICY
    assert "translation overrides" in LANGUAGE_POLICY


@pytest.mark.parametrize(
    "question,previous,answer",
    [
        ("Please explain convergence.", "Giải thích CRDT giúp mình.", "Replicas converge."),
        ("Giải thích tính hội tụ nhé.", "Please explain CRDT.", "Các bản sao hội tụ."),
    ],
)
async def test_chat_preserves_latest_question_and_does_not_translate_model_output(
    backend,
    question,
    previous,
    answer,
):
    model = FakeModel(text_turn(answer))
    async with running_app(backend, model) as client:
        response = await client.post(
            "/v1/chat",
            headers=ALICE,
            json={
                "document_id": "doc-1",
                "messages": [
                    {"role": "user", "content": previous},
                    {"role": "assistant", "content": "Previous answer"},
                    {"role": "user", "content": question},
                ],
            },
        )
    assert response.json()["text"] == answer
    history, instruction, _ = model.calls[0]
    assert instruction == SYSTEM_V2
    assert isinstance(history[-1], UserMessage)
    assert history[-1].text == question
    assert history[-1].context["document_id"] == "doc-1"
    assert history[-1].context["current_document"]["revision"] == "r1"
    # This verifies the language policy and wiring, not a live model's compliance.


@pytest.mark.parametrize(
    "instruction,source",
    [
        ("Rewrite this clearly.", "Câu văn nguồn bằng tiếng Việt."),
        ("Chỉnh câu tiếng Anh này, giữ nguyên ngôn ngữ.", "An English source passage."),
    ],
)
async def test_draft_distinguishes_request_language_from_source_language(
    backend,
    instruction,
    source,
):
    model = FakeModel(text_turn("Proposed text"))
    async with running_app(backend, model) as client:
        response = await client.post(
            "/v1/draft", headers=ALICE, json={"instruction": instruction, "text": source}
        )
    assert response.status_code == 200
    contents, prompt, use_tools = model.calls[0]
    assert prompt == DRAFT_V2
    assert json.loads(contents[0].text) == {"instruction": instruction, "text": source}
    assert use_tools is False


async def test_server_status_uses_localizable_codes_without_a_second_model_call(backend):
    model = FakeModel(tool_turn("propose_create_document", {"title": "A document"}))
    async with running_app(backend, model) as client:
        response = await client.post(
            "/v1/chat",
            headers=ALICE,
            json={
                "messages": [{"role": "user", "content": "Create a document."}],
            },
        )
    result = response.json()
    assert result["message_code"] == "confirmation_required"
    assert result["text"] == ""
    assert result["model_calls"] == 1
