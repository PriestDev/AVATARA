import base64
import hashlib
import hmac
import json
import time
from typing import Any

from fastapi import HTTPException, Request, WebSocket

from app.config import settings

ISSUER = "avatara-next"
AUDIENCE = "avatara-ai-engine"
WEBSOCKET_PROTOCOL = "avatara.voice.v1"


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def issue_session_token(claims: dict[str, Any]) -> str:
    header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    payload = _b64url(json.dumps(claims, separators=(",", ":")).encode())
    signing_input = f"{header}.{payload}".encode("ascii")
    signature = hmac.new(settings.session_secret.encode(), signing_input, hashlib.sha256).digest()
    return f"{header}.{payload}.{_b64url(signature)}"


def verify_session_token(token: str, now: int | None = None) -> dict[str, Any]:
    try:
        header_part, payload_part, signature_part = token.split(".")
        signing_input = f"{header_part}.{payload_part}".encode("ascii")
        signature = base64.urlsafe_b64decode(signature_part + "=" * (-len(signature_part) % 4))
        expected = hmac.new(settings.session_secret.encode(), signing_input, hashlib.sha256).digest()
        if not hmac.compare_digest(signature, expected):
            raise ValueError("Invalid signature")
        header = json.loads(base64.urlsafe_b64decode(header_part + "=" * (-len(header_part) % 4)))
        claims = json.loads(base64.urlsafe_b64decode(payload_part + "=" * (-len(payload_part) % 4)))
        timestamp = int(time.time()) if now is None else now
        if header.get("alg") != "HS256" or claims.get("iss") != ISSUER or claims.get("aud") != AUDIENCE:
            raise ValueError("Invalid token audience")
        if not isinstance(claims.get("exp"), int) or claims["exp"] <= timestamp:
            raise ValueError("Expired token")
        if not isinstance(claims.get("iat"), int) or claims["iat"] > timestamp + 10:
            raise ValueError("Invalid issue time")
        if claims["exp"] - claims["iat"] > 120:
            raise ValueError("Token lifetime too long")
        for field in ("sub", "voice_id", "session_id", "jti"):
            if not isinstance(claims.get(field), str) or not claims[field]:
                raise ValueError("Required claim missing")
        if claims.get("purpose") != "voice-stream":
            raise ValueError("Invalid token purpose")
        return claims
    except (ValueError, TypeError, KeyError, json.JSONDecodeError) as exc:
        raise ValueError("Invalid or expired session credential.") from exc


def require_internal_request(request: Request) -> None:
    expected = settings.internal_token
    authorization = request.headers.get("authorization", "")
    supplied = authorization.removeprefix("Bearer ")
    if not expected or not authorization.startswith("Bearer ") or not hmac.compare_digest(supplied, expected):
        raise HTTPException(status_code=401, detail="Unauthorized")


def websocket_session_token(websocket: WebSocket) -> str | None:
    protocols = websocket.headers.get("sec-websocket-protocol", "").split(",")
    for protocol in protocols:
        item = protocol.strip()
        if item.startswith("bearer."):
            return item.removeprefix("bearer.")
    return None
