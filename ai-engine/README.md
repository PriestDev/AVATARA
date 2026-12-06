# Avatara Python AI Engine

Independent FastAPI microservice for mock-first real-time voice streaming. Next.js/Auth.js/Prisma remain the application backend and system of record.

## Local Windows setup

From the repository root, create a Python virtual environment and install dependencies:

```powershell
py -m venv ai-engine\.venv
.\ai-engine\.venv\Scripts\Activate.ps1
python -m pip install -r ai-engine\requirements-dev.txt
if (-not (Test-Path ai-engine\.env)) { Copy-Item ai-engine\.env.example ai-engine\.env }
```

Set `AI_ENGINE_MODE=mock`, `AI_ENGINE_INTERNAL_TOKEN`, `AI_ENGINE_SESSION_SECRET`, `AI_ENGINE_ALLOWED_ORIGINS`, and `AVATARA_APP_URL` in `ai-engine\.env`. Use two independent secrets of at least 32 characters and put the same values in the root Next.js `.env.local`. Start the service:

```powershell
python -m uvicorn app.main:app --app-dir ai-engine --env-file ai-engine\.env --host 127.0.0.1 --port 8000 --ws-max-size 25000 --ws-max-queue 1
```

The Next.js environment also needs `AI_ENGINE_URL=http://127.0.0.1:8000`, `AI_ENGINE_PUBLIC_URL=ws://127.0.0.1:8000`, and `AI_ENGINE_MODE=mock`.

For temporary file-based Seed-VC tests, keep `SEEDVC_REMOTE_URL` and `SEEDVC_REMOTE_TOKEN` only in `ai-engine/.env`. They point the server-side file proxy at the authenticated Kaggle tunnel; do not copy them into Next.js or `NEXT_PUBLIC_*`.

## Endpoints

- `GET /health` — public process/mode check.
- `POST /api/voices/enroll` — internal bearer-authenticated metadata registration.
- `GET /api/voices?owner_id=...`, `GET /api/voices/{voice_id}?owner_id=...`, `DELETE /api/voices/{voice_id}?owner_id=...` — internal bearer-authenticated profile operations, always owner-scoped.
- `WS /api/voice/stream` — HMAC-ticket authentication via the `Sec-WebSocket-Protocol` header.
- `POST /api/voice/convert` — internal bearer-authenticated multipart proxy to the optional Kaggle Seed-VC service.

Voice metadata is cached in memory for the process lifetime. Prisma/MySQL is authoritative. The mock engine emits a generated tone, not transformed microphone speech. No model or GPU is required.

The audio protocol, authorization sequence, tests, and current limitations are documented in the repository [README](../README.md#independent-python-ai-voice-engine).

## Usage accounting

The browser connects directly to this service; media frames are not proxied through Next.js. For a future non-simulated engine, `UsageReporter` starts server-side billing on the first inference frame and sends five-second heartbeats to `AVATARA_APP_URL`. It uses the existing internal service token and never exposes it to the browser. The mock engine skips these callbacks and never consumes trial time. The Next.js wallet grants 30 seconds at account creation, but purchased time has no payment flow yet.

## Tests

```powershell
Set-Location ai-engine
python -m unittest discover -s tests -v
```

The WebSocket engine remains mock-only. The optional temporary file conversion adapter downloads the selected user's reference sample from R2 through Next.js, validates upload sizes/types, and proxies to the Kaggle Seed-VC API. It does not enroll/train voices or meter Studio usage. See [the temporary Kaggle guide](../docs/SEEDVC_KAGGLE_TESTING.md); no Kaggle inference or output playback has been verified from this repository.

## Portable GPU development

For isolated GPU testing, use `notebooks/avatara_gpu_development.ipynb`. The separate [Seed-VC Kaggle guide](../docs/SEEDVC_KAGGLE_TESTING.md) and `notebooks/seedvc_kaggle_api.py` provide the temporary authenticated file-based inference bridge; neither bundles model weights.

The engine accepts these provider-independent environment variables:

- `AI_DEVICE=auto|cpu|cuda`
- `MODEL_DIR`
- `MODEL_CACHE_DIR`
- `AI_ENGINE_ENV`
- `GPU_MEMORY_LIMIT` in MiB

Colab paths, repository clones and provider setup belong only in the notebook. Google Colab is not a production server or public inference host.
