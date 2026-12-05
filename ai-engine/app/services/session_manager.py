import asyncio
import time


class SessionManager:
    def __init__(self) -> None:
        self._active: set[str] = set()
        self._used_tickets: dict[str, int] = {}
        self._lock = asyncio.Lock()

    async def consume_ticket(self, ticket_id: str, expires_at: int) -> bool:
        now = int(time.time())
        async with self._lock:
            self._used_tickets = {key: expiry for key, expiry in self._used_tickets.items() if expiry > now}
            if ticket_id in self._used_tickets:
                return False
            self._used_tickets[ticket_id] = expires_at
            return True

    async def attach(self, session_id: str) -> bool:
        async with self._lock:
            if session_id in self._active:
                return False
            self._active.add(session_id)
            return True

    async def detach(self, session_id: str) -> None:
        async with self._lock:
            self._active.discard(session_id)


session_manager = SessionManager()
