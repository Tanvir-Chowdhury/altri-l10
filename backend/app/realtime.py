"""In-process pub/sub over WebSockets, one channel per team.

Messages are invalidation hints ({"type": "changed", "topics": [...]}), never
state: the database is the source of truth, and clients refetch over REST.
That makes late joins, refreshes and reconnects trivial: connect, refetch.

shortcut: single API process only; for several replicas fan out through
Postgres LISTEN/NOTIFY or Redis pub/sub (see DECISIONS.md).
"""

from __future__ import annotations

import asyncio
import json
from collections import defaultdict

from fastapi import WebSocket


class Hub:
    def __init__(self) -> None:
        self.channels: dict[str, set[WebSocket]] = defaultdict(set)

    async def connect(self, team_id: str, ws: WebSocket) -> None:
        await ws.accept()
        self.channels[team_id].add(ws)

    def disconnect(self, team_id: str, ws: WebSocket) -> None:
        self.channels[team_id].discard(ws)

    async def publish(self, team_id: str, *topics: str) -> None:
        message = json.dumps({"type": "changed", "topics": list(topics)})
        sockets = list(self.channels.get(team_id, ()))
        results = await asyncio.gather(*(ws.send_text(message) for ws in sockets), return_exceptions=True)
        for ws, result in zip(sockets, results):
            if isinstance(result, Exception):
                self.disconnect(team_id, ws)


hub = Hub()
