# Avatara — AI character calls
## Setup
`cp .env.example .env.local` → fill values → `npm install` → `npx prisma migrate dev --name init` → `npm run db:seed` → `npm run dev` (then `npm run typecheck`).
Set `APP_MODE=mock` to run without external APIs (UI/DB only; never implies real conversion).
## Environment
| Variable | Get it from | Needed for |
|---|---|---|
| DATABASE_URL | your MySQL host | everything |
| AUTH_SECRET, NEXTAUTH_URL | `openssl rand -base64 32`; app URL | sign-in |
| DID_API_KEY, DID_AGENT_ID | D-ID Studio (v4 expressive avatar agent) | avatar sessions |
| LIVEKIT_URL/API_KEY/API_SECRET | LiveKit Cloud project | mic room + token route |
| VOICE_PROVIDER, VOICE_PROVIDER_API_KEY | registered provider account and credentials | server-side provider adapter |
| CLOUDFLARE_R2_* | R2 bucket + API token; set bucket CORS to allow PUT from your origin | uploads |
| WORKER_SECRET | any random string | media worker auth |
Secrets are server-only; never use NEXT_PUBLIC_ for them.
## API
POST /api/register · /api/auth/* · GET /api/me · GET,POST /api/characters · PATCH,DELETE /api/characters/:id · GET,POST /api/voices · DELETE /api/voices/:id · POST /api/uploads/sign · DELETE /api/assets/:id · GET,POST /api/sessions · POST /api/sessions/:id/end · POST /api/livekit/token · GET,POST /api/integrations (POST runs live tests) · GET /api/worker/sessions/:id (header x-worker-secret)
## Required external worker (not Vercel)
D-ID echo sessions need a persistent backend participant: fetch the echo token from /api/worker/sessions/:id, join D-ID's LiveKit room with it, read the user's mic from the app's LiveKit room `session-<id>`, run it through a real-time voice converter, and stream pcm16/mp3/wav bytes on topic `did.audio-stream`. Minimum: one always-on Node/Python process (Fly, Railway, a VM). Blocked until a real-time voice-conversion provider is chosen.
## AI Avatar Studio (/studio)
Browser output: portrait preview plus audio from the selected engine. The raw microphone is never sent to speakers. The current Python engine returns explicitly labeled simulated test audio and does not convert speech.

Voice provider setup: add a verified adapter in `src/services/voice.ts`, configure `VOICE_PROVIDER` and `VOICE_PROVIDER_API_KEY`, and keep direct provider credentials off the browser. The previous `/api/voice/ticket` Resemble path remains available, but `/studio` now uses the Python engine ticket flow documented below. Existing Resemble Live VC support requires a Live VC server domain and API key in `RESEMBLE_BASE_URL` and `RESEMBLE_API_KEY`; Resemble Detect hosts are rejected. Basic-auth accounts require a proxy worker.

Portrait animation setup: implement or deploy a persistent GPU worker that accepts `POST /sessions` with `{ portraitUrl, characterId, studioSessionId }` and bearer `ANIMATION_WORKER_TOKEN`, then returns `{ id, videoStreamUrl }`. Configure `ANIMATION_PROVIDER`, `ANIMATION_WORKER_URL`, and `ANIMATION_WORKER_TOKEN`. The app refuses to report static images as animated and renders the worker stream only when a usable stream URL is supplied.

Test voice: Studio → pick character → Start avatar → speak (wired headphones). Watch state, latency, buffer, underruns. Test OBS audio meter separately from video.

OBS: the browser cannot create system-wide virtual camera or virtual microphone devices. Capture the Studio window with OBS, enable OBS Virtual Camera for calling-app video, and use a virtual audio cable/OBS desktop bridge for converted microphone audio.
CONTACT_EMAIL (optional) shows an address on the landing page. Contact form stores rows in ContactInquiry.

## Independent Python AI voice engine

The Next.js App Router remains the application backend and source of truth for Auth.js users, Prisma/MySQL `Voice` profiles, upload ownership and studio sessions. The separate `ai-engine/` FastAPI service has no user database or login system. In this phase it only provides a clearly labeled mock stream that returns generated test tones; it does not perform voice conversion.

### Windows 11 local setup

1. Keep the existing Node.js setup and MySQL database running. Add the five `AI_ENGINE_*` variables from `.env.example` to the root `.env.local`.
2. Generate two independent random values of at least 32 characters with `python -c "import secrets;print(secrets.token_urlsafe(32))"`. Use one as `AI_ENGINE_INTERNAL_TOKEN` in both root `.env.local` and `ai-engine/.env`; use the other as `AI_ENGINE_SESSION_SECRET` in both. These values are server-only. Do not prefix them with `NEXT_PUBLIC_`.
3. In PowerShell from the repository root:

   ```powershell
   py -m venv ai-engine\.venv
   .\ai-engine\.venv\Scripts\Activate.ps1
   python -m pip install -r ai-engine\requirements-dev.txt
   if (-not (Test-Path ai-engine\.env)) { Copy-Item ai-engine\.env.example ai-engine\.env }
   # Edit ai-engine\.env and use the same two secret values as .env.local.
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

No model weights are installed or downloaded. Seed-VC, RVC and other model selection remains open pending a separate maintenance, dependency and commercial-license review. The `VoiceEngine` interface and registry are the model seam. Modal/RunPod deployment, durable session coordination, R2 sample fetching/preparation, real streaming inference and production observability still need implementation and approval; this service does not create GPU resources or incur cloud costs.
