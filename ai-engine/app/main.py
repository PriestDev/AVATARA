import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.config import settings
from app.routes import conversion, health, streaming, voices

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings.validate_startup()
    yield


app = FastAPI(
    title="Avatara AI Engine",
    version="0.1.0",
    description="Independent mock-first voice streaming service.",
    lifespan=lifespan,
)
app.include_router(health.router)
app.include_router(voices.router)
app.include_router(streaming.router)
app.include_router(conversion.router)


@app.exception_handler(Exception)
async def unhandled_exception(_: Request, exc: Exception) -> JSONResponse:
    logger.error(
        "Unhandled AI engine request error",
        exc_info=(type(exc), exc, exc.__traceback__),
    )
    return JSONResponse(status_code=500, content={"detail": "Internal AI engine error."})
