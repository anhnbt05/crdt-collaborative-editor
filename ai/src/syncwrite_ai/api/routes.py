from fastapi import APIRouter

from ..actions.service import execute_action
from ..agent.schemas import ChatRequest, ChatResult, DraftRequest, DraftResult
from ..tools.executor import ToolExecutor
from .dependencies import (
    Authorized,
    Runtime,
    require_backend,
)

router = APIRouter()


@router.get("/health")
async def health(services: Runtime):
    return {
        "status": "ok",
        "backend_auth": "required" if services.settings.access_mode == "backend" else "disabled",
        "backend_checked": False,
    }


@router.post("/v1/chat", response_model=ChatResult)
async def chat(body: ChatRequest, auth: Authorized, services: Runtime) -> ChatResult:
    async with services.budget.reserve(auth.session.user_id):
        executor = (
            ToolExecutor(auth.backend, auth.session, services.actions, services.web_search)
            if auth.backend
            else None
        )
        return await services.agent.chat(body, executor)


@router.post("/v1/draft", response_model=DraftResult)
async def draft(body: DraftRequest, auth: Authorized, services: Runtime) -> DraftResult:
    async with services.budget.reserve(auth.session.user_id):
        return await services.drafting.draft(body, auth.backend)


@router.post("/v1/actions/{action_id}/confirm")
async def confirm(action_id: str, auth: Authorized, services: Runtime):
    backend = require_backend(auth)
    action = await services.actions.consume(action_id, auth.session.user_id)
    result = await execute_action(action, backend)
    return {"applied": True, "result": result, "model_calls": 0}


@router.delete("/v1/actions/{action_id}")
async def cancel(action_id: str, auth: Authorized, services: Runtime):
    require_backend(auth)
    await services.actions.consume(action_id, auth.session.user_id)
    return {"cancelled": True}
