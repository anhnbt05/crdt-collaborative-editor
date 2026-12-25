from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from ..actions.store import ActionStore
from ..agent.drafting import DraftService
from ..agent.service import DocumentAgent
from ..core.budget import RequestBudget
from ..core.config import Settings
from ..core.documents import Session
from ..core.embeddings import EmbeddingProvider
from ..core.errors import ServiceError
from ..core.ports import DocumentGateway
from ..core.web import WebSearch
from ..memory.repository import ConversationRepository
from ..memory.service import ConversationService


@dataclass(frozen=True)
class Services:
    agent: DocumentAgent
    drafting: DraftService
    actions: ActionStore
    budget: RequestBudget
    backend_for: Callable[[str], DocumentGateway]
    history: ConversationRepository
    settings: Settings
    conversations: ConversationService
    web_search: WebSearch | None = None
    embeddings: EmbeddingProvider | None = None


@dataclass(frozen=True)
class AuthenticatedRequest:
    backend: DocumentGateway | None
    session: Session


def get_services(request: Request) -> Services:
    return request.app.state.services


bearer = HTTPBearer(auto_error=False)
Runtime = Annotated[Services, Depends(get_services)]
BearerCredential = Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]
LOCAL_SESSION_COOKIE = "syncwrite_ai_session"


async def authenticate(
    request: Request,
    services: Runtime,
    credential: BearerCredential,
) -> AuthenticatedRequest:
    if services.settings.access_mode == "local":
        validate_local_request(request, services.settings)
        owner = await services.history.local_owner(request.cookies.get(LOCAL_SESSION_COOKIE, ""))
        return AuthenticatedRequest(None, Session(user_id=owner))
    return await authenticate_backend(services, credential)


async def authenticate_backend(
    services: Services, credential: HTTPAuthorizationCredentials | None
) -> AuthenticatedRequest:
    if not credential or credential.scheme.lower() != "bearer":
        raise ServiceError("authentication_required", 401)
    if len(credential.credentials) > 8192:
        raise ServiceError("invalid_credential", 401)
    backend = services.backend_for(credential.credentials)
    return AuthenticatedRequest(backend, await backend.session())


Authorized = Annotated[AuthenticatedRequest, Depends(authenticate)]


def validate_local_request(request: Request, settings: Settings) -> None:
    if (
        not request.client
        or request.client.host not in {"127.0.0.1", "::1"}
        or request.url.hostname not in {"127.0.0.1", "localhost", "::1"}
    ):
        raise ServiceError("local_mode_requires_loopback", 403)
    origin = request.headers.get("origin")
    if origin and origin not in settings.local_origins:
        raise ServiceError("origin_not_allowed", 403)
    if request.method not in {"GET", "HEAD"} and request.headers.get("x-syncwrite-ai") != "1":
        raise ServiceError("local_request_header_required", 403)


def require_backend(auth: AuthenticatedRequest) -> DocumentGateway:
    if auth.backend is None:
        raise ServiceError("document_tools_require_backend_auth", 403)
    return auth.backend
