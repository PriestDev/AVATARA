# Avatara — AI character calls
## Setup
Copy `.env.example` to `.env.local` and fill in the values you need. Then run `npm install`, `npx prisma migrate deploy`, `npm run db:seed`, and `npm run dev`. Run `npm run typecheck` to check types.
Set `APP_MODE=mock` to exercise the development voice workflow without external provider credentials. Mock output is simulated; it does not perform voice conversion or portrait animation.
## Environment
| Variable | Get it from | Needed for |
|---|---|---|
| DATABASE_URL | your MySQL host | everything |
| AUTH_SECRET, NEXTAUTH_URL | `openssl rand -base64 32`; app URL | sign-in |
| DID_API_KEY, DID_AGENT_ID | D-ID Studio (v4 expressive avatar agent) | avatar sessions |
| LIVEKIT_URL/API_KEY/API_SECRET | LiveKit Cloud project | mic room + token route |
| VOICE_PROVIDER, VOICE_PROVIDER_API_KEY | registered provider account and credentials | server-side provider adapter |
| DEEPGRAM_API_KEY | Deepgram account | Nova-3 streaming transcription; the app issues short-lived browser tickets |
| CARTESIA_API_KEY | Cartesia account | voice cloning and Sonic streaming TTS; kept server-side |
| CARTESIA_TTS_MODEL | Cartesia-supported model identifier (optional; defaults to `sonic-3.6`) | streaming TTS model selection |
| CLOUDFLARE_R2_* | R2 bucket + API token; set bucket CORS to allow PUT from your origin | uploads |
| WORKER_SECRET | any random string | media worker auth |
| ANIMATION_WORKER_URL, ANIMATION_WORKER_TOKEN | your persistent animation worker | real-time portrait animation |
| ANIMATION_PROVIDER | configured animation provider name | provider selection |
Secrets are server-only; never use `NEXT_PUBLIC_` for them. Confirm that your Cartesia account supports the configured TTS model before enabling provider-backed synthesis.
## API
POST /api/register · /api/auth/* · GET /api/me · GET,POST /api/characters · PATCH,DELETE /api/characters/:id · GET,POST /api/voices · DELETE /api/voices/:id · POST /api/uploads/sign · DELETE /api/assets/:id · GET,POST /api/sessions · POST /api/sessions/:id/end · POST /api/livekit/token · GET,POST /api/integrations (POST runs live tests) · POST /api/deepgram/token · POST /api/voice/synthesize · POST /api/studio/animation · POST /api/studio/animation/audio · GET /api/worker/sessions/:id (header x-worker-secret)
## Required external worker (not Vercel)
D-ID echo sessions need a persistent backend participant: fetch the echo token from /api/worker/sessions/:id, join D-ID's LiveKit room with it, read the user's mic from the app's LiveKit room `session-<id>`, run it through a real-time voice converter, and stream pcm16/mp3/wav bytes on topic `did.audio-stream`. Minimum: one always-on Node/Python process (Fly, Railway, a VM). Blocked until a real-time voice-conversion provider is chosen.
## AI Avatar Studio (/studio)
Browser output: portrait preview plus provider-owned converted voice audio. The raw microphone is never sent to speakers. Mock mode explicitly generates simulated development audio and does not convert speech.

Voice provider setup: add a verified adapter in `src/services/voice.ts`, configure `VOICE_PROVIDER` and `VOICE_PROVIDER_API_KEY`, and keep direct provider credentials off the browser. `/api/voice/ticket` remains the server-issued ticket boundary. Existing Resemble Live VC support requires a Live VC server domain and API key in `RESEMBLE_BASE_URL` and `RESEMBLE_API_KEY`; Resemble Detect hosts are rejected. Basic-auth accounts require a proxy worker.

Portrait animation setup: implement or deploy a persistent GPU worker that accepts `POST /sessions` with `{ portraitUrl, characterId, studioSessionId }` and bearer `ANIMATION_WORKER_TOKEN`, then returns `{ id, videoStreamUrl }`. Configure `ANIMATION_PROVIDER`, `ANIMATION_WORKER_URL`, and `ANIMATION_WORKER_TOKEN`. The app refuses to report static images as animated and renders the worker stream only when a usable stream URL is supplied.

The Studio has independent Image Animation, Voice Cloning, and Combined Avatar modes. Voice Cloning uses Deepgram finalized transcript segments for Cartesia streaming synthesis; interim text is not sent to TTS. Private voice samples are stored in R2, and voice ownership/consent is required for clone creation. To use real provider-backed voice features, configure `DEEPGRAM_API_KEY` and `CARTESIA_API_KEY`, then verify provider access from Settings. For local schema updates use `npx prisma migrate dev`; for deployed environments use `npx prisma migrate deploy`. Provider flows require valid account credentials and have not been verified merely by running in mock mode.

Test voice: Studio → pick character → Start avatar → speak (wired headphones). Watch state, latency, buffer, underruns. Test OBS audio meter separately from video.

OBS: the browser cannot create system-wide virtual camera or virtual microphone devices. Capture the Studio window with OBS, enable OBS Virtual Camera for calling-app video, and use a virtual audio cable/OBS desktop bridge for converted microphone audio.
CONTACT_EMAIL (optional) shows an address on the landing page. Contact form stores rows in ContactInquiry.
