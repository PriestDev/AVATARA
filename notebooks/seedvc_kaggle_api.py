"""Temporary authenticated FastAPI wrapper around Seed-VC's official inference.py."""

import asyncio
import hmac
import logging
import os
import tempfile
from pathlib import Path
from types import SimpleNamespace
import librosa
import torch
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import Response

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger("seedvc-kaggle")

MAX_UPLOAD_BYTES = 20 * 1024 * 1024
MAX_SOURCE_SECONDS = 30
MAX_REFERENCE_SECONDS = 25
ALLOWED_TYPES = {
    "audio/mpeg": ".mp3",
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
    "audio/mp4": ".m4a",
    "audio/webm": ".webm",
    "audio/ogg": ".ogg",
}
SEEDVC_REPO = Path(os.getenv(
    "SEEDVC_REPO",
    "/kaggle/working/avatara-models/SeedVC",
)).resolve()

app = FastAPI(
    title="Temporary Seed-VC Inference",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)
_model_lock = asyncio.Lock()
_model_bundle = None
_inference_module = None


def _token() -> str:
    value = os.getenv("SEEDVC_API_TOKEN", "")
    if len(value) < 32:
        raise RuntimeError("SEEDVC_API_TOKEN must contain at least 32 characters.")
    return value


def _authorize(authorization: str | None = Header(default=None)):
    expected = _token()
    supplied = authorization or ""
    if not supplied.startswith("Bearer ") or not hmac.compare_digest(supplied[7:], expected):
        raise HTTPException(status_code=401, detail="Unauthorized")


def _inference_args():
    checkpoint = Path(os.getenv(
        "SEEDVC_CHECKPOINT",
        "/kaggle/working/avatara-models/SeedVC/checkpoints/DiT_uvit_tat_xlsr_ema.pth",
    ))
    config = Path(os.getenv(
        "SEEDVC_CONFIG",
        "/kaggle/working/avatara-models/SeedVC/configs/presets/config_dit_mel_seed_uvit_xlsr_tiny.yml",
    ))
    hift_checkpoint = Path(os.getenv(
        "SEEDVC_HIFT_CHECKPOINT",
        "/kaggle/working/avatara-models/SeedVC/checkpoints/hift.pt",
    ))
    campplus_checkpoint = Path(os.getenv(
        "SEEDVC_CAMPPLUS_CHECKPOINT",
        "/kaggle/working/avatara-models/SeedVC/campplus_cn_common.bin",
    ))
    required_paths = (checkpoint, config, hift_checkpoint, campplus_checkpoint)
    if any(not path.is_file() for path in required_paths):
        missing = [str(path) for path in required_paths if not path.is_file()]
        raise RuntimeError(f"Required Seed-VC model files are missing: {missing}")
    f0_value = os.getenv("SEEDVC_F0_CONDITION", "false").strip().lower()
    if f0_value not in {"0", "1", "false", "true", "no", "yes"}:
        raise RuntimeError("SEEDVC_F0_CONDITION must be a boolean value.")
    f0_condition = f0_value in {"1", "true", "yes"}
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA is unavailable; enable the Kaggle Tesla T4 before starting the API.")
    fp16 = True
    return SimpleNamespace(
        fp16=fp16,
        f0_condition=f0_condition,
        checkpoint=str(checkpoint),
        config=str(config),
        hift_checkpoint=str(hift_checkpoint),
        campplus_checkpoint=str(campplus_checkpoint),
        source="",
        target="",
        output="",
        diffusion_steps=int(os.getenv("SEEDVC_DIFFUSION_STEPS", "20")),
        length_adjust=1.0,
        inference_cfg_rate=float(os.getenv("SEEDVC_INFERENCE_CFG_RATE", "0.7")),
        auto_f0_adjust=False,
        semi_tone_shift=0,
    )


def initialize_seedvc(model_set):
    """Adapt and retain an already-loaded Seed-VC model tuple for inference.main."""
    global _model_bundle, _inference_module
    if _model_bundle is not None:
        return
    _token()

    seedvc_repo = SEEDVC_REPO
    inference_path = seedvc_repo / "inference.py"
    if not inference_path.is_file():
        raise RuntimeError(f"Seed-VC inference.py was not found at {inference_path}.")
    import sys

    if str(seedvc_repo) not in sys.path:
        sys.path.insert(0, str(seedvc_repo))
    import inference as seedvc_inference

    args = _inference_args()
    seedvc_inference.fp16 = args.fp16
    if isinstance(model_set, tuple) and len(model_set) == 6:
        if args.f0_condition:
            raise RuntimeError("The real-time-gui model tuple has no F0 extractor; set SEEDVC_F0_CONDITION=false.")
        # real-time-gui.load_models returns this six-item tuple; its f0_fn is absent.
        model, semantic_fn, vocoder_fn, campplus_model, to_mel, mel_fn_args = model_set
        model_set = (model, semantic_fn, None, vocoder_fn, campplus_model, to_mel, mel_fn_args)
    if not isinstance(model_set, tuple) or len(model_set) != 7:
        raise RuntimeError(
            "Expected the seven-item tuple from inference.load_models() or the six-item tuple "
            "from real-time-gui.load_models()."
        )
    model, semantic_fn, f0_fn, vocoder_fn, campplus_model, mel_fn, mel_fn_args = model_set
    if (
        not callable(getattr(model, "length_regulator", None))
        or not callable(getattr(getattr(model, "cfm", None), "inference", None))
        or not all(callable(item) for item in (semantic_fn, vocoder_fn, campplus_model, mel_fn))
        or not isinstance(mel_fn_args, dict)
        or not {"sampling_rate", "hop_size"}.issubset(mel_fn_args)
    ):
        raise RuntimeError(
            "The loaded Seed-VC components do not expose the interfaces used by inference.main."
        )
    if args.f0_condition and not callable(f0_fn):
        raise RuntimeError("The F0-conditioned config requires the loaded F0 extractor.")
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA is unavailable; this Kaggle test requires the loaded Tesla T4.")

    _model_bundle = model_set
    _inference_module = seedvc_inference
    # inference.main calls this loader; return the cached components rather than loading per request.
    seedvc_inference.load_models = lambda _args: _model_bundle
    logger.info(
        "Reusing loaded Seed-VC components: device=%s CUDA=%s GPU=%s checkpoint=%s config=%s HiFT=%s CAMPPlus=%s",
        seedvc_inference.device,
        torch.cuda.is_available(),
        torch.cuda.get_device_name(0),
        args.checkpoint,
        args.config,
        args.hift_checkpoint,
        args.campplus_checkpoint,
    )


