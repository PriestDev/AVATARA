import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    mode: str
    internal_token: str
    session_secret: str
    allowed_origins: frozenset[str]
    max_chunk_ms: int

    @classmethod
    def from_env(cls) -> "Settings":
        origins = os.getenv(
            "AI_ENGINE_ALLOWED_ORIGINS",
            "http://localhost:3000,http://127.0.0.1:3000",
        )
        try:
            max_chunk_ms = int(os.getenv("AI_ENGINE_MAX_CHUNK_MS", "200"))
        except ValueError as exc:
            raise RuntimeError("AI_ENGINE_MAX_CHUNK_MS must be an integer.") from exc
        if not 20 <= max_chunk_ms <= 500:
            raise RuntimeError("AI_ENGINE_MAX_CHUNK_MS must be between 20 and 500.")
        return cls(
            mode=os.getenv("AI_ENGINE_MODE", "").lower(),
            internal_token=os.getenv("AI_ENGINE_INTERNAL_TOKEN", ""),
            session_secret=os.getenv("AI_ENGINE_SESSION_SECRET", ""),
            allowed_origins=frozenset(item.strip() for item in origins.split(",") if item.strip()),
            max_chunk_ms=max_chunk_ms,
        )

    def validate_startup(self) -> None:
        if self.mode != "mock":
            raise RuntimeError("Only AI_ENGINE_MODE=mock is implemented in this phase.")
        if len(self.internal_token) < 32:
            raise RuntimeError("AI_ENGINE_INTERNAL_TOKEN must contain at least 32 characters.")
        if len(self.session_secret) < 32:
            raise RuntimeError("AI_ENGINE_SESSION_SECRET must contain at least 32 characters.")


settings = Settings.from_env()
