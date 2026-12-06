import os
import time
import unittest
import uuid
from unittest.mock import AsyncMock, patch

os.environ.setdefault("AI_ENGINE_MODE", "mock")
os.environ.setdefault("AI_ENGINE_INTERNAL_TOKEN", "test-internal-token-" + "x" * 24)
os.environ.setdefault("AI_ENGINE_SESSION_SECRET", "test-session-secret-" + "y" * 24)

from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.core.security import AUDIENCE, ISSUER, WEBSOCKET_PROTOCOL, issue_session_token
from app.main import app
from app.services.audio_processor import pack_audio_frame


class EngineApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)
        self.client.__enter__()
        self.owner_id = f"user-{uuid.uuid4()}"
        self.voice_id = f"voice-{uuid.uuid4()}"
        self.session_id = f"session-{uuid.uuid4()}"
        self.internal_headers = {
            "Authorization": f"Bearer {os.environ['AI_ENGINE_INTERNAL_TOKEN']}",
        }
        response = self.client.post(
            "/api/voices/enroll",
            headers=self.internal_headers,
            json={
                "voice_id": self.voice_id,
                "owner_id": self.owner_id,
                "name": "Test profile",
                "status": "PENDING",
            },
        )
        self.assertEqual(response.status_code, 201)

    def tearDown(self) -> None:
        self.client.__exit__(None, None, None)

    def _ticket(self, owner_id: str | None = None) -> str:
        now = int(time.time())
        return issue_session_token({
            "iss": ISSUER,
            "aud": AUDIENCE,
            "sub": owner_id or self.owner_id,
            "voice_id": self.voice_id,
            "session_id": self.session_id,
            "purpose": "voice-stream",
            "iat": now,
            "exp": now + 60,
            "jti": str(uuid.uuid4()),
        })

    def test_internal_voice_enrollment_requires_service_credential(self) -> None:
        response = self.client.post(
            "/api/voices/enroll",
            json={
                "voice_id": "untrusted",
                "owner_id": self.owner_id,
                "name": "No auth",
                "status": "PENDING",
            },
        )
        self.assertEqual(response.status_code, 401)

    def test_file_conversion_requires_service_credential(self) -> None:
        response = self.client.post(
            "/api/voice/convert",
            data={"voice_id": self.voice_id, "owner_id": self.owner_id},
            files={
                "source": ("source.wav", b"RIFF", "audio/wav"),
                "reference": ("reference.wav", b"RIFF", "audio/wav"),
            },
        )
        self.assertEqual(response.status_code, 401)

    def test_file_conversion_rejects_unsupported_audio_type(self) -> None:
        response = self.client.post(
            "/api/voice/convert",
            headers=self.internal_headers,
            data={"voice_id": self.voice_id, "owner_id": self.owner_id},
            files={
                "source": ("source.bin", b"not audio", "application/octet-stream"),
                "reference": ("reference.wav", b"RIFF", "audio/wav"),
            },
        )
        self.assertEqual(response.status_code, 415)

    @patch("app.routes.conversion.get_file_engine")
    def test_file_conversion_returns_remote_wav(self, convert_file: AsyncMock) -> None:
        wav = b"RIFF\x04\x00\x00\x00WAVE"
        engine = convert_file.return_value
        engine.convert_file = AsyncMock(return_value=wav)
        response = self.client.post(
            "/api/voice/convert",
            headers=self.internal_headers,
            data={"voice_id": self.voice_id, "owner_id": self.owner_id},
            files={
                "source": ("source.wav", wav, "audio/wav"),
                "reference": ("reference.wav", wav, "audio/wav"),
            },
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "audio/wav")
        self.assertEqual(response.content, wav)
        engine.convert_file.assert_awaited_once()

    def test_stream_returns_mock_audio_and_processing_stats(self) -> None:
        ticket = self._ticket()
        start = {
            "type": "start",
            "sample_rate": 48000,
            "channels": 1,
            "format": "pcm_s16le",
            "chunk_ms": 20,
        }
        raw_audio = b"\xff\x7f" * 960
        with self.client.websocket_connect(
            "/api/voice/stream",
            headers={"origin": "http://localhost:3000"},
            subprotocols=[WEBSOCKET_PROTOCOL, f"bearer.{ticket}"],
        ) as websocket:
            websocket.send_json(start)
            ready = websocket.receive_json()
            self.assertTrue(ready["simulated"])
            self.assertIn("not AI voice conversion", ready["message"])
            websocket.send_bytes(pack_audio_frame(0, raw_audio))
            output = websocket.receive_bytes()
            stats = websocket.receive_json()
            self.assertEqual(len(output), len(raw_audio) + 4)
            self.assertNotEqual(output[4:], raw_audio)
            self.assertEqual(stats["sequence"], 0)
            self.assertTrue(stats["simulated"])

    def test_stream_rejects_ticket_for_another_owner(self) -> None:
        ticket = self._ticket(owner_id="wrong-owner")
        with self.assertRaises(WebSocketDisconnect):
            with self.client.websocket_connect(
                "/api/voice/stream",
                headers={"origin": "http://localhost:3000"},
                subprotocols=[WEBSOCKET_PROTOCOL, f"bearer.{ticket}"],
            ):
                pass

    def test_enrollment_rejects_invalid_audio_metadata(self) -> None:
        response = self.client.post(
            "/api/voices/enroll",
            headers=self.internal_headers,
            json={
                "voice_id": f"bad-{uuid.uuid4()}",
                "owner_id": self.owner_id,
                "name": "Bad sample",
                "status": "PENDING",
                "sample_url": "https://storage.example/sample.wav",
                "mime_type": "application/octet-stream",
                "size_bytes": 100,
            },
        )
        self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()
