from app.config import settings
from app.engines.base import VoiceEngine
from app.engines.mock import MockVoiceEngine


_mock_engine = MockVoiceEngine()


def get_engine() -> VoiceEngine:
    if settings.mode == "mock":
        return _mock_engine
    raise RuntimeError(f"Voice engine mode {settings.mode!r} is not registered.")
