"""The 4 Python tools available to the RCA agent.

Every tool takes ``(db, incident=None, **kwargs)`` so the agent can call them
uniformly from both the OpenAI function-calling loop and the deterministic
fallback loop. Each returns a plain JSON-serialisable dict.

  1. get_incident_timeline(db, incident)          - war-room events for this incident
  2. search_historical_incidents(db, incident)    - similar resolved incidents
  3. get_service_telemetry(db, incident)          - latest metrics for the service
  4. fetch_runbooks(db, incident)                 - runbooks for the service
"""

from __future__ import annotations

import logging

from sqlalchemy import case, desc, select

if __package__ in (None, ""):
    from models import Incident, Runbook, ServiceTelemetry, WarRoomEvent
else:
    from .models import Incident, Runbook, ServiceTelemetry, WarRoomEvent

logger = logging.getLogger(__name__)


def _service_for(incident, service=None) -> str:
    if service:
        return str(service)
    return str(getattr(incident, "service", "") or "")


def _incident_id_for(incident, incident_id=None) -> int | None:
    if incident_id is not None:
        return int(incident_id)
    iid = getattr(incident, "id", None)
    return int(iid) if iid is not None else None


# --------------------------------------------------------------------- Tool 1
async def get_incident_timeline(db, incident=None, incident_id=None, limit: int = 100, **_kw) -> dict:
    """Return the chronological war-room timeline for an incident."""
    iid = _incident_id_for(incident, incident_id)
    if iid is None:
        return {"tool": "get_incident_timeline", "incident_id": None, "count": 0, "events": []}
    rows = (
        (await db.execute(
            select(WarRoomEvent)
            .where(WarRoomEvent.incident_id == iid)
            .order_by(WarRoomEvent.created_at.asc(), WarRoomEvent.id.asc())
            .limit(int(limit))
        ))
        .scalars()
        .all()
    )
    events = [r.to_dict() for r in rows]
    return {
        "tool": "get_incident_timeline",
        "incident_id": iid,
        "count": len(events),
        "events": events,
        "summary": f"{len(events)} war-room events recorded for incident {iid}",
    }


fetch_incident_timeline = get_incident_timeline
get_war_room_events = get_incident_timeline


# --------------------------------------------------------------------- Tool 2
async def search_historical_incidents(db, incident=None, service=None, limit: int = 5, **_kw) -> dict:
    """Find similar historical (resolved first) incidents, preferring the same service."""
    target_service = _service_for(incident, service)
    current_id = _incident_id_for(incident)
    stmt = select(Incident)
    if current_id is not None:
        stmt = stmt.where(Incident.id != current_id)
    same_service_first = case((Incident.service == target_service, 0), else_=1)
    rows = (
        (await db.execute(
            stmt.order_by(same_service_first, desc(Incident.created_at)).limit(int(limit))
        ))
        .scalars()
        .all()
    )
    incidents = [
        {
            "id": r.id,
            "code": r.code,
            "title": r.title,
            "service": r.service,
            "severity": r.severity,
            "status": r.status,
            "description": (r.description or "")[:400],
            "root_cause": r.root_cause,
            "created_at": r.created_at.isoformat() if r.created_at else None,
            "resolved_at": r.resolved_at.isoformat() if r.resolved_at else None,
        }
        for r in rows
    ]
    return {
        "tool": "search_historical_incidents",
        "service": target_service,
        "count": len(incidents),
        "incidents": incidents,
        "summary": f"{len(incidents)} historical incidents considered (same service preferred)",
    }


get_historical_incidents = search_historical_incidents


# --------------------------------------------------------------------- Tool 3
async def get_service_telemetry(db, incident=None, service=None, **_kw) -> dict:
    """Return the most recent telemetry snapshot for a service."""
    target_service = _service_for(incident, service)
    row = (
        await db.execute(
            select(ServiceTelemetry)
            .where(ServiceTelemetry.service == target_service)
            .order_by(desc(ServiceTelemetry.updated_at), desc(ServiceTelemetry.id))
            .limit(1)
        )
    ).scalars().first()
    if row is None:
        return {
            "tool": "get_service_telemetry",
            "service": target_service,
            "found": False,
            "telemetry": None,
            "summary": f"No telemetry snapshot found for {target_service}",
        }
    telemetry = row.to_dict()
    return {
        "tool": "get_service_telemetry",
        "service": target_service,
        "found": True,
        "telemetry": telemetry,
        "summary": (
            f"{target_service}: error_rate={row.error_rate}% latency={row.latency_ms}ms "
            f"cpu={row.cpu_percent}% mem={row.memory_percent}% health={row.health_status}"
        ),
    }


fetch_service_telemetry = get_service_telemetry


# --------------------------------------------------------------------- Tool 4
async def fetch_runbooks(db, incident=None, service=None, **_kw) -> dict:
    """Return runbooks relevant to a service."""
    target_service = _service_for(incident, service)
    rows = (
        (await db.execute(
            select(Runbook)
            .where(Runbook.service == target_service)
            .order_by(Runbook.created_at.asc(), Runbook.id.asc())
        ))
        .scalars()
        .all()
    )
    runbooks = [r.to_dict() for r in rows]
    return {
        "tool": "fetch_runbooks",
        "service": target_service,
        "count": len(runbooks),
        "runbooks": runbooks,
        "summary": f"{len(runbooks)} runbook(s) for {target_service}",
    }


get_runbooks = fetch_runbooks
search_runbooks = fetch_runbooks


# Ordered registry — this is also the deterministic fallback execution order.
TOOL_FUNCTIONS: dict[str, object] = {
    "get_incident_timeline": get_incident_timeline,
    "search_historical_incidents": search_historical_incidents,
    "get_service_telemetry": get_service_telemetry,
    "fetch_runbooks": fetch_runbooks,
}

TOOL_NAMES: list[str] = list(TOOL_FUNCTIONS.keys())
