import asyncio

from app.schemas.voice import VoiceRecord
from app.storage.base import VoiceMetadataStorage


class InMemoryVoiceMetadataStorage(VoiceMetadataStorage):
    """Volatile development adapter; Prisma remains the persistent source of truth."""

    def __init__(self) -> None:
        self._records: dict[tuple[str, str], VoiceRecord] = {}
        self._lock = asyncio.Lock()

    async def put(self, voice: VoiceRecord) -> None:
        async with self._lock:
            self._records[(voice.owner_id, voice.voice_id)] = voice

    async def get(self, voice_id: str, owner_id: str) -> VoiceRecord | None:
        async with self._lock:
            return self._records.get((owner_id, voice_id))

    async def list_for_owner(self, owner_id: str) -> list[VoiceRecord]:
        async with self._lock:
            return [record for (owner, _), record in self._records.items() if owner == owner_id]

    async def delete(self, voice_id: str, owner_id: str) -> bool:
        async with self._lock:
            return self._records.pop((owner_id, voice_id), None) is not None
