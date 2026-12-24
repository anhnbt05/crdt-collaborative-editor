"""Establish identity and report capabilities without making model calls."""

from fastapi import APIRouter, Request, Response

from ..core.errors import ServiceError
from .dependencies import (
    LOCAL_SESSION_COOKIE,
    BearerCredential,
    Runtime,
    authenticate_backend,
    validate_local_request,
)

router = APIRouter()


@router.post("/v1/session")
async def session(
    request: Request, response: Response, services: Runtime, credential: BearerCredential
):
    settings = services.settings
    if settings.access_mode == "local":
        validate_local_request(request, settings)
        token = request.cookies.get(LOCAL_SESSION_COOKIE, "")
        try:
            await services.history.local_owner(token)
        except ServiceError as error:
            if error.code != "local_session_expired":
                raise
            async with services.budget.reserve("local-session-creation"):
                token = await services.history.create_local_session()
        response.set_cookie(
            LOCAL_SESSION_COOKIE,
            token,
            httponly=True,
            samesite="strict",
            secure=request.url.scheme == "https",
            path="/",
            max_age=settings.history_ttl_seconds,
        )
    else:
        await authenticate_backend(services, credential)
    return {
        "mode": settings.access_mode,
        "document_tools": settings.access_mode == "backend",
        "history_store": settings.history_store,
        "history_ttl_seconds": settings.history_ttl_seconds,
        "model_configured": bool(
            settings.gemini_api_key.get_secret_value() and settings.primary_models
        ),
        "model_name": ", ".join(settings.primary_models) or None,
        "model_routing": "round_robin" if settings.gemini_models else "single",
        "fallback_model": settings.gemini_fallback_model or None,
        "web_search": settings.access_mode == "backend" and services.web_search is not None,
    }
