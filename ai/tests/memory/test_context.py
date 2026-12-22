import pytest

from syncwrite_ai.memory.context import ContextWindow
from syncwrite_ai.memory.models import Conversation, HistoryMessage


def conversation(count: int, size: int = 10) -> Conversation:
    return Conversation(
        id="test",
        messages=[
            HistoryMessage(role="user" if index % 2 == 0 else "assistant", content="x" * size)
            for index in range(count)
        ],
    )


@pytest.mark.parametrize("count,limited", [(0, False), (14, False), (16, True), (20, True)])
def test_message_window_reports_omitted_history(count, limited):
    selected = ContextWindow().select(conversation(count), "Question")
    assert selected.limited is limited
    assert len(selected.messages) == min(count, 14) + 1
    assert selected.messages[-1].content == "Question"


def test_character_budget_discards_whole_pairs_and_keeps_current_question():
    selected = ContextWindow().select(conversation(4, 7000), "q" * 8000)
    assert selected.limited
    assert len(selected.messages) == 3
    assert sum(len(message.content) for message in selected.messages) <= 24000


def test_clipping_a_single_old_message_is_also_reported():
    selected = ContextWindow().select(conversation(2, 9000), "Question")
    assert selected.limited
    assert len(selected.messages[0].content) == 8000


def test_older_cached_conversations_default_to_unlimited_and_persisted_warning_is_kept():
    old = Conversation.model_validate_json('{"id":"old","messages":[],"version":0}')
    assert not ContextWindow().select(old).limited
    old.context_limited = True
    assert ContextWindow().select(old).limited
