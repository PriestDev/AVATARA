# Temporary Seed-VC testing with Kaggle

This is a temporary file-conversion test path, not a production deployment. The existing Studio WebSocket remains unchanged and continues to use the current Python engine. The file path is:

`Studio → authenticated Next.js route → authenticated local FastAPI → authenticated Cloudflare Quick Tunnel → Kaggle Seed-VC`

The browser never receives the local-engine token, Kaggle token, or remote endpoint. Kaggle has no inbound IP requirement; `cloudflared` opens an outbound tunnel. The tunnel URL is public and temporary, but both Kaggle endpoints require a 32+ character bearer token and the Kaggle API disables its unauthenticated documentation routes.

## Existing architecture and changed files

- `ai-engine/app/engines/base.py` defines the unchanged `VoiceEngine` streaming interface; `registry.py` registers the mock WebSocket engine.
- `ai-engine/app/main.py`, `routes/streaming.py`, `core/security.py`, and `services/voice_manager.py` implement FastAPI, signed WebSocket tickets, and internal bearer-authenticated profile metadata.
- `src/app/api/voice/engine-ticket/route.ts` authenticates the user and checks session/profile ownership for streaming. `/api/voices` and `/api/uploads/sign` preserve the existing voice-profile/R2 flow.
- `src/app/studio/page.tsx` is Studio’s existing voice UI. It now also accepts a source recording and plays the generated WAV.
- Added `ai-engine/app/engines/seedvc_remote.py` and `routes/conversion.py` for internal-authenticated file proxying. No changes were made to the `VoiceEngine` protocol or existing WebSocket behavior.
- Added `src/app/api/voice/convert/route.ts` for signed-in-user checks, owned-profile/reference-audio validation, rate limiting, and the server-side proxy.
- `src/services/r2.ts` reads the selected user-owned sample from the existing R2 bucket; `src/lib/ai-engine.ts` proxies files using the server-only internal token.
- `notebooks/seedvc_kaggle_api.py` wraps the official Seed-VC `inference.py` and caches its loaded model tuple.

## Kaggle notebook cells

Use the existing Kaggle notebook where Seed-VC is loaded. The code repository and model files are already at `/kaggle/working/avatara-models/SeedVC`; the cells below reuse that directory and the in-memory model tuple. Do not clone a second Seed-VC repository or reinstall/upgrade PyTorch/CUDA. Upload `notebooks/seedvc_kaggle_api.py` to `/kaggle/working/seedvc_kaggle_api.py`.

### Cell 1 — configure source, model files, and token

Create a Kaggle Notebook Secret named `SEEDVC_API_TOKEN` containing the same random value configured as `SEEDVC_REMOTE_TOKEN` in `ai-engine/.env`. Generate a random value locally with:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(32))"
```

Then run:

```python
import os
import pathlib
import sys

SEEDVC_REPO = pathlib.Path("/kaggle/working/avatara-models/SeedVC").resolve()
SEEDVC_CHECKPOINT = pathlib.Path(
    "/kaggle/working/avatara-models/SeedVC/checkpoints/DiT_uvit_tat_xlsr_ema.pth"
)
SEEDVC_CONFIG = pathlib.Path(
    "/kaggle/working/avatara-models/SeedVC/configs/presets/config_dit_mel_seed_uvit_xlsr_tiny.yml"
)
SEEDVC_HIFT_CHECKPOINT = pathlib.Path(
    "/kaggle/working/avatara-models/SeedVC/checkpoints/hift.pt"
)
SEEDVC_CAMPPLUS_CHECKPOINT = pathlib.Path(
    "/kaggle/working/avatara-models/SeedVC/campplus_cn_common.bin"
)

assert (SEEDVC_REPO / "inference.py").is_file(), f"Missing inference.py under {SEEDVC_REPO}"
for path in (SEEDVC_CHECKPOINT, SEEDVC_CONFIG, SEEDVC_HIFT_CHECKPOINT, SEEDVC_CAMPPLUS_CHECKPOINT):
    assert path.is_file(), f"Missing expected Seed-VC file: {path}"

