"""Environment configuration, validated once at application startup."""

from pathlib import Path
from typing import Literal

from pydantic import Field, HttpUrl, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_source = Path(__file__).resolve().parents[2]
_env_file = _source.parent / ".env" if _source.name == "src" else Path(".env")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=_env_file, extra="ignore")

    gemini_api_key: SecretStr = SecretStr("")
    gemini_model: str = ""
    search_embedding_service_token: SecretStr = SecretStr("")
    search_embedding_model: str = Field(
        default="gemini-embedding-001", pattern=r"^[A-Za-z0-9._-]+$"
    )
    # JSON arrays in environment variables. Empty pool preserves single-model deployments.
    gemini_models: list[str] = Field(default_factory=list, max_length=5)
    gemini_fallback_model: str = ""
    web_search_enabled: bool = False
    tavily_api_key: SecretStr = SecretStr("")
    model_cooldown_seconds: float = Field(default=60, ge=1, le=3600)
    model_queue_seconds: float = Field(default=5, ge=0, le=15)
    backend_url: HttpUrl = HttpUrl("http://127.0.0.1:1234")
    max_model_calls: int = Field(default=6, ge=1, le=6)
    max_tool_calls: int = Field(default=6, ge=1, le=12)
    max_output_tokens: int = Field(default=2048, ge=128, le=8192)
    model_timeout_seconds: float = Field(default=30, ge=1, le=120)
    access_mode: Literal["backend", "local"] = "backend"
    history_store: Literal["memory", "redis"] = "memory"
    redis_url: SecretStr = SecretStr("redis://127.0.0.1:6379/0")
    history_ttl_seconds: int = Field(default=86400, ge=60, le=604800)
    history_max_messages: int = Field(default=20, ge=2, le=100)
    history_capacity: int = Field(default=512, ge=16, le=10000)
    turn_timeout_seconds: int = Field(default=90, ge=5, le=300)
    local_origins: list[str] = [
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:8001",
        "http://localhost:8001",
    ]

    @field_validator("search_embedding_service_token")
    @classmethod
    def validate_embedding_token(cls, value: SecretStr) -> SecretStr:
        token = value.get_secret_value()
        if token and (not 32 <= len(token) <= 256 or any(not 33 <= ord(c) <= 126 for c in token)):
            raise ValueError("Embedding service token requires 32–256 printable ASCII characters")
        return value

    @field_validator("gemini_models")
    @classmethod
    def validate_model_pool(cls, values: list[str]) -> list[str]:
        models = list(dict.fromkeys(value.strip() for value in values))
        if any(not model or "live" in model.lower() for model in models):
            raise ValueError("GEMINI_MODELS requires nonempty GenerateContent text model IDs")
        return models

    @field_validator("gemini_model", "gemini_fallback_model")
    @classmethod
    def validate_text_model(cls, value: str) -> str:
        value = value.strip()
        if "live" in value.lower():
            raise ValueError("Live models require a separate Live API adapter")
        return value

    @property
    def primary_models(self) -> list[str]:
        return self.gemini_models or ([self.gemini_model] if self.gemini_model else [])

    @field_validator("backend_url")
    @classmethod
    def validate_backend_url(cls, value: HttpUrl) -> HttpUrl:
        if value.username or value.password or value.query or value.fragment or value.path != "/":
            raise ValueError("BACKEND_URL must be an origin without credentials, query or path")
        if value.scheme != "https" and value.host not in {"localhost", "127.0.0.1", "[::1]"}:
            raise ValueError("Use HTTPS for a non-loopback backend")
        return value
