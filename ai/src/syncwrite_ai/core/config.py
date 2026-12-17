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
    backend_url: HttpUrl = HttpUrl("http://127.0.0.1:1234")
    max_model_calls: int = Field(default=3, ge=1, le=6)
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

    @field_validator("backend_url")
    @classmethod
    def validate_backend_url(cls, value: HttpUrl) -> HttpUrl:
        if value.username or value.password or value.query or value.fragment or value.path != "/":
            raise ValueError("BACKEND_URL must be an origin without credentials, query or path")
        if value.scheme != "https" and value.host not in {"localhost", "127.0.0.1", "[::1]"}:
            raise ValueError("Use HTTPS for a non-loopback backend")
        return value
