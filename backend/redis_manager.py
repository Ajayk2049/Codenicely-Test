"""Redis Pub/Sub manager for the incident WarRoom.

Responsibilities:
  * Fan live WarRoomEvent messages out to every WebSocket subscribed to
    ``ws/incidents/{incidentId}`` (locally connected sockets).
  * Publish every event to Redis on channel ``incident:{incidentId}`` so other
    backend processes can fan them out too.
  * Persist every event as a WarRoomEvent row in Postgres. Persistence is
    real-time in ``publish()`` and batched (single transaction) in
    ``publish_batch()``. Events carry a stable ``event_uuid`` (unique column)
    so the Redis listener never double-persists an event its own process
    already wrote.
  * Degrade gracefully to local-only mode when Redis is unreachable (e.g.
    unit tests without Docker) instead of failing requests.
"""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from collections import defaultdict
from datetime import UTC, datetime

from sqlalchemy import select

if __package__ in (None, ""):
    from config import settings
    from database import AsyncSessionLocal
    from models import WarRoomEvent
else:
    from .config import settings
    from .database import AsyncSessionLocal
    from .models import WarRoomEvent

logger = logging.getLogger(__name__)

CHANNEL_PREFIX = "incident:"


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


def serialize_event(row: WarRoomEvent) -> dict:
    created = row.created_at.isoformat() if getattr(row, "created_at", None) else None
    return {
        "id": row.id,
        "event_uuid": row.event_uuid,
        "incident_id": row.incident_id,
        "actor_id": row.actor_id,
        "actor_label": row.actor_label,
        "actor_role": row.actor_role,
        "event_type": row.event_type,
        "type": row.event_type,
        "author": row.actor_label,
        "author_name": row.actor_label,
        "role": row.actor_role,
        "author_role": row.actor_role,
        "content": row.content,
        "message": row.content,
        "payload": row.payload or {},
        "created_at": created,
    }


