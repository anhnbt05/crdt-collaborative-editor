"""Composition root: choose adapters and wire their lifetimes; no business rules here."""

from contextlib import AsyncExitStack, asynccontextmanager

import httpx
from fastapi import FastAPI

from .actions.store import ActionStore
from .agent.contracts import LanguageModel
from .agent.drafting import DraftService
from .agent.service import DocumentAgent
from .agent.streaming import StreamingAgent
from .api.conversations import router as conversation_routes
from .api.dependencies import Services
from .api.embeddings import router as embedding_routes
from .api.errors import register_error_handlers
from .api.middleware import BodyLimit, ResponseHeaders
from .api.routes import router
from .api.sessions import router as session_routes
from .core.budget import RequestBudget
from .core.config import Settings
from .core.embeddings import EmbeddingProvider
from .core.web import WebSearch
from .integrations.backend import BackendClient
from .integrations.gemini import GeminiModel
from .integrations.gemini_embeddings import GeminiEmbeddings
from .integrations.memory_cache import MemoryCache
from .integrations.tavily import TavilySearch
from .memory.cache import Cache
from .memory.repository import ConversationRepository
from .memory.service import ConversationService
from .tools.registry import TOOLS


def create_app(
    settings: Settings | None = None,
    *,
    model: LanguageModel | None = None,
    backend_http: httpx.AsyncClient | None = None,
    web_search: WebSearch | None = None,
    embeddings: EmbeddingProvider | None = None,
) -> FastAPI:
    settings = settings or Settings()
    web_enabled = web_search is not None or (
        settings.web_search_enabled and bool(settings.tavily_api_key.get_secret_value())
    )
    model = model or GeminiModel(
        settings,
        tools=[tool.definition() for tool in TOOLS if tool.name != "search_web" or web_enabled],
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        async with AsyncExitStack() as resources:
            resources.push_async_callback(model.close)
            cache: Cache = MemoryCache(settings.history_capacity)
            if settings.history_store == "redis":
                from redis.asyncio import Redis

                from .integrations.redis_cache import RedisCache

                cache = RedisCache(
                    Redis.from_url(
                        settings.redis_url.get_secret_value(),
                        decode_responses=True,
                        socket_timeout=5,
                        socket_connect_timeout=5,
                    )
                )
            resources.push_async_callback(cache.close)
            if settings.history_store == "redis":
                await cache.get("syncwrite:health")
            client = backend_http
            if client is None:
                client = await resources.enter_async_context(
                    httpx.AsyncClient(
                        base_url=str(settings.backend_url),
                        timeout=10,
                        follow_redirects=False,
                        trust_env=False,
                        limits=httpx.Limits(max_connections=20),
                    )
                )
            actions, budget = ActionStore(), RequestBudget()
            embedding_provider = embeddings
            if (
                embedding_provider is None
                and settings.search_embedding_service_token.get_secret_value()
            ):
                embedding_provider = GeminiEmbeddings(settings)
            if embedding_provider is not None:
                resources.push_async_callback(embedding_provider.close)
            search = web_search
            if search is None and web_enabled:
                search_http = await resources.enter_async_context(
                    httpx.AsyncClient(
                        timeout=8,
                        follow_redirects=False,
                        trust_env=False,
                        limits=httpx.Limits(max_connections=4),
                    )
                )
                search = TavilySearch(search_http, settings.tavily_api_key)
            streaming = StreamingAgent(model, settings)
            history = ConversationRepository(
                cache,
                ttl=settings.history_ttl_seconds,
                max_messages=settings.history_max_messages,
                lease_seconds=settings.turn_timeout_seconds + 15,
            )
            app.state.services = Services(
                agent=DocumentAgent(streaming),
                drafting=DraftService(model),
                actions=actions,
                budget=budget,
                backend_for=lambda token: BackendClient(client, token),
                history=history,
                settings=settings,
                conversations=ConversationService(
                    history, streaming, actions, budget, settings, web_search=search
                ),
                web_search=search,
                embeddings=embedding_provider,
            )
            yield

    app = FastAPI(title="SyncWrite document agent", version="0.1.0", lifespan=lifespan)
    app.add_middleware(BodyLimit)
    app.add_middleware(ResponseHeaders)
    register_error_handlers(app)
    app.include_router(router)
    app.include_router(session_routes)
    app.include_router(conversation_routes)
    app.include_router(embedding_routes)
    return app
