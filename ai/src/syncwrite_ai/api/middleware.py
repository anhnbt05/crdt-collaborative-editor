import re

from fastapi.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from ..memory.models import MAX_IMAGE_BYTES


class BodyLimit:
    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        parts: list[Message] = []
        limit = 65536
        if scope["method"] == "POST" and re.fullmatch(
            r"/v1/conversations/[^/]+/messages/?", scope["path"]
        ):
            limit += 4 * ((MAX_IMAGE_BYTES + 2) // 3)
        size = 0
        while True:
            part = await receive()
            if part["type"] == "http.disconnect":
                return
            size += len(part.get("body", b""))
            if size > limit:
                response = JSONResponse({"error": "body_too_large"}, status_code=413)
                return await response(scope, receive, send)
            parts.append(part)
            if not part.get("more_body", False):
                break

        async def replay() -> Message:
            return parts.pop(0) if parts else await receive()

        return await self.app(scope, replay, send)


class ResponseHeaders:
    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        async def with_headers(message: Message):
            if message["type"] == "http.response.start":
                message = {
                    **message,
                    "headers": [
                        *message.get("headers", []),
                        (b"cache-control", b"no-store"),
                        (b"x-content-type-options", b"nosniff"),
                    ],
                }
            await send(message)

        await self.app(scope, receive, with_headers)