os.environ["SEEDVC_REPO"] = str(SEEDVC_REPO)
os.environ["SEEDVC_CHECKPOINT"] = str(SEEDVC_CHECKPOINT)
os.environ["SEEDVC_CONFIG"] = str(SEEDVC_CONFIG)
os.environ["SEEDVC_HIFT_CHECKPOINT"] = str(SEEDVC_HIFT_CHECKPOINT)
os.environ["SEEDVC_CAMPPLUS_CHECKPOINT"] = str(SEEDVC_CAMPPLUS_CHECKPOINT)
os.environ["SEEDVC_F0_CONDITION"] = "false"  # xlsr_tiny uses the non-F0 inference path
os.environ["SEEDVC_DIFFUSION_STEPS"] = "20"
os.environ["SEEDVC_INFERENCE_CFG_RATE"] = "0.7"

from kaggle_secrets import UserSecretsClient
os.environ["SEEDVC_API_TOKEN"] = UserSecretsClient().get_secret("SEEDVC_API_TOKEN")

os.chdir(SEEDVC_REPO)
sys.path.insert(0, str(SEEDVC_REPO))
sys.path.insert(0, "/kaggle/working")
import torch
import torchaudio
import librosa
import yaml
assert torch.cuda.is_available(), "Enable the Kaggle Tesla T4 GPU before continuing."
print("PyTorch", torch.__version__, "CUDA", torch.version.cuda, "GPU", torch.cuda.get_device_name(0))

# Preserve the tuple returned by the existing loader; replace "model_set" only if its name differs.
SEEDVC_MODEL_SET = globals().get("model_set")
if not isinstance(SEEDVC_MODEL_SET, tuple):
    raise RuntimeError(
        "Expose the already-loaded real-time-gui.load_models(args) or inference.load_models(args) "
        "tuple as model_set/SEEDVC_MODEL_SET. Do not reload the model."
    )
```

The loader contracts were checked against Seed-VC's current [`inference.py`](https://github.com/Plachtaa/seed-vc/blob/main/inference.py) and [`real-time-gui.py`](https://github.com/Plachtaa/seed-vc/blob/main/real-time-gui.py): `inference.load_models` returns `(model, semantic_fn, f0_fn, vocoder_fn, campplus_model, to_mel, mel_fn_args)`; `real-time-gui.load_models` returns `(model, semantic_fn, vocoder_fn, campplus_model, to_mel, mel_fn_args)`. Its `custom_infer` calls `model.length_regulator` and `model.cfm.inference`, as does `inference.main`. The wrapper adapts the GUI's six-item tuple only for the non-F0 checkpoint, and checks those exact callables plus `sampling_rate`/`hop_size` before accepting it. It rejects incompatible tuples rather than guessing. The API reuses the already-loaded tuple and never calls the model loader.

The current upstream loaders use their Hugging Face helper for CAMPPlus and HiFT rather than accepting local paths for those two files. For that reason this wrapper intentionally requires the in-memory tuple from the successful existing load and never calls either loader. It asserts the supplied checkpoint/config/CAMPPlus/HiFT files exist, but that filesystem check alone cannot prove which paths produced the in-memory objects; retain the tuple from the Kaggle cell that loaded the supplied files.

The upstream Seed-VC [`requirements.txt`](https://github.com/Plachtaa/seed-vc/blob/main/requirements.txt) includes nightly CUDA packages as well as `torch==2.4.0`; do not install that file into this already-working Kaggle kernel. If FastAPI, Uvicorn, or multipart support is missing, install only those API packages (not torch/torchaudio):

```python
import importlib.util
import subprocess
import sys

if importlib.util.find_spec("fastapi") is None or importlib.util.find_spec("uvicorn") is None:
    subprocess.run([sys.executable, "-m", "pip", "install", "fastapi", "uvicorn", "python-multipart"], check=True)