class RedisPubSubManager:
    """Singleton manager: Redis pub/sub + local WebSocket fan-out + DB persistence."""

    def __init__(self) -> None:
        self.client = None  # redis.asyncio.Redis | None
        self.pubsub = None
        self.listener_task: asyncio.Task | None = None
        self.connected = False
        self.local_connections: dict[int, set] = defaultdict(set)
        self.global_connections: set = set()  # sockets on the global /ws feed (all incidents)
        self._delivered: set[str] = set()  # event_uuids already fanned out locally
        self._lock = asyncio.Lock()

    # ------------------------------------------------------------------ setup
    async def connect(self) -> bool:
        if self.connected and self.client is not None:
            return True
        try:
            import redis.asyncio as aioredis

            client = aioredis.from_url(
                settings.redis_url, decode_responses=True, socket_connect_timeout=3
            )
            await asyncio.wait_for(client.ping(), timeout=3)
            self.client = client
            self.connected = True
            await self.start_listener()
            logger.info("Redis Pub/Sub connected (%s)", settings.redis_url)
            return True
        except Exception as exc:
            logger.warning("Redis unavailable (%s) — running in local-only mode", exc)
            self.client = None
            self.connected = False
            return False

    async def disconnect(self) -> None:
        if self.listener_task:
            self.listener_task.cancel()
            try:
                await self.listener_task
            except (asyncio.CancelledError, Exception):
                pass
            self.listener_task = None
        try:
            if self.pubsub is not None:
                await self.pubsub.aclose()
        except Exception:
            pass
        try:
            if self.client is not None:
                await self.client.aclose()
        except Exception:
            pass
        self.client = None
        self.connected = False

    # ------------------------------------------------------------- ws registry
    async def register(self, incident_id: int, websocket) -> None:
        async with self._lock:
            self.local_connections[int(incident_id)].add(websocket)

    async def unregister(self, incident_id: int, websocket) -> None:
        async with self._lock:
            conns = self.local_connections.get(int(incident_id))
            if conns:
                conns.discard(websocket)
                if not conns:
                    self.local_connections.pop(int(incident_id), None)

    # aliases
    connect_websocket = register
    disconnect_websocket = unregister

    async def register_global(self, websocket) -> None:
        async with self._lock:
            self.global_connections.add(websocket)

    async def unregister_global(self, websocket) -> None:
        async with self._lock:
            self.global_connections.discard(websocket)

    # -------------------------------------------------------------- persistence
    def _row_from_envelope(self, envelope: dict) -> WarRoomEvent:
        return WarRoomEvent(
            event_uuid=envelope["event_uuid"],
            incident_id=int(envelope["incident_id"]),
            actor_id=envelope.get("actor_id"),
            actor_label=envelope.get("actor_label"),
            actor_role=envelope.get("actor_role"),
            event_type=envelope.get("event_type") or envelope.get("type") or "MESSAGE",
            content=envelope.get("content") or envelope.get("message") or "",
            payload=envelope.get("payload") or {},
        )

    async def _persist_envelope(self, envelope: dict, session=None) -> dict:
        """Real-time persistence of a single event; returns serialized row."""
        row = self._row_from_envelope(envelope)
        if session is not None:
            session.add(row)
            await session.commit()
            await session.refresh(row)
            return serialize_event(row)
        async with AsyncSessionLocal() as own:
            own.add(row)
            await own.commit()
            await own.refresh(row)
            return serialize_event(row)

    async def _persist_envelopes_batched(self, envelopes: list[dict]) -> list[dict]:
        """Batched persistence: all rows inserted in one transaction."""
        if not envelopes:
            return []
        rows = [self._row_from_envelope(env) for env in envelopes]
        async with AsyncSessionLocal() as session:
            session.add_all(rows)
            await session.commit()
            for row in rows:
                await session.refresh(row)
            return [serialize_event(r) for r in rows]

    async def _envelope_exists(self, event_uuid: str) -> bool:
        async with AsyncSessionLocal() as session:
            found = (
                await session.execute(select(WarRoomEvent.id).where(WarRoomEvent.event_uuid == event_uuid))
            ).first()
            return found is not None

    # ---------------------------------------------------------------- fan-out
    async def _fanout_local(self, envelope: dict) -> None:
        event_uuid = envelope.get("event_uuid")
        if event_uuid:
            if event_uuid in self._delivered:
                return
            self._delivered.add(event_uuid)
            if len(self._delivered) > 5000:  # keep memory bounded in long runs
                self._delivered.clear()
                self._delivered.add(event_uuid)
        conns = list(self.local_connections.get(int(envelope["incident_id"]), set()))
        for ws in conns:
            try:
                await ws.send_json(envelope)
            except Exception:
                async with self._lock:
                    self.local_connections[int(envelope["incident_id"])].discard(ws)
        for ws in list(self.global_connections):  # global /ws feed receives every incident
            try:
                await ws.send_json(envelope)
            except Exception:
                async with self._lock:
                    self.global_connections.discard(ws)

    # -------------------------------------------------------------- publishing
    def _make_envelope(self, incident_id, event_type, content, payload, actor_id, actor_label, actor_role) -> dict:
        payload = dict(payload or {})
        # Backfill the keys most clients read from inside `payload`.
        payload.setdefault("content", content or "")
        payload.setdefault("message", content or "")
        payload.setdefault("type", event_type)
        payload.setdefault("event_type", event_type)
        payload.setdefault("incident_id", int(incident_id))
        if actor_label:
            payload.setdefault("author", actor_label)
        if actor_role:
            payload.setdefault("role", actor_role)
            payload.setdefault("author_role", actor_role)
        return {
            "id": None,
            "event_uuid": str(uuid.uuid4()),
            "incident_id": int(incident_id),
            "actor_id": actor_id,
            "actor_label": actor_label,
            "actor_role": actor_role,
            "author": actor_label,
            "author_name": actor_label,
            "role": actor_role,
            "author_role": actor_role,
            "event_type": event_type,
            "type": event_type,
            "content": content or "",
            "message": content or "",
            "payload": payload,
            "created_at": _now_iso(),
        }

    async def publish(self, incident_id, event_type="MESSAGE", content="", payload=None,
                      actor_id=None, actor_label=None, actor_role=None, session=None, **kwargs) -> dict:
        """Persist (real-time), publish to Redis, and fan out to local sockets."""
        # Accept common alias kwargs.
        event_type = kwargs.pop("type", event_type) or event_type
        content = content or kwargs.pop("message", "") or kwargs.pop("text", "") or ""
        envelope = self._make_envelope(incident_id, event_type, content, payload, actor_id, actor_label, actor_role)
        try:
            envelope = await self._persist_envelope(envelope, session=session)
        except Exception:
            logger.exception("Failed to persist WarRoomEvent for incident %s", incident_id)
        # Redis fan-out for other processes (best-effort).
        if self.client is not None:
            try:
                await self.client.publish(
                    f"{CHANNEL_PREFIX}{int(incident_id)}", json.dumps(envelope, default=str)
                )
            except Exception:
                logger.warning("Redis publish failed for incident %s", incident_id, exc_info=True)
        await self._fanout_local(envelope)
        return envelope

    # Familiar alias names.
    publish_event = publish
    broadcast = publish
    send = publish

    async def publish_batch(self, items: list[dict]) -> list[dict]:
        """Publish many events: one batched DB transaction + Redis pipeline."""
        envelopes = [
            self._make_envelope(
                i["incident_id"],
                i.get("event_type") or i.get("type") or "MESSAGE",
                i.get("content") or i.get("message") or "",
                i.get("payload"),
                i.get("actor_id"),
                i.get("actor_label"),
                i.get("actor_role"),
            )
            for i in items
        ]
        persisted = await self._persist_envelopes_batched(envelopes)
        if self.client is not None and persisted:
            try:
                pipe = self.client.pipeline()
                for env in persisted:
                    pipe.publish(f"{CHANNEL_PREFIX}{env['incident_id']}", json.dumps(env, default=str))
                await pipe.execute()
            except Exception:
                logger.warning("Redis batched publish failed", exc_info=True)
        for env in persisted:
            await self._fanout_local(env)
        return persisted

    # ------------------------------------------------------------ redis listener
    async def start_listener(self) -> None:
        if self.listener_task and not self.listener_task.done():
            return
        self.listener_task = asyncio.create_task(self._listen(), name="redis-warroom-listener")

    async def _listen(self) -> None:
        if self.client is None:
            return
        try:
            self.pubsub = self.client.pubsub()
            await self.pubsub.psubscribe(f"{CHANNEL_PREFIX}*")
            logger.info("Subscribed to Redis pattern %s*", CHANNEL_PREFIX)
            async for message in self.pubsub.listen():
                if message.get("type") != "pmessage":
                    continue
                try:
                    envelope = json.loads(message["data"])
                except Exception:
                    continue
                await self._handle_incoming(envelope)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.warning("Redis listener stopped", exc_info=True)

    async def _handle_incoming(self, envelope: dict) -> None:
        """Persist (unless the originating process already did) and fan out locally."""
        event_uuid = envelope.get("event_uuid")
        if event_uuid:
            try:
                if not await self._envelope_exists(event_uuid):
                    envelope = await self._persist_envelope(envelope)
            except Exception:
                logger.exception("Failed to persist redis-delivered event %s", event_uuid)
        await self._fanout_local(envelope)


# Singleton + aliases.
redis_manager = RedisPubSubManager()
pubsub_manager = redis_manager
war_room_manager = redis_manager
WarRoomRedisManager = RedisPubSubManager
