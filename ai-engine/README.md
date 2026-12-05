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

Set `AI_ENGINE_MODE=mock`, `AI_ENGINE_INTERNAL_TOKEN`, `AI_ENGINE_SESSION_SECRET`, and `AI_ENGINE_ALLOWED_ORIGINS` in `ai-engine\.env`. Use two independent secrets of at least 32 characters and put the same values in the root Next.js `.env.local`. Start the service:

```powershell
python -m uvicorn app.main:app --app-dir ai-engine --env-file ai-engine\.env --host 127.0.0.1 --port 8000 --ws-max-size 25000 --ws-max-queue 1
```

The Next.js environment also needs `AI_ENGINE_URL=http://127.0.0.1:8000`, `AI_ENGINE_PUBLIC_URL=ws://127.0.0.1:8000`, and `AI_ENGINE_MODE=mock`.

## Endpoints

- `GET /health` — public process/mode check.
- `POST /api/voices/enroll` — internal bearer-authenticated metadata registration.
- `GET /api/voices?owner_id=...`, `GET /api/voices/{voice_id}?owner_id=...`, `DELETE /api/voices/{voice_id}?owner_id=...` — internal bearer-authenticated profile operations, always owner-scoped.
- `WS /api/voice/stream` — HMAC-ticket authentication via the `Sec-WebSocket-Protocol` header.

Voice metadata is cached in memory for the process lifetime. Prisma/MySQL is authoritative. The mock engine emits a generated tone, not transformed microphone speech. No model or GPU is required.

The audio protocol, authorization sequence, tests, and current limitations are documented in the repository [README](../README.md#independent-python-ai-voice-engine).

## Tests

```powershell
Set-Location ai-engine
python -m unittest discover -s tests -v
```

Model selection, R2 sample download/preparation, real inference, distributed session state, and Modal/RunPod deployment remain future work. No GPU resources are provisioned by this service.