elif importlib.util.find_spec("multipart") is None:
    subprocess.run([sys.executable, "-m", "pip", "install", "python-multipart"], check=True)
```

### Cell 2 — initialize once and start the authenticated API

```python
import threading
import time
import urllib.request

import uvicorn
from seedvc_kaggle_api import app, initialize_seedvc

initialize_seedvc(SEEDVC_MODEL_SET)

api_server = uvicorn.Server(
    uvicorn.Config(app, host="127.0.0.1", port=8001, log_level="info")
)
api_thread = threading.Thread(target=api_server.run, daemon=True)
api_thread.start()

for _ in range(60):
    if api_server.started:
        break
    time.sleep(1)
if not api_server.started:
    raise RuntimeError("Seed-VC API did not start.")

health = urllib.request.Request(
    "http://127.0.0.1:8001/health",
    headers={"Authorization": f"Bearer {os.environ['SEEDVC_API_TOKEN']}"},
)
health_result = urllib.request.urlopen(health, timeout=10).read().decode()
print(health_result)
```

The API accepts MP3, WAV, M4A, WebM, and OGG, with a 20 MB limit per file, 30 seconds maximum source, and 25 seconds maximum reference. It requires the already available CUDA device and returns `audio/wav`. Kaggle logs report accepted requests, CUDA/GPU, inference success/failure, and output size. Temporary input/output files are removed after each request.

### Cell 3 — require one real conversion before tunneling

This uses Seed-VC's bundled example recordings and sends them through the authenticated HTTP API. Do not start the Avatara proxy until this cell succeeds.

```python
import pathlib
import requests

source_path = SEEDVC_REPO / "examples/source/source_s1.wav"
reference_path = SEEDVC_REPO / "examples/reference/s1p1.wav"
assert source_path.is_file(), f"Missing source test audio: {source_path}"
assert reference_path.is_file(), f"Missing reference test audio: {reference_path}"

with source_path.open("rb") as source_file, reference_path.open("rb") as reference_file:
    response = requests.post(
        "http://127.0.0.1:8001/api/convert",
        headers={"Authorization": f"Bearer {os.environ['SEEDVC_API_TOKEN']}"},
        data={"voice_id": "kaggle-smoke-test", "owner_id": "kaggle-smoke-test"},
        files={
            "source": (source_path.name, source_file, "audio/wav"),
            "reference": (reference_path.name, reference_file, "audio/wav"),
        },
        timeout=300,
    )
response.raise_for_status()
assert response.headers.get("content-type", "").startswith("audio/wav")
assert response.content[:4] == b"RIFF" and response.content[8:12] == b"WAVE"
smoke_output = pathlib.Path("/kaggle/working/seedvc-smoke-output.wav")
smoke_output.write_bytes(response.content)
print({
    "conversion": "PASSED",
    "cuda": torch.cuda.is_available(),
    "gpu": torch.cuda.get_device_name(0),
    "output": str(smoke_output),
    "bytes": len(response.content),
})
```

Only after this output says `PASSED` should you continue to the tunnel cell.

### Cell 4 — start the outbound Cloudflare Quick Tunnel

This needs Kaggle Internet access. The temporary `trycloudflare.com` URL changes when the tunnel restarts.

```python
import os
import pathlib
import re
import subprocess
import time
import urllib.request

cloudflared = pathlib.Path("/kaggle/working/cloudflared")
if not cloudflared.exists():
    urllib.request.urlretrieve(
        "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64",
        cloudflared,
    )
    cloudflared.chmod(0o755)

tunnel_log = open("/kaggle/working/cloudflared.log", "w")
tunnel_process = subprocess.Popen(
    [str(cloudflared), "tunnel", "--url", "http://127.0.0.1:8001", "--no-autoupdate"],
    stdout=tunnel_log,
    stderr=subprocess.STDOUT,
)

tunnel_url = None
for _ in range(90):
    text = pathlib.Path("/kaggle/working/cloudflared.log").read_text(errors="replace")
    match = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", text)
    if match:
        tunnel_url = match.group(0)
        break
    if tunnel_process.poll() is not None:
        raise RuntimeError("cloudflared exited; inspect /kaggle/working/cloudflared.log")
    time.sleep(1)
