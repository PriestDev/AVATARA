import asyncio
import os
import unittest
from unittest.mock import patch

os.environ.setdefault("AI_ENGINE_MODE", "mock")
os.environ.setdefault("AI_ENGINE_INTERNAL_TOKEN", "test-internal-token-" + "x" * 24)
os.environ.setdefault("AI_ENGINE_SESSION_SECRET", "test-session-secret-" + "y" * 24)

from app.core.exceptions import AudioProtocolError
from app.core.security import AUDIENCE, ISSUER, issue_session_token, verify_session_token
from app.engines.mock import MockVoiceEngine
from app.schemas.audio import StreamStart
from app.services.audio_processor import pack_audio_frame, unpack_audio_frame
from app.services.session_manager import SessionManager
from app.services.usage_client import UsageReporter
from app.services.voice_manager import VoiceManager
from app.schemas.voice import VoiceEnrollment


def _claims(now: int = 1000) -> dict[str, object]:
    return {
        "iss": ISSUER,
        "aud": AUDIENCE,
        "sub": "user-1",
        "voice_id": "voice-1",
        "session_id": "session-1",
        "purpose": "voice-stream",
        "iat": now,
        "exp": now + 60,
        "jti": "ticket-1",
    }


class CoreTests(unittest.TestCase):
    def test_gpu_and_model_environment_defaults_are_portable(self) -> None:
        from app.config import Settings
        with patch.dict(os.environ, {
            "AI_DEVICE": "cuda",
            "MODEL_DIR": "/tmp/avatara-models",
            "MODEL_CACHE_DIR": "/tmp/avatara-cache",
            "AI_ENGINE_ENV": "gpu-development",
            "GPU_MEMORY_LIMIT": "4096",
        }, clear=False):
            config = Settings.from_env()
            self.assertEqual(config.ai_device, "cuda")
            self.assertEqual(config.model_dir, "/tmp/avatara-models")
            self.assertEqual(config.model_cache_dir, "/tmp/avatara-cache")
            self.assertEqual(config.ai_engine_env, "gpu-development")
            self.assertEqual(config.gpu_memory_limit, 4096)
    def test_usage_callback_requires_tls_outside_local_development(self) -> None:
        with patch.dict(os.environ, {"AVATARA_APP_URL": "http://billing.example.com"}):
            with self.assertRaises(RuntimeError):
                UsageReporter("session-1", "voice", "x" * 40)

        async def close_local_reporter() -> None:
            with patch.dict(os.environ, {"AVATARA_APP_URL": "http://127.0.0.1:3000"}):
                reporter = UsageReporter("session-1", "voice", "x" * 40)
                self.assertEqual(reporter.base_url, "http://127.0.0.1:3000")
                await reporter.close()

        asyncio.run(close_local_reporter())

    def test_session_token_signature_and_expiry(self) -> None:
        with patch.dict(os.environ, {"AI_ENGINE_SESSION_SECRET": "x" * 40}):
            from app.config import Settings
            with patch("app.core.security.settings", Settings.from_env()):
                token = issue_session_token(_claims())
                self.assertEqual(verify_session_token(token, now=1010)["sub"], "user-1")
                with self.assertRaises(ValueError):
                    verify_session_token(token + "bad", now=1010)
                with self.assertRaises(ValueError):
                    verify_session_token(token, now=1060)

    def test_audio_frames_validate_size_sequence_and_payload(self) -> None:
        config = StreamStart(type="start", sample_rate=48000, channels=1, format="pcm_s16le", chunk_ms=20)
        config.validate_supported_rate()
        pcm = b"\x00\x00" * 960
        self.assertEqual(unpack_audio_frame(pack_audio_frame(0, pcm), 0, config), pcm)
        with self.assertRaises(AudioProtocolError):
            unpack_audio_frame(pack_audio_frame(1, pcm), 0, config)
        with self.assertRaises(AudioProtocolError):
            unpack_audio_frame(pack_audio_frame(0, pcm[:-2]), 0, config)

    def test_mock_emits_test_tone_not_input_audio(self) -> None:
        engine = MockVoiceEngine()
        pcm = b"\xff\x7f" * 960
        output = asyncio.run(engine.convert_chunk(
            session_id="s1", voice_id="v1", pcm_s16le=pcm, sample_rate=48000
        ))
        self.assertEqual(len(output), len(pcm))
        self.assertNotEqual(output, pcm)

    def test_voice_registry_enforces_owner_and_session_ticket_is_one_time(self) -> None:
        async def exercise() -> None:
            voices = VoiceManager()
            record = await voices.enroll(VoiceEnrollment(
                voice_id="voice-1", owner_id="user-1", name="Test",
                status="PENDING",
            ))
            self.assertEqual(record.owner_id, "user-1")
            self.assertIsNone(await voices.get_for_owner("voice-1", "other-user"))
            await voices.enroll(VoiceEnrollment(
                voice_id="voice-1", owner_id="other-user", name="Other profile",
                status="PENDING",
            ))
            self.assertEqual((await voices.get_for_owner("voice-1", "other-user")).name, "Other profile")
            sessions = SessionManager()
            self.assertTrue(await sessions.consume_ticket("once", 9999999999))
            self.assertFalse(await sessions.consume_ticket("once", 9999999999))
            self.assertTrue(await sessions.attach("session-1"))
            self.assertFalse(await sessions.attach("session-1"))
            await sessions.detach("session-1")
            self.assertTrue(await sessions.attach("session-1"))

        asyncio.run(exercise())


if __name__ == "__main__":
    unittest.main()
