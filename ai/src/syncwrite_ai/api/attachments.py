"""Decode the browser's data URL at the HTTP boundary."""

from base64 import b64decode

from ..agent.contracts import ImageAttachment
from ..core.errors import ServiceError

MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_BASE64_BYTES = 4 * ((MAX_IMAGE_BYTES + 2) // 3)


def decode_image(value: str | None) -> ImageAttachment | None:
    if value is None:
        return None
    prefix, _, payload = value.partition(",")
    try:
        data = b64decode(payload, validate=True)
    except ValueError as error:
        raise ServiceError("invalid_image", 422) from error
    if len(data) > MAX_IMAGE_BYTES:
        raise ServiceError("body_too_large", 413)
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        mime = "image/png"
    elif data.startswith(b"\xff\xd8\xff"):
        mime = "image/jpeg"
    elif data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        mime = "image/webp"
    else:
        raise ServiceError("invalid_image", 422)
    if prefix != f"data:{mime};base64":
        raise ServiceError("invalid_image", 422)
    return ImageAttachment(mime, data)
