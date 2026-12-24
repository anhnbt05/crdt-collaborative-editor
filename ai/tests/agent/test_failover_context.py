from syncwrite_ai.agent.contracts import (
    ImageAttachment,
    ModelTurn,
    ToolCall,
    ToolMessage,
    ToolResponse,
    UserMessage,
)
from syncwrite_ai.agent.failover_context import read_only_context


def transcript(tool="read_document", *, response_id="read-1"):
    user = UserMessage(
        "Summarize this",
        context={"document_id": "doc-1"},
        image=ImageAttachment("image/png", b"test"),
    )
    call = ModelTurn(
        calls=[ToolCall(tool, {"document_id": "doc-1"}, "read-1")], provider_data=object()
    )
    result = ToolMessage(
        [ToolResponse(tool, {"ok": True, "data": {"text": "verified"}}, response_id)]
    )
    return [user, call, result]


def test_rebase_keeps_the_request_and_verified_reads_without_vendor_continuations():
    original = transcript()
    rebuilt = read_only_context(original, {"read_document"})
    assert len(rebuilt) == 1
    assert rebuilt[0].text == original[0].text
    assert rebuilt[0].image is original[0].image
    assert (
        rebuilt[0].context["completed_read_only_tools"][0]["result"]["data"]["text"] == "verified"
    )
    assert original[0].context == {"document_id": "doc-1"}
    assert original[1].provider_data is not None


def test_rebase_rejects_write_proposals_unknown_tools_and_unmatched_responses():
    for name in ("propose_update_document", "unknown_tool"):
        assert read_only_context(transcript(name), {"read_document"}) is None
    assert read_only_context(transcript(response_id="wrong"), {"read_document"}) is None
    assert read_only_context(transcript()[:-1], {"read_document"}) is None


def test_rebase_discards_old_vendor_objects_without_treating_them_as_sources():
    original = [
        UserMessage("Earlier question"),
        ModelTurn(text="Earlier answer", provider_data=object()),
        *transcript(),
    ]
    rebuilt = read_only_context(original, {"read_document"})
    assert rebuilt[1].text == "Earlier answer"
    assert rebuilt[1].provider_data is None


def test_second_failover_keeps_reads_verified_before_the_first_failover():
    first = read_only_context(transcript(), {"read_document"})
    second = read_only_context(
        [
            *first,
            ModelTurn(
                calls=[ToolCall("read_document_sharing", {"document_id": "doc-1"}, "read-2")]
            ),
            ToolMessage([ToolResponse("read_document_sharing", {"ok": True}, "read-2")]),
        ],
        {"read_document", "read_document_sharing"},
    )
    assert [item["tool"] for item in second[0].context["completed_read_only_tools"]] == [
        "read_document",
        "read_document_sharing",
    ]
    assert len(first[0].context["completed_read_only_tools"]) == 1
