import logging

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response

from app.core.security import require_internal_request
from app.engines.seedvc_remote import SeedVCRemoteError
from app.engines.registry import get_file_engine
from app.services.voice_manager import voice_manager

logger = logging.getLogger(__name__)
router = APIRouter(
    prefix="/api/voice",
    dependencies=[Depends(require_internal_request)],
)

MAX_AUDIO_BYTES = 20 * 1024 * 1024
ALLOWED_AUDIO_TYPES = frozenset({
    "audio/mpeg",
    "audio/wav",
    "audio/x-wav",
    "audio/mp4",
    "audio/webm",
    "audio/ogg",
})


async def _read_audio(file: UploadFile) -> bytes:
    mime_type = (file.content_type or "").split(";", 1)[0].strip().lower()
    if mime_type not in ALLOWED_AUDIO_TYPES:
        raise HTTPException(status_code=415, detail="Unsupported audio file type.")
    content = await file.read(MAX_AUDIO_BYTES + 1)
    if not content:
        raise HTTPException(status_code=400, detail="Audio file is empty.")
    if len(content) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="Audio file exceeds the 20 MB limit.")
    return content


@router.post("/convert")
async def convert_voice_file(
    voice_id: str = Form(min_length=1, max_length=191),
    owner_id: str = Form(min_length=1, max_length=191),
    source: UploadFile = File(),
    reference: UploadFile = File(),
) -> Response:
    voice = await voice_manager.get_for_owner(voice_id, owner_id)
    if not voice or voice.status == "FAILED":
        raise HTTPException(status_code=404, detail="Voice profile is unavailable.")

    source_data = await _read_audio(source)
    reference_data = await _read_audio(reference)
    try:
        output = await get_file_engine().convert_file(
            source=source_data,
            source_name=source.filename or "source-audio",
            source_type=(source.content_type or "audio/wav").split(";", 1)[0],
            reference=reference_data,
            reference_name=reference.filename or "reference-audio",
            reference_type=(reference.content_type or "audio/wav").split(";", 1)[0],
            voice_id=voice_id,
            owner_id=owner_id,
        )
    except SeedVCRemoteError as exc:
        logger.warning("Seed-VC conversion failed for voice_id=%s: %s", voice_id, exc)
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    return Response(
        content=output,
        media_type="audio/wav",
        headers={"Cache-Control": "no-store"},
    )
