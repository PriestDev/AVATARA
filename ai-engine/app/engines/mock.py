import math
import struct

from app.engines.base import VoiceEngine


class MockVoiceEngine:
    """Returns a generated test tone; it does not convert or replay microphone audio."""

    provider_id = "mock"
    simulated = True

    def __init__(self) -> None:
        self._phase: dict[str, float] = {}

    async def warmup(self) -> None:
        return None

    async def convert_chunk(
        self,
        *,
        session_id: str,
        voice_id: str,
        pcm_s16le: bytes,
        sample_rate: int,
    ) -> bytes:
        del voice_id
        sample_count = len(pcm_s16le) // 2
        phase = self._phase.get(session_id, 0.0)
        increment = 2.0 * math.pi * 220.0 / sample_rate
        samples = []
        for _ in range(sample_count):
            samples.append(round(math.sin(phase) * 1800))
            phase = (phase + increment) % (2.0 * math.pi)
        self._phase[session_id] = phase
        return struct.pack(f"<{sample_count}h", *samples)

    async def close_session(self, session_id: str) -> None:
        self._phase.pop(session_id, None)