async def _read_upload(upload: UploadFile) -> tuple[bytes, str, str]:
    mime_type = (upload.content_type or "").split(";", 1)[0].strip().lower()
    suffix = ALLOWED_TYPES.get(mime_type)
    if suffix is None:
        raise HTTPException(status_code=415, detail="Unsupported audio file type.")
    content = await upload.read(MAX_UPLOAD_BYTES + 1)
    if not content:
        raise HTTPException(status_code=400, detail="Audio file is empty.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Audio file exceeds the 20 MB limit.")
    return content, mime_type, suffix


def _convert(source_path: str, reference_path: str, output_dir: str) -> bytes:
    if _inference_module is None or _model_bundle is None:
        raise RuntimeError("Seed-VC has not been initialized.")
    source_duration = librosa.get_duration(path=source_path)
    reference_duration = librosa.get_duration(path=reference_path)
    if source_duration <= 0 or source_duration > MAX_SOURCE_SECONDS:
        raise ValueError(f"Source audio must be between 0 and {MAX_SOURCE_SECONDS} seconds.")
    if reference_duration <= 0 or reference_duration > MAX_REFERENCE_SECONDS:
        raise ValueError(f"Reference audio must be between 0 and {MAX_REFERENCE_SECONDS} seconds.")

    args = _inference_args()
    args.source = source_path
    args.target = reference_path
    args.output = output_dir
    logger.info(
        "Starting GPU inference: source_seconds=%.2f reference_seconds=%.2f CUDA=%s",
        source_duration,
        reference_duration,
        torch.cuda.is_available(),
    )
    _inference_module.main(args)
    outputs = list(Path(output_dir).glob("vc_*.wav"))
    if len(outputs) != 1:
        raise RuntimeError(f"Expected one generated WAV, found {len(outputs)}.")
    generated = outputs[0].read_bytes()
    if len(generated) < 12 or generated[:4] != b"RIFF" or generated[8:12] != b"WAVE":
        raise RuntimeError("Seed-VC produced an invalid WAV file.")
    logger.info("GPU inference succeeded: output_bytes=%d", len(generated))
    return generated


@app.get("/health", dependencies=[Depends(_authorize)])
async def health():
    return {
        "status": "ready" if _model_bundle is not None else "model_not_initialized",
        "cuda": torch.cuda.is_available(),
        "gpu": torch.cuda.get_device_name(0) if torch.cuda.is_available() else None,
    }


@app.post("/api/convert", dependencies=[Depends(_authorize)])
async def convert(
    source: UploadFile = File(),
    reference: UploadFile = File(),
    voice_id: str = Form(min_length=1, max_length=191),
    owner_id: str = Form(min_length=1, max_length=191),
):
    if _model_bundle is None:
        raise HTTPException(status_code=503, detail="Seed-VC model is not initialized.")
    source_data, _, source_suffix = await _read_upload(source)
    reference_data, _, reference_suffix = await _read_upload(reference)
    logger.info(
        "Kaggle received conversion: voice_id=%s source_bytes=%d reference_bytes=%d",
        voice_id,
        len(source_data),
        len(reference_data),
    )
    try:
        with tempfile.TemporaryDirectory(prefix="seedvc-") as workdir:
            source_path = Path(workdir) / f"source{source_suffix}"
            reference_path = Path(workdir) / f"reference{reference_suffix}"
            output_dir = Path(workdir) / "output"
            output_dir.mkdir()
            source_path.write_bytes(source_data)
            reference_path.write_bytes(reference_data)
            async with _model_lock:
                wav_data = await asyncio.to_thread(
                    _convert,
                    str(source_path),
                    str(reference_path),
                    str(output_dir),
                )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Seed-VC inference failed for voice_id=%s", voice_id)
        raise HTTPException(status_code=500, detail="Seed-VC inference failed.") from exc

    logger.info("Kaggle returned converted WAV: voice_id=%s bytes=%d", voice_id, len(wav_data))
    return Response(
        content=wav_data,
        media_type="audio/wav",
        headers={"Cache-Control": "no-store"},
    )
