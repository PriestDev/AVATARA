from app.schemas.voice import VoiceEnrollment, VoiceRecord
from app.storage.memory import InMemoryVoiceMetadataStorage
from app.storage.base import VoiceMetadataStorage


class VoiceManager:
    def __init__(self, storage: VoiceMetadataStorage | None = None) -> None:
        self.storage = storage or InMemoryVoiceMetadataStorage()

    async def enroll(self, voice: VoiceEnrollment) -> VoiceRecord:
        voice.validate_sample_metadata()
        record = VoiceRecord(
            voice_id=voice.voice_id,
            owner_id=voice.owner_id,
            name=voice.name,
            status=voice.status,
            sample_url=voice.sample_url,
            mime_type=voice.mime_type,
            size_bytes=voice.size_bytes,
        )
        await self.storage.put(record)
        return record

    async def list_for_owner(self, owner_id: str) -> list[VoiceRecord]:
        return await self.storage.list_for_owner(owner_id)

    async def get_for_owner(self, voice_id: str, owner_id: str) -> VoiceRecord | None:
        return await self.storage.get(voice_id, owner_id)

    async def delete_for_owner(self, voice_id: str, owner_id: str) -> bool:
        return await self.storage.delete(voice_id, owner_id)


voice_manager = VoiceManager()
