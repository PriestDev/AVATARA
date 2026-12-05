from typing import Literal

from pydantic import BaseModel, Field

SUPPORTED_SAMPLE_RATES = frozenset({16000, 24000, 44100, 48000})


class StreamStart(BaseModel):
    type: Literal["start"]
    sample_rate: int = Field(ge=16000, le=48000)
    channels: Literal[1]
    format: Literal["pcm_s16le"]
    chunk_ms: int = Field(ge=20, le=500)

    def validate_supported_rate(self) -> None:
        if self.sample_rate not in SUPPORTED_SAMPLE_RATES:
            raise ValueError("Unsupported sample rate.")
