from typing import Protocol


class VoiceEngine(Protocol):
    provider_id: str
    simulated: bool

    async def warmup(self) -> None: ...

    async def convert_chunk(
        self,
        *,
        session_id: str,
        voice_id: str,
        pcm_s16le: bytes,
        sample_rate: int,
    ) -> bytes: ...

    async def close_session(self, session_id: str) -> None: ...
