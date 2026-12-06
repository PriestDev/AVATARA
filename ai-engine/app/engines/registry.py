from app.config import settings
from app.engines.base import VoiceEngine
from app.engines.mock import MockVoiceEngine
from app.engines.seedvc_remote import SeedVCRemoteEngine


_mock_engine = MockVoiceEngine()
_seedvc_file_engine = SeedVCRemoteEngine()


def get_engine() -> VoiceEngine:
    if settings.mode == "mock":
        return _mock_engine
    raise RuntimeError(f"Voice engine mode {settings.mode!r} is not registered.")


def get_file_engine() -> SeedVCRemoteEngine:
    return _seedvc_file_engine
