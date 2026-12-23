"""Each handler implements one tool; none can confirm or execute a write."""

from ..core.errors import ServiceError
from ..rag.retriever import search_documents
from .context import ToolContext
from .schemas import (
    CreateDocument,
    DeleteDocument,
    NoArguments,
    ReadDocument,
    SearchDocuments,
    UpdateDocument,
)


async def list_accessible(context: ToolContext, _args: NoArguments) -> dict:
    return (await context.backend.list_documents()).model_dump()


async def read(context: ToolContext, args: ReadDocument) -> dict:
    document = await context.backend.get_document(args.document_id)
    return {
        **document.model_dump(),
        "text": document.text[:16000],
        "truncated": len(document.text) > 16000,
    }


async def search(context: ToolContext, args: SearchDocuments) -> dict:
    return await search_documents(context.backend, args.query)


async def propose_create(context: ToolContext, args: CreateDocument) -> dict:
    if not context.session.can_create_documents:
        raise ServiceError("document_access_denied", 403)
    action = await context.actions.propose(
        context.session.user_id,
        "create",
        args.model_dump(),
        {"title": args.title, "after": args.text},
    )
    return {"pending_action": action.public(), "applied": False}


async def propose_update(context: ToolContext, args: UpdateDocument) -> dict:
    document = await context.backend.get_document(args.document_id)
    if document.role not in {"owner", "editor"}:
        raise ServiceError("document_access_denied", 403)
    if document.revision != args.expected_revision:
        raise ServiceError("document_changed", 409)
    if args.find_text is not None and document.text.count(args.find_text) != 1:
        raise ServiceError("replacement_must_match_exactly_once", 409)
    action = await context.actions.propose(
        context.session.user_id,
        "update",
        args.model_dump(exclude_none=True),
        {
            "title": document.title,
            "previous_title": document.title,
            "next_title": args.title,
            "before": args.find_text,
            "after": args.replacement if args.find_text is not None else args.append_text,
            "append": args.append_text is not None,
        },
    )
    return {"pending_action": action.public(), "applied": False}


async def propose_delete(context: ToolContext, args: DeleteDocument) -> dict:
    document = await context.backend.get_document(args.document_id)
    if document.role != "owner":
        raise ServiceError("document_access_denied", 403)
    if document.revision != args.expected_revision:
        raise ServiceError("document_changed", 409)
    action = await context.actions.propose(
        context.session.user_id, "delete", args.model_dump(), {"title": document.title}
    )
    return {"pending_action": action.public(), "applied": False}
