import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    mode: str
    internal_token: str
    session_secret: str
    allowed_origins: frozenset[str]
    max_chunk_ms: int
    ai_device: str
    model_dir: str
    model_cache_dir: str
    ai_engine_env: str
    gpu_memory_limit: int | None
    seedvc_remote_url: str
    seedvc_remote_token: str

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
        gpu_memory_limit_raw = os.getenv("GPU_MEMORY_LIMIT", "").strip()
        gpu_memory_limit: int | None = None
        if gpu_memory_limit_raw:
            try:
                gpu_memory_limit = int(gpu_memory_limit_raw)
            except ValueError as exc:
                raise RuntimeError("GPU_MEMORY_LIMIT must be an integer number of MiB.") from exc
            if gpu_memory_limit <= 0:
                raise RuntimeError("GPU_MEMORY_LIMIT must be greater than zero.")
        if not 20 <= max_chunk_ms <= 500:
            raise RuntimeError("AI_ENGINE_MAX_CHUNK_MS must be between 20 and 500.")
        return cls(
            mode=os.getenv("AI_ENGINE_MODE", "").lower(),
            internal_token=os.getenv("AI_ENGINE_INTERNAL_TOKEN", ""),
            session_secret=os.getenv("AI_ENGINE_SESSION_SECRET", ""),
            allowed_origins=frozenset(item.strip() for item in origins.split(",") if item.strip()),
            max_chunk_ms=max_chunk_ms,
            ai_device=os.getenv("AI_DEVICE", "auto").lower(),
            model_dir=os.getenv("MODEL_DIR", "./models"),
            model_cache_dir=os.getenv("MODEL_CACHE_DIR", "./.model-cache"),
            ai_engine_env=os.getenv("AI_ENGINE_ENV", "development").lower(),
            gpu_memory_limit=gpu_memory_limit,
            seedvc_remote_url=os.getenv("SEEDVC_REMOTE_URL", "").rstrip("/"),
            seedvc_remote_token=os.getenv("SEEDVC_REMOTE_TOKEN", ""),
        )

    def validate_startup(self) -> None:
        if self.mode != "mock":
            raise RuntimeError("Only AI_ENGINE_MODE=mock is implemented in this phase.")
        if len(self.internal_token) < 32:
            raise RuntimeError("AI_ENGINE_INTERNAL_TOKEN must contain at least 32 characters.")
        if len(self.session_secret) < 32:
            raise RuntimeError("AI_ENGINE_SESSION_SECRET must contain at least 32 characters.")
        if self.seedvc_remote_url or self.seedvc_remote_token:
            if not self.seedvc_remote_url or len(self.seedvc_remote_token) < 32:
                raise RuntimeError(
                    "SEEDVC_REMOTE_URL and a SEEDVC_REMOTE_TOKEN of at least 32 characters are both required."
                )


settings = Settings.from_env()
