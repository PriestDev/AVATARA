# Avatara — AI character calls
## Setup
In PowerShell from the repository root, copy `.env.example` to `.env.local`, configure it, then run:

```powershell
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm install
npx prisma migrate dev
npm run db:seed
npm run dev
```

Run `npm run typecheck` to validate TypeScript.
Set `APP_MODE=mock` to avoid external integrations. Mock AI output is labeled and never represents real conversion or animation.
## Environment
| Variable | Get it from | Needed for |
|---|---|---|
| DATABASE_URL | your MySQL host | everything |
| AUTH_SECRET, NEXTAUTH_URL | `openssl rand -base64 32`; app URL | sign-in |
| PAYSTACK_SECRET_KEY | Paystack dashboard secret key | Naira top-ups via Paystack |
| NOWPAYMENTS_API_KEY, NOWPAYMENTS_IPN_SECRET | NOWPayments account API key and generated IPN secret | crypto top-ups; `NEXTAUTH_URL` must be a publicly reachable HTTPS URL for IPN callbacks |
| SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM | your SMTP provider (optional) | transactional email; configured SMTP takes priority |
| GMAIL_USER, GMAIL_APP_PASSWORD | Gmail address and a Google App Password (fallback only when SMTP credentials are absent) | transactional email fallback |
| DID_API_KEY, DID_AGENT_ID | Existing optional D-ID call flow | legacy `/call` sessions only; not required by Studio |
| LIVEKIT_URL/API_KEY/API_SECRET | LiveKit Cloud project | mic room + token route |
| VOICE_PROVIDER, VOICE_PROVIDER_API_KEY | registered provider account and credentials | server-side provider adapter |
| AI_DEVICE, MODEL_DIR, MODEL_CACHE_DIR, AI_ENGINE_ENV, GPU_MEMORY_LIMIT | AI engine environment | optional GPU/model configuration; Colab-specific setup remains in the notebook |
| SEEDVC_REMOTE_URL, SEEDVC_REMOTE_TOKEN | temporary Kaggle Quick Tunnel URL and shared bearer secret | `ai-engine/.env` only; test-only file conversion |
| CLOUDFLARE_R2_* | R2 bucket + API token; set bucket CORS to allow PUT from your origin | uploads |
| WORKER_SECRET | any random string | media worker auth |
| AVATARA_APP_URL | Next.js origin reachable by the AI service | internal usage callbacks; server-to-server only |
Secrets are server-only; never use NEXT_PUBLIC_ for them.
## API
POST /api/register · POST /api/email/verification/confirm · POST /api/email/verification/resend · /api/auth/* · GET /api/me · GET,POST /api/characters · PATCH,DELETE /api/characters/:id · GET,POST /api/voices · DELETE /api/voices/:id · POST /api/uploads/sign · DELETE /api/assets/:id · GET,POST /api/sessions · POST /api/sessions/:id/end · POST /api/livekit/token · GET,POST /api/integrations (POST runs live tests) · GET /api/worker/sessions/:id (header x-worker-secret)

### Email verification

New password accounts must verify their email before signing in or using protected API features. The app stores only a SHA-256 hash of a random, single-use token; links expire after 24 hours. Open `/verify-email` to submit a resend request. Resend responses do not disclose whether an address has an account, and sends are rate-limited.

Configure all of `SMTP_HOST`, `SMTP_USER`, and `SMTP_PASSWORD` to use your SMTP server. `SMTP_PORT` defaults to 587 (port 465 uses TLS), and `SMTP_FROM` defaults to `SMTP_USER`. If those SMTP credentials are absent, the app uses Gmail only when both `GMAIL_USER` and `GMAIL_APP_PASSWORD` are configured. Create a Google App Password with 2-Step Verification enabled; do not use your regular Gmail password. A partially configured SMTP provider or a delivery failure is reported as an error and does not trigger a Gmail fallback. Keep all mail credentials server-side and out of `NEXT_PUBLIC_*`.

Apply the email verification migration with `npx prisma migrate dev` locally or `npx prisma migrate deploy` in production. Existing accounts are unverified after migration; they can request a verification email from `/verify-email`.

The email lifecycle E2E test uses a local fake SMTP sink and the configured development database; it creates and removes temporary test accounts and does not send external email:

```powershell
$env:RUN_EMAIL_VERIFICATION_E2E = "1"
npx tsx --test src/services/email-verification.e2e.test.ts
Remove-Item Env:RUN_EMAIL_VERIFICATION_E2E
```
## Existing optional call flow
The older `/call` route retains its D-ID/LiveKit integration. It is separate from the Studio modes below and is not required for image animation or the Python voice engine.
## AI Avatar Studio (/studio)
Browser output: portrait preview plus audio from the selected engine. The raw microphone is never sent to speakers. The current Python engine returns explicitly labeled simulated test audio and does not convert speech.

Voice provider setup: `/studio` uses the independent Python engine ticket flow documented below. The older `/api/voice/ticket` Resemble path remains separate. Direct provider credentials must remain server-side.

Studio modes:
- **Image Animation** uses a saved/uploaded portrait and camera. A compatible worker is optional but must accept the signaling contract below; without it, mock mode reports a static portrait, not animation.
- **Voice Changer** keeps the existing mic/WebSocket path and also offers temporary file conversion: upload a source recording, use the selected saved profile's R2 reference sample, and play the returned WAV. File conversion requires the separate Kaggle setup described in [SEEDVC_KAGGLE_TESTING.md](docs/SEEDVC_KAGGLE_TESTING.md); without it, the existing live engine remains mock-only.
- **Combined Avatar** starts both services with one persistent `AvatarSession` id and keeps their status independent. Service startup offset is measured, but frame-level lip synchronization is not implemented.

Portrait worker setup: configure `ANIMATION_PROVIDER`, `ANIMATION_WORKER_URL`, and server-only `ANIMATION_WORKER_TOKEN`. The worker must accept `POST /sessions` with `{ portraitUrl, characterId, studioSessionId, cameraOffer: { type: "offer", sdp } }`, then return `{ id, cameraAnswer: { type: "answer", sdp } }`; it receives the user's camera track via WebRTC and returns animated video on that peer connection. `DELETE /sessions/{id}` stops the worker session. Configure reachable ICE/TURN infrastructure as appropriate for the deployment. This is a worker contract, not a bundled model.

Voice samples can be selected from saved profiles, uploaded as audio, or recorded in the Studio. New samples are stored through the existing R2 flow and remain `PENDING`; the temporary file-conversion path uses the uploaded sample directly as the reference without changing enrollment status.

OBS: the browser cannot create system-wide virtual camera or virtual microphone devices. Capture the Studio window with OBS, enable OBS Virtual Camera for calling-app video, and use a virtual audio cable/OBS desktop bridge for converted microphone audio.
CONTACT_EMAIL (optional) shows an address on the landing page. Contact form stores rows in ContactInquiry.

## Independent Python AI voice engine

The Next.js App Router remains the application backend and source of truth for Auth.js users, Prisma/MySQL `Voice` profiles, upload ownership and studio sessions. The separate `ai-engine/` FastAPI service has no user database or login system. In this phase it only provides a clearly labeled mock stream that returns generated test tones; it does not perform voice conversion.

### Windows 11 local setup

1. Keep the existing Node.js setup and MySQL database running. Add the `AI_ENGINE_*` variables and `AVATARA_APP_URL` from `.env.example` to the root `.env.local`.
2. Generate two independent random values of at least 32 characters with `python -c "import secrets;print(secrets.token_urlsafe(32))"`. Use one as `AI_ENGINE_INTERNAL_TOKEN` in both root `.env.local` and `ai-engine/.env`; use the other as `AI_ENGINE_SESSION_SECRET` in both. These values are server-only. Do not prefix them with `NEXT_PUBLIC_`.
3. In PowerShell from the repository root:

   ```powershell
   py -m venv ai-engine\.venv
   .\ai-engine\.venv\Scripts\Activate.ps1
   python -m pip install -r ai-engine\requirements-dev.txt
   if (-not (Test-Path ai-engine\.env)) { Copy-Item ai-engine\.env.example ai-engine\.env }
   # Edit ai-engine\.env and use the same two secret values as .env.local.
   # Set AVATARA_APP_URL=http://127.0.0.1:3000 in both environments.
   python -m uvicorn app.main:app --app-dir ai-engine --env-file ai-engine\.env --host 127.0.0.1 --port 8000 --ws-max-size 25000 --ws-max-queue 1
   ```

4. In a separate PowerShell terminal from the repository root, start Next.js:

   ```powershell
   npm install
   npm run dev
   ```

   Set `AI_ENGINE_URL=http://127.0.0.1:8000` and `AI_ENGINE_PUBLIC_URL=ws://127.0.0.1:8000` for local browser streaming. The FastAPI allowed-origin default permits `http://localhost:3000` and `http://127.0.0.1:3000`; set `AI_ENGINE_ALLOWED_ORIGINS` when using another Next.js origin.

### Integration and authorization

- The signed-in Next.js route `POST /api/voice/engine-ticket` validates ownership of the active `AvatarSession` and chosen Prisma `Voice` profile, then registers only that profile's metadata with FastAPI using the server-only `AI_ENGINE_INTERNAL_TOKEN`.
- Next.js signs a one-use, 60-second HMAC session ticket scoped to user, voice profile and studio session. The browser receives that short-lived ticket and a public WebSocket URL; it never receives the internal service token or session-signing secret.
- Browser WebSockets offer `avatara.voice.v1` and `bearer.<short-lived-ticket>` subprotocols. FastAPI checks the signature, expiry, ticket replay, profile owner, active session, and allowed `Origin`. The token is not returned as the accepted WebSocket subprotocol.
- For deployment, keep `AI_ENGINE_URL` on a private service network where possible, use HTTPS for server-to-server traffic and WSS for browser streaming, and configure the exact web-app origins. The local HTTP/WS settings are development-only.
- The engine's profile cache is in-memory only. Prisma remains authoritative; Next.js re-registers the selected profile before each connection. Existing voice samples continue to upload to R2. FastAPI validates the supplied sample metadata but does not download, persist, prepare or train on sample audio in this mock phase.
- The service exposes `GET /health`, internal `POST /api/voices/enroll`, `GET /api/voices?owner_id=...`, `GET /api/voices/{voice_id}?owner_id=...`, `DELETE /api/voices/{voice_id}?owner_id=...`, and `WS /api/voice/stream`.
- Prisma records each Studio mode, per-service status, and usage wallet. Apply the pending MySQL migrations with `npx prisma migrate deploy` (or `npx prisma migrate dev` in development) before registering accounts or using the updated Studio endpoints.

### Usage wallet

New accounts receive 30 trial seconds in the same transaction that creates the account. Trial and purchased seconds share one wallet across Studio modes; usage consumes trial time first. `GET /api/usage` returns balances, the active billable session, and recent session history. The Prisma ledger records each grant and deduction.

Billing begins only when a non-simulated Python engine reports its first processing frame through authenticated `/api/internal/usage/*` callbacks. The engine sends server-to-server heartbeats every five seconds; Next.js uses database timestamps and wallet row locks, permits only one active billable session per account, and releases stale sessions after a 15-second heartbeat lease. The browser does not submit elapsed time or balances. Mock audio is not billed.

Studio time can be topped up in packs of 8 minutes ($5.99), 12 minutes ($9.99), 28 minutes ($29.99), and 60 minutes ($49.99). Paystack charges the Naira equivalent using the latest available USD/NGN rate from open.er-api.com; NOWPayments invoices are priced in USD. Configure the provider credentials above before enabling checkout. Set the Paystack webhook URL to `https://your-app.example/api/payments/paystack/webhook`; NOWPayments receives its IPN callback URL automatically when an invoice is created. Both providers are verified server-side, and a successful payment credits the wallet and ledger atomically.

The bundled engine is mock-only, therefore no current Studio mode performs billable real AI inference. Camera-driven animation workers must integrate the same internal usage callbacks before their processing can be billed.

### Streaming protocol

Client sends a JSON start message:

```json
{"type":"start","sample_rate":48000,"channels":1,"format":"pcm_s16le","chunk_ms":120}
```

Server responds with `{"type":"ready","provider":"mock","simulated":true,...}`. Each following binary frame is a 4-byte unsigned big-endian sequence number followed by mono PCM signed 16-bit little-endian samples. The server returns the same frame shape in-order, followed by a JSON `stats` message with processing time. It checks supported sample rates, exact chunk length, frame size and sequence order; the browser drops frames when its WebSocket send buffer is congested. Send `{"type":"stop"}` to end a stream. Disconnects release session state; a reconnect requires a newly issued ticket.

Mock output is a generated tone unrelated to the microphone input. The Studio labels it as simulated test audio and reports that it is not converted speech. No raw microphone audio is routed to local speakers.

### Tests and API docs

```powershell
.\ai-engine\.venv\Scripts\Activate.ps1
Set-Location ai-engine
python -m unittest discover -s tests -v
```

With the service running, interactive OpenAPI docs are at `http://127.0.0.1:8000/docs`; health can be checked at `http://127.0.0.1:8000/health`.

### Future model and cloud work

No model weights are bundled. The normal Python WebSocket implementation remains mock-only. A separate, opt-in temporary file bridge can proxy uploads to a user-managed Kaggle Seed-VC process; it uses Seed-VC's file inference entrypoint and is not included in the live streaming engine. The bridge has not been validated against a live Kaggle model or used for a successful conversion in this repository. Review Seed-VC's archived GPL-3.0 license and model-weight terms before use. [LivePortrait](https://github.com/KlingAIResearch/LivePortrait) is an image-animation candidate, but its standard inference pipeline is not a live webcam streaming server. Its repository notes that InsightFace model weights are for non-commercial research and must be replaced for commercial use.

The `VoiceEngine` interface and registry are the existing voice-model seam. Model loading/unloading, GPU resource scheduling, Lightning AI deployment, persistent model storage, R2 sample preparation, and real inference remain future work; no paid GPU resources are provisioned. The FastAPI service stays portable as a standalone ASGI app, but there is not yet a Lightning-specific deployment entrypoint or verified deployment runbook.