if not tunnel_url:
    raise RuntimeError("No Quick Tunnel URL appeared; inspect /kaggle/working/cloudflared.log")
print("Set SEEDVC_REMOTE_URL to:", tunnel_url)
print("The URL is temporary. Keep this notebook session and tunnel running during the test.")
```

The Kaggle service is reachable through a public hostname, but `/health` and `/api/convert` both require the bearer token; Swagger/OpenAPI endpoints are disabled. Keep the token secret and stop the tunnel when testing ends.

## Local environment and start

Use the same random bearer value in Kaggle's `SEEDVC_API_TOKEN` secret and `ai-engine/.env` as `SEEDVC_REMOTE_TOKEN`:

```dotenv
# root .env.local — values used by Next.js; keep tokens server-only
AI_ENGINE_URL=http://127.0.0.1:8000
AI_ENGINE_PUBLIC_URL=ws://127.0.0.1:8000
AI_ENGINE_MODE=mock
AI_ENGINE_INTERNAL_TOKEN=<shared-local-Next-to-AI-engine-secret-at-least-32-chars>
AI_ENGINE_SESSION_SECRET=<different-shared-Next-to-AI-engine-secret-at-least-32-chars>

# ai-engine/.env — match the two shared local secrets above, then add:
AI_ENGINE_MODE=mock
AI_ENGINE_INTERNAL_TOKEN=<same-value-as-root-AI_ENGINE_INTERNAL_TOKEN>
AI_ENGINE_SESSION_SECRET=<same-value-as-root-AI_ENGINE_SESSION_SECRET>
AI_ENGINE_ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
AVATARA_APP_URL=http://127.0.0.1:3000
SEEDVC_REMOTE_URL=https://<current-kaggle-quick-tunnel>.trycloudflare.com
SEEDVC_REMOTE_TOKEN=<same-random-value-as-Kaggle-SEEDVC_API_TOKEN>
```

Keep `SEEDVC_REMOTE_URL` and `SEEDVC_REMOTE_TOKEN` only in the Python engine environment. They are never exposed to browser code. Do not use `NEXT_PUBLIC_` prefixes.

Start the local FastAPI engine and Next.js using the existing Windows instructions in [ai-engine/README.md](../ai-engine/README.md) and [README.md](../README.md). The existing Studio live stream remains in mock mode; file conversion is a separate action in Studio → Voice Changer.

## End-to-end test

1. Start the Kaggle notebook cells and verify the authenticated `/health` output reports `status: ready`, CUDA, and the T4 GPU.
2. Start the Cloudflare tunnel and copy the displayed HTTPS URL to local `SEEDVC_REMOTE_URL`.
3. Start local FastAPI and Next.js; check FastAPI `GET /health` locally.
4. Sign in, open Studio → Voice Changer, confirm consent, and upload a reference voice sample (or select a profile with an owned uploaded audio sample).
5. Upload a short source recording (20 MB max; 30 seconds max) and click **Convert recording**.
6. Confirm local AI-engine logs show the outbound Seed-VC request and WAV return; Kaggle logs should show request receipt, GPU inference, and generated WAV size.
7. Play the generated WAV in the Studio audio control.
8. Stop the Quick Tunnel process and stop the notebook API server when finished (see the stop cell below).

### Stop cell

```python
tunnel_process.terminate()
tunnel_process.wait(timeout=10)
api_server.should_exit = True
api_thread.join(timeout=10)
tunnel_log.close()
```

The route is authenticated and rate-limited but is a temporary test path and is not currently metered against the Studio usage wallet. No successful Kaggle inference or playback can be claimed from repository-only tests; those require the user's live Kaggle model, tunnel, and audio files.

## Local checks

```powershell
Set-Location ai-engine
python -m unittest discover -s tests -v
Set-Location ..
npm run typecheck
```
