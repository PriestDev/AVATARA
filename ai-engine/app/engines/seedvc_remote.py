import logging
from urllib.parse import urlsplit

import httpx

from app.config import settings

logger = logging.getLogger(__name__)


class SeedVCRemoteError(RuntimeError):
    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


class SeedVCRemoteEngine:
    provider_id = "seed-vc-remote"

    def _endpoint(self) -> tuple[str, str]:
        raw_url = settings.seedvc_remote_url
        token = settings.seedvc_remote_token
        if not raw_url or len(token) < 32:
            raise SeedVCRemoteError("The Kaggle Seed-VC service is not configured.", 503)
        url = urlsplit(raw_url)
        if (
            url.scheme not in {"https", "http"}
            or not url.hostname
            or url.username
            or url.password
            or url.query
            or url.fragment
            or (url.scheme != "https" and url.hostname not in {"localhost", "127.0.0.1", "::1"})
        ):
            raise SeedVCRemoteError("SEEDVC_REMOTE_URL must be an HTTPS URL.", 503)
        return f"{raw_url}/api/convert", token

    async def convert_file(
        self,
        *,
        source: bytes,
        source_name: str,
        source_type: str,
        reference: bytes,
        reference_name: str,
        reference_type: str,
        voice_id: str,
        owner_id: str,
    ) -> bytes:
        endpoint, token = self._endpoint()
        logger.info(
            "Sending file conversion to Seed-VC: voice_id=%s source_bytes=%d reference_bytes=%d",
            voice_id,
            len(source),
            len(reference),
        )
        timeout = httpx.Timeout(180.0, connect=15.0)
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                response = await client.post(
                    endpoint,
                    headers={"Authorization": f"Bearer {token}"},
                    data={"voice_id": voice_id, "owner_id": owner_id},
                    files={
                        "source": (source_name, source, source_type),
                        "reference": (reference_name, reference, reference_type),
                    },
                )
        except httpx.HTTPError as exc:
            logger.warning("Seed-VC remote request failed: %s", type(exc).__name__)
            raise SeedVCRemoteError("Could not reach the Kaggle Seed-VC service.") from exc

        if response.status_code != 200:
            logger.warning("Seed-VC remote service returned HTTP %d.", response.status_code)
            if response.status_code in {400, 413, 415, 422}:
                raise SeedVCRemoteError("The Kaggle Seed-VC service rejected the audio input.", response.status_code)
            raise SeedVCRemoteError("The Kaggle Seed-VC service rejected the conversion.")
        if response.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "audio/wav":
            raise SeedVCRemoteError("The Kaggle Seed-VC service returned an unexpected audio format.")
        if not response.content.startswith(b"RIFF") or response.content[8:12] != b"WAVE":
            raise SeedVCRemoteError("The Kaggle Seed-VC service returned an invalid WAV file.")

        logger.info("Seed-VC output returned to Avatara: voice_id=%s output_bytes=%d", voice_id, len(response.content))
        return response.content


seedvc_remote_engine = SeedVCRemoteEngine()
