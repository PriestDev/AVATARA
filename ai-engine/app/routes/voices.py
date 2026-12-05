from fastapi import APIRouter, Depends, HTTPException, Query

from app.core.security import require_internal_request
from app.schemas.voice import VoiceEnrollment, VoiceRecord
from app.services.voice_manager import voice_manager

router = APIRouter(prefix="/api/voices", dependencies=[Depends(require_internal_request)])


@router.post("/enroll", status_code=201)
async def enroll_voice(voice: VoiceEnrollment) -> dict[str, object]:
    try:
        record = await voice_manager.enroll(voice)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {**record.model_dump(), "simulated": True}


@router.get("")
async def list_voices(owner_id: str = Query(min_length=1, max_length=191)) -> list[VoiceRecord]:
    return [voice.model_dump() for voice in await voice_manager.list_for_owner(owner_id)]


@router.get("/{voice_id}")
async def get_voice(
    voice_id: str,
    owner_id: str = Query(min_length=1, max_length=191),
) -> VoiceRecord:
    record = await voice_manager.get_for_owner(voice_id, owner_id)
    if not record:
        raise HTTPException(status_code=404, detail="Voice profile not found.")
    return record.model_dump()


@router.delete("/{voice_id}", status_code=204)
async def delete_voice(
    voice_id: str,
    owner_id: str = Query(min_length=1, max_length=191),
) -> None:
    if not await voice_manager.delete_for_owner(voice_id, owner_id):
        raise HTTPException(status_code=404, detail="Voice profile not found.")
