import struct

from app.core.exceptions import AudioProtocolError
from app.schemas.audio import StreamStart

FRAME_HEADER = struct.Struct("!I")


def unpack_audio_frame(frame: bytes, expected_sequence: int, config: StreamStart) -> bytes:
    if len(frame) < FRAME_HEADER.size:
        raise AudioProtocolError("Audio frame header is incomplete.")
    if len(frame) > FRAME_HEADER.size + (config.sample_rate * config.chunk_ms // 1000) * 2:
        raise AudioProtocolError("Audio frame exceeds the configured chunk size.")
    (sequence,) = FRAME_HEADER.unpack_from(frame)
    if sequence != expected_sequence:
        raise AudioProtocolError("Audio frame sequence is out of order.")
    pcm = frame[FRAME_HEADER.size:]
    expected_bytes = config.sample_rate * config.chunk_ms // 1000 * 2
    if len(pcm) != expected_bytes:
        raise AudioProtocolError("Audio frame has an invalid PCM payload length.")
    return pcm


def pack_audio_frame(sequence: int, pcm: bytes) -> bytes:
    if not 0 <= sequence <= 0xFFFFFFFF:
        raise AudioProtocolError("Audio frame sequence is out of range.")
    if len(pcm) % 2:
        raise AudioProtocolError("PCM payload must contain complete 16-bit samples.")
    return FRAME_HEADER.pack(sequence) + pcm
