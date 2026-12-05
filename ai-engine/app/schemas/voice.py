from typing import Literal

from pydantic import BaseModel, Field, HttpUrl, field_validator

ALLOWED_AUDIO_TYPES = frozenset(
    {"audio/mpeg", "audio/wav", "audio/x-wav", "audio/mp4", "audio/webm", "audio/ogg"}
)
MAX_SAMPLE_BYTES = 20 * 1024 * 1024


class VoiceEnrollment(BaseModel):
    voice_id: str = Field(min_length=1, max_length=191)
    owner_id: str = Field(min_length=1, max_length=191)
    name: str = Field(min_length=1, max_length=80)
    status: Literal["PENDING", "READY", "FAILED"]
    sample_url: HttpUrl | None = None
    mime_type: str | None = None
    size_bytes: int | None = Field(default=None, ge=1, le=MAX_SAMPLE_BYTES)

    @field_validator("mime_type")
    @classmethod
    def validate_mime_type(cls, value: str | None) -> str | None:
        if value is not None and value.split(";", 1)[0].strip().lower() not in ALLOWED_AUDIO_TYPES:
            raise ValueError("Unsupported audio sample MIME type.")
        return value

    def validate_sample_metadata(self) -> None:
        supplied = (self.sample_url is not None, self.mime_type is not None, self.size_bytes is not None)
        if any(supplied) and not all(supplied):
            raise ValueError("Sample URL, MIME type and size must be provided together.")


class VoiceRecord(BaseModel):
    voice_id: str
    owner_id: str
    name: str
    status: Literal["PENDING", "READY", "FAILED"]
    sample_url: HttpUrl | None = None
    mime_type: str | None = None
    size_bytes: int | None = None
