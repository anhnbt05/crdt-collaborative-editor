from ..core.errors import ServiceError
from .context import ToolContext
from .schemas import ReadDocument, ShareDocument


async def read(context: ToolContext, args: ReadDocument) -> dict:
    return (await context.backend.get_sharing(args.document_id)).model_dump()


async def propose(context: ToolContext, args: ShareDocument) -> dict:
    document = await context.backend.get_document(args.document_id)
    if document.role != "owner":
        raise ServiceError("document_access_denied", 403)
    sharing = await context.backend.get_sharing(args.document_id)
    if sharing.revision != args.expected_revision:
        raise ServiceError("document_changed", 409)
    previous = next((member.role for member in sharing.members if member.email == args.email), None)
    if previous == args.role:
        return {"applied": False, "unchanged": True}
    action = await context.actions.propose(
        context.session.user_id,
        "share",
        args.model_dump(),
        {
            "title": document.title,
            "email": args.email,
            "previous_role": previous,
            "next_role": args.role,
        },
    )
    return {"pending_action": action.public(), "applied": False}
