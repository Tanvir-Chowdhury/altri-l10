"""Settings and the application clock.

"Now" comes from APP_NOW, never the system clock. The clock starts at APP_NOW
when the process boots and then ticks forward in real time, so meeting timers
run while every date rule still sees the seed's "now". Set APP_CLOCK=frozen to
pin it (the rules report and the tests do this).
"""

from __future__ import annotations

import os
import time
from datetime import datetime, timedelta, timezone

DEFAULT_NOW = "2026-11-11T15:00:00Z"

DATABASE_URL = os.environ.get("DATABASE_URL", "postgresql+psycopg://altri:altri@localhost:5432/altri")
SECRET_KEY = os.environ.get("SECRET_KEY", "dev-only-secret-change-me")
CORS_ORIGINS = [o for o in os.environ.get("CORS_ORIGINS", "http://localhost:3000").split(",") if o]


def parse_now(raw: str) -> datetime:
    dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        raise ValueError("APP_NOW must include a UTC offset, e.g. 2026-11-11T15:00:00Z")
    return dt.astimezone(timezone.utc)


class Clock:
    def __init__(self, start: datetime, frozen: bool) -> None:
        self.start = start
        self.frozen = frozen
        self._boot = time.monotonic()

    def now(self) -> datetime:
        if self.frozen:
            return self.start
        return self.start + timedelta(seconds=time.monotonic() - self._boot)

    def set(self, start: datetime, frozen: bool = True) -> None:
        """Test hook: move the clock."""
        self.start, self.frozen, self._boot = start, frozen, time.monotonic()


clock = Clock(parse_now(os.environ.get("APP_NOW", DEFAULT_NOW)), os.environ.get("APP_CLOCK") == "frozen")


def iso(dt: datetime | None) -> str | None:
    return None if dt is None else dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
