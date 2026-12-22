import json
from contextlib import aclosing

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from pydantic import Field

from ..core.validation import StrictModel
from .attachments import decode_image
from .dependencies import Authorized, Runtime

router = APIRouter()


class SendMessage(StrictModel):
    content: str = Field(min_length=1, max_length=8000)
    document_id: str | None = Field(default=None, min_length=1, max_length=200)
    image: str | None = Field(default=None, repr=False)


@router.post("/v1/conversations", status_code=201)
async def create(auth: Authorized, services: Runtime):
    async with services.budget.reserve(auth.session.user_id):
        return await services.conversations.create(auth.session.user_id)


@router.get("/v1/conversations/{conversation_id}")
async def history(conversation_id: str, auth: Authorized, services: Runtime):
    return await services.conversations.get(auth.session.user_id, conversation_id, auth.backend)


@router.delete("/v1/conversations/{conversation_id}")
async def delete(conversation_id: str, auth: Authorized, services: Runtime):
    await services.history.delete(auth.session.user_id, conversation_id)
    return {"deleted": True}


@router.post("/v1/conversations/{conversation_id}/messages")
async def stream(conversation_id: str, body: SendMessage, auth: Authorized, services: Runtime):
    prepared = await services.conversations.prepare(
        auth.session,
        conversation_id,
        auth.backend,
        content=body.content,
        document_id=body.document_id,
        image=decode_image(body.image),
    )

    async def encode():
        async with aclosing(services.conversations.run(prepared)) as events:
            async for item in events:
                yield f"event: {item.kind}\ndata: {json.dumps(item.data, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        encode(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"}
    )
