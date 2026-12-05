from fastapi import APIRouter

from app.config import settings

router = APIRouter()


@router.get("/health")
async def health() -> dict[str, object]:
    return {
        "status": "ok",
        "engine": settings.mode,
        "simulated": settings.mode == "mock",
        "message": "Mock engine emits a test tone; no voice conversion model is loaded.",
    }
