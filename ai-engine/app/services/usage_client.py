import os
import time
from urllib.parse import urlsplit

import httpx


class UsageApiError(RuntimeError):
    def __init__(self, status_code: int, message: str):
        super().__init__(message)
        self.status_code = status_code


class UsageReporter:
    def __init__(self, session_id: str, service: str, internal_token: str):
        raw_url = os.getenv("AVATARA_APP_URL", "").rstrip("/")
        if not raw_url:
            raise RuntimeError("AVATARA_APP_URL must be configured for billable inference.")
        url = urlsplit(raw_url)
        if (
            url.scheme not in {"http", "https"}
            or not url.hostname
            or url.username
            or url.password
            or url.path not in {"", "/"}
            or url.query
            or url.fragment
        ):
            raise RuntimeError("AVATARA_APP_URL must be an origin-only HTTP(S) URL.")
        if url.scheme != "https" and url.hostname not in {"localhost", "127.0.0.1", "::1"}:
            raise RuntimeError("AVATARA_APP_URL must use HTTPS outside local development.")
        self.base_url = f"{url.scheme}://{url.netloc}"
        self.session_id = session_id
        self.service = service
        self.internal_token = internal_token
        self.client = httpx.AsyncClient(timeout=5.0)
        self.active = False
        self.last_heartbeat = 0.0

    async def _request(self, action: str, **payload):
        response = await self.client.post(
            f"{self.base_url}/api/internal/usage/{action}",
            headers={"Authorization": f"Bearer {self.internal_token}"},
            json={
                "sessionId": self.session_id,
                "service": self.service,
                **payload,
            },
        )
        try:
            data = response.json()
        except ValueError:
            data = {}
        if not response.is_success:
            message = data.get("error", "Usage authorization failed.")
            raise UsageApiError(response.status_code, str(message))
        return data

    async def start(self) -> None:
        result = await self._request("start")
        if not result.get("active"):
            raise UsageApiError(409, "Usage authorization was denied.")
        self.active = True
        self.last_heartbeat = time.monotonic()

    async def heartbeat_if_due(self) -> bool:
        if not self.active:
            return False
        now = time.monotonic()
        if now - self.last_heartbeat < 5:
            return True
        result = await self._request("heartbeat")
        self.last_heartbeat = now
        self.active = bool(result.get("active"))
        return self.active

    async def stop(self, reason: str) -> None:
        if not self.active:
            return
        try:
            await self._request("stop", reason=reason)
        finally:
            self.active = False

    async def close(self) -> None:
        await self.client.aclose()
