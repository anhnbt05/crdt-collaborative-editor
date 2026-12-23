from ..core.ports import DocumentGateway
from .store import PendingAction


async def execute_action(action: PendingAction, backend: DocumentGateway) -> dict:
    """Apply one approved action; the backend rechecks ACL, revision and idempotency."""
    if action.kind == "create":
        return await backend.create_document(action.payload, action_id=action.id)
    payload = dict(action.payload)
    document_id = payload.pop("document_id")
    revision = payload.pop("expected_revision")
    if action.kind == "share":
        return await backend.share_document(
            document_id, payload, revision=revision, action_id=action.id
        )
    if action.kind == "delete":
        return await backend.delete_document(document_id, revision=revision, action_id=action.id)
    return await backend.update_document(
        document_id, payload, revision=revision, action_id=action.id
    )
