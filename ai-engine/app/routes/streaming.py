import asyncio
import json
import logging
import time
import uuid

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import ValidationError

from app.config import settings
from app.core.exceptions import AudioProtocolError
from app.core.security import WEBSOCKET_PROTOCOL, verify_session_token, websocket_session_token
from app.engines.registry import get_engine
from app.schemas.audio import StreamStart
from app.services.audio_processor import pack_audio_frame, unpack_audio_frame
from app.services.session_manager import session_manager
from app.services.usage_client import UsageApiError, UsageReporter
from app.services.voice_manager import voice_manager

logger = logging.getLogger(__name__)
router = APIRouter()


async def _close(websocket: WebSocket, code: int, reason: str) -> None:
    try:
        await websocket.close(code=code, reason=reason)
    except RuntimeError:
        return


@router.websocket("/api/voice/stream")
async def voice_stream(websocket: WebSocket) -> None:
    origin = websocket.headers.get("origin")
    token = websocket_session_token(websocket)
    if not origin or origin not in settings.allowed_origins or not token:
        await _close(websocket, 4401, "Unauthorized")
        return
    try:
        claims = verify_session_token(token)
    except ValueError:
        await _close(websocket, 4401, "Invalid session credential")
        return
    if not await session_manager.consume_ticket(claims["jti"], claims["exp"]):
        await _close(websocket, 4401, "Session credential already used")
        return
    voice = await voice_manager.get_for_owner(claims["voice_id"], claims["sub"])
    if not voice or voice.status == "FAILED":
        await _close(websocket, 4404, "Voice profile unavailable")
        return
    if not await session_manager.attach(claims["session_id"]):
        await _close(websocket, 4409, "Session already connected")
        return

    await websocket.accept(subprotocol=WEBSOCKET_PROTOCOL)
    engine = get_engine()
    usage_reporter = None
    stop_requested = False
    try:
        raw_start = await asyncio.wait_for(websocket.receive_text(), timeout=5)
        start = StreamStart.model_validate_json(raw_start)
        start.validate_supported_rate()
        if start.chunk_ms > settings.max_chunk_ms:
            await websocket.send_json({"type": "error", "error": "chunk_too_large"})
            await _close(websocket, 4400, "Chunk size exceeds server limit")
            return
        await engine.warmup()
        await websocket.send_json({
            "type": "ready",
            "provider": engine.provider_id,
            "simulated": engine.simulated,
            "sample_rate": start.sample_rate,
            "chunk_ms": start.chunk_ms,
            "message": "Mock test audio; this is not AI voice conversion." if engine.simulated else "",
        })
        expected_sequence = 0
        while True:
            message = await websocket.receive()
            if message["type"] == "websocket.disconnect":
                break
            if message.get("text") is not None:
                try:
                    control = json.loads(message["text"])
                except json.JSONDecodeError:
                    await websocket.send_json({"type": "error", "error": "invalid_control_message"})
                    continue
                if control.get("type") == "stop":
                    stop_requested = True
                    break
                await websocket.send_json({"type": "error", "error": "unsupported_control_message"})
                continue
            frame = message.get("bytes")
            if frame is None:
                continue
            try:
                pcm = unpack_audio_frame(frame, expected_sequence, start)
            except AudioProtocolError as exc:
                await websocket.send_json({"type": "error", "error": "invalid_audio_frame", "message": str(exc)})
                await _close(websocket, 4400, "Invalid audio frame")
                return
            if not engine.simulated:
                try:
                    if usage_reporter is None:
                        usage_reporter = UsageReporter(
                            claims["session_id"],
                            "voice",
                            settings.internal_token,
                        )
                        await usage_reporter.start()
                    if not await usage_reporter.heartbeat_if_due():
                        await websocket.send_json({
                            "type": "error",
                            "error": "usage_inactive",
                            "message": "No processing time remains.",
                        })
                        await _close(websocket, 4403, "Usage authorization ended")
                        return
                except UsageApiError as exc:
                    await websocket.send_json({
                        "type": "error",
                        "error": "usage_not_authorized",
                        "message": str(exc),
                    })
                    await _close(websocket, 4403, "Usage authorization denied")
                    return
            started = time.perf_counter()
            converted = await engine.convert_chunk(
                session_id=claims["session_id"],
                voice_id=claims["voice_id"],
                pcm_s16le=pcm,
                sample_rate=start.sample_rate,
            )
            processing_ms = round((time.perf_counter() - started) * 1000, 2)
            await websocket.send_bytes(pack_audio_frame(expected_sequence, converted))
            await websocket.send_json({
                "type": "stats",
                "sequence": expected_sequence,
                "processing_ms": processing_ms,
                "simulated": engine.simulated,
            })
            expected_sequence = (expected_sequence + 1) & 0xFFFFFFFF
    except WebSocketDisconnect:
        pass
    except (ValidationError, ValueError, asyncio.TimeoutError) as exc:
        logger.info("Rejected invalid voice stream for session %s: %s", claims["session_id"], exc)
        await _close(websocket, 4400, "Invalid stream configuration")
    except Exception:
        logger.exception("Voice stream failed for session %s", claims["session_id"])
        await _close(websocket, 1011, "Voice stream failed")
    finally:
        if usage_reporter is not None:
            try:
                await usage_reporter.stop(
                    "COMPLETED" if stop_requested else "INTERRUPTED"
                )
            except Exception:
                logger.exception("Could not finalize usage for session %s", claims["session_id"])
            finally:
                await usage_reporter.close()
        await engine.close_session(claims["session_id"])
        await session_manager.detach(claims["session_id"])
