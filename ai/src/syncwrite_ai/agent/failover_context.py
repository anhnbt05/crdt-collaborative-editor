"""Rebuild a read-only tool phase as reference data for a different model."""

from dataclasses import replace

from .contracts import ConversationMessage, ModelTurn, ToolMessage, UserMessage


def read_only_context(
    contents: list[ConversationMessage],
    read_only_tools: set[str],
) -> list[ConversationMessage] | None:
    users = [index for index, item in enumerate(contents) if isinstance(item, UserMessage)]
    if not users:
        return None
    index = users[-1]
    pending = []
    completed = []
    for item in contents[index + 1 :]:
        if isinstance(item, ModelTurn):
            if pending or any(call.name not in read_only_tools for call in item.calls):
                return None
            pending = item.calls
        elif isinstance(item, ToolMessage):
            if not pending or len(pending) != len(item.responses):
                return None
            for call, response in zip(pending, item.responses, strict=True):
                if call.name != response.name or call.id != response.call_id:
                    return None
                completed.append(
                    {
                        "tool": call.name,
                        "arguments": call.arguments,
                        "result": response.result,
                    }
                )
            pending = []
        else:
            return None
    if pending or not completed:
        return None
    history = []
    for item in contents[:index]:
        if isinstance(item, ToolMessage) or isinstance(item, ModelTurn) and item.calls:
            return None
        history.append(ModelTurn(text=item.text) if isinstance(item, ModelTurn) else item)
    current = contents[index]
    history.append(
        replace(
            current,
            context={
                **current.context,
                "completed_read_only_tools": [
                    *current.context.get("completed_read_only_tools", []),
                    *completed,
                ],
            },
        )
    )
    return history
