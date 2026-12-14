"""PulseSync RCA — FastAPI application.

Features: JWT auth + RBAC (VIEWER / RESPONDER / INCIDENT_LEAD), async
SQLAlchemy (auto-created tables, auto-seeded when empty), Redis Pub/Sub war
room fanned out to ``ws/incidents/{incidentId}`` with Postgres persistence,
the 4-tool RCA agent at ``POST /api/incidents/{id}/rca``, CORS for all
origins, and static serving of ``/uploads``.
"""

from __future__ import annotations

import json
import logging
import shutil
import uuid
from contextlib import asynccontextmanager
from datetime import UTC
from pathlib import Path

from fastapi import (
    Body,
    Depends,
    FastAPI,
    File,
    HTTPException,
    Query,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import OAuth2PasswordRequestForm
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

if __package__ in (None, ""):
    from config import settings
    from database import AsyncSessionLocal, engine, get_db, init_db
    from dependencies import get_current_user, require_lead, require_responder, require_viewer
    from models import Incident, RCAReport, Runbook, ServiceTelemetry, User, WarRoomEvent
    from redis_manager import redis_manager
    from schemas import (
        EventCreate,
        IncidentCreate,
        IncidentOut,
        IncidentUpdate,
        RCAReportOut,
        RCARequest,
        RunbookCreate,
        RunbookOut,
        ServiceOut,
        TelemetryCreate,
        TelemetryOut,
        TokenResponse,
        UserCreate,
        UserLogin,
        UserOut,
        WarRoomEventOut,
    )
    from security import create_access_token, decode_access_token, get_password_hash, verify_password
else:
    from .config import settings
    from .database import AsyncSessionLocal, engine, get_db, init_db
    from .dependencies import get_current_user, require_lead, require_responder, require_viewer
    from .models import Incident, RCAReport, Runbook, ServiceTelemetry, User, WarRoomEvent
    from .redis_manager import redis_manager
    from .schemas import (
        EventCreate,
        IncidentCreate,
        IncidentOut,
        IncidentUpdate,
        RCAReportOut,
        RCARequest,
        RunbookCreate,
        RunbookOut,
        ServiceOut,
        TelemetryCreate,
        TelemetryOut,
        TokenResponse,
        UserCreate,
        UserLogin,
        UserOut,
        WarRoomEventOut,
    )
    from .security import create_access_token, decode_access_token, get_password_hash, verify_password

logger = logging.getLogger(__name__)

settings.uploads_dir.mkdir(parents=True, exist_ok=True)


@asynccontextmanager
async def lifespan(_app):
    try:
        await init_db()
    except Exception:
        logger.exception("Database initialisation failed; continuing so /health stays up")
    try:
        if __package__ in (None, ""):
            from seed import seed_if_empty
        else:
            from .seed import seed_if_empty
        await seed_if_empty()
    except Exception:
        logger.exception("Seeding failed; continuing startup")
    await redis_manager.connect()  # degrades to local-only if Redis is down
    try:
        yield
    finally:
        await redis_manager.disconnect()
        await engine.dispose()


app = FastAPI(title=settings.app_name, version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # CORS enabled for all origins (per spec)
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Static file serving for uploaded war-room attachments.
app.mount("/uploads", StaticFiles(directory=str(settings.uploads_dir)), name="uploads")


# --------------------------------------------------------------------------- helpers
def _token_for(user: User) -> TokenResponse:
    token = create_access_token(user.id, role=user.role, email=user.email)
    return TokenResponse(access_token=token, token_type="bearer", user=UserOut.model_validate(user))


async def _get_incident_or_404(db: AsyncSession, incident_id: int) -> Incident:
    incident = (await db.execute(select(Incident).where(Incident.id == incident_id))).scalars().first()
    if incident is None:
        raise HTTPException(status_code=404, detail="Incident not found")
    return incident


async def _get_user_or_404(db: AsyncSession, user_id: int) -> User:
    user = (await db.execute(select(User).where(User.id == user_id))).scalars().first()
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    return user


# --------------------------------------------------------------------------- health
@app.get("/", tags=["health"])
@app.get("/api/health", tags=["health"])
async def health():
    return {"status": "ok", "service": settings.app_name, "openai_configured": bool(settings.openai_api_key)}


# --------------------------------------------------------------------------- auth
@app.post("/api/auth/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED, tags=["auth"])
async def register(payload: UserCreate, db: AsyncSession = Depends(get_db)):
    existing = (await db.execute(select(User).where(User.email == payload.email))).scalars().first()
    if existing:
        raise HTTPException(status_code=409, detail="Email already registered")
    user = User(
        email=payload.email, full_name=payload.full_name,
        hashed_password=get_password_hash(payload.password), role=payload.role.value,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return _token_for(user)


@app.post("/api/auth/login", response_model=TokenResponse, tags=["auth"])
async def login(payload: UserLogin, db: AsyncSession = Depends(get_db)):
    user = (await db.execute(select(User).where(User.email == payload.email))).scalars().first()
    if not user or not verify_password(payload.password, user.hashed_password) or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return _token_for(user)


@app.post("/api/auth/token", response_model=TokenResponse, tags=["auth"])
async def login_form(form: OAuth2PasswordRequestForm = Depends(), db: AsyncSession = Depends(get_db)):
    """OAuth2 form login (username field carries the email) for Swagger 'Authorize'."""
    user = (await db.execute(select(User).where(User.email == form.username.strip().lower()))).scalars().first()
    if not user or not verify_password(form.password, user.hashed_password) or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    return _token_for(user)


@app.get("/api/auth/me", response_model=UserOut, tags=["auth"])
async def me(current_user: User = Depends(get_current_user)):
    return current_user


@app.get("/api/users", response_model=list[UserOut], tags=["auth"])
async def list_users(db: AsyncSession = Depends(get_db), _lead: User = Depends(require_lead)):
    rows = (await db.execute(select(User).order_by(User.id))).scalars().all()
    return rows


# --------------------------------------------------------------------- incidents
@app.get("/api/incidents", response_model=list[IncidentOut], tags=["incidents"])
async def list_incidents(
    db: AsyncSession = Depends(get_db),
    _user: User = Depends(require_viewer),
    status_filter: str | None = Query(default=None, alias="status"),
    severity: str | None = None,
    service: str | None = None,
    skip: int = 0,
    limit: int = 100,
):
    stmt = select(Incident).order_by(Incident.created_at.desc(), Incident.id.desc())
    if status_filter:
        stmt = stmt.where(Incident.status == status_filter.upper())
    if severity:
        stmt = stmt.where(Incident.severity == severity.upper())
    if service:
        stmt = stmt.where(Incident.service == service)
    rows = (await db.execute(stmt.offset(skip).limit(limit))).scalars().all()
    return rows


@app.post("/api/incidents", response_model=IncidentOut, status_code=status.HTTP_201_CREATED, tags=["incidents"])
async def create_incident(payload: IncidentCreate, db: AsyncSession = Depends(get_db),
                          current_user: User = Depends(require_responder)):
    if payload.assigned_to is not None:
        await _get_user_or_404(db, payload.assigned_to)
    incident = Incident(
        code=payload.code or f"INC-{uuid.uuid4().hex[:8].upper()}",
        title=payload.title, description=payload.description, service=payload.service,
        severity=payload.severity.value, status=payload.status.value,
        photo_url=payload.photo_url, latitude=payload.latitude, longitude=payload.longitude,
        created_by=current_user.id, assigned_to=payload.assigned_to or current_user.id,
    )
    db.add(incident)
    await db.commit()
    await db.refresh(incident)
    await redis_manager.publish(
        incident.id, "SYSTEM", content=f"Incident {incident.code} created on {incident.service}",
        payload={"incident_id": incident.id, "status": incident.status},
        actor_id=current_user.id, actor_label=current_user.email, actor_role=current_user.role, session=db,
    )
    await db.refresh(incident)
    return incident


@app.get("/api/incidents/{incident_id}", response_model=IncidentOut, tags=["incidents"])
async def get_incident(incident_id: int, db: AsyncSession = Depends(get_db), _user: User = Depends(require_viewer)):
    return await _get_incident_or_404(db, incident_id)


@app.patch("/api/incidents/{incident_id}", response_model=IncidentOut, tags=["incidents"])
@app.put("/api/incidents/{incident_id}", response_model=IncidentOut, tags=["incidents"])
async def update_incident(incident_id: int, payload: IncidentUpdate, db: AsyncSession = Depends(get_db),
                          current_user: User = Depends(require_responder)):
    incident = await _get_incident_or_404(db, incident_id)
    data = payload.model_dump(exclude_unset=True)
    new_status = data.get("status")
    if new_status is not None:
        new_status = new_status.value if hasattr(new_status, "value") else str(new_status)
        if new_status in ("RESOLVED", "CLOSED") and (current_user.role or "").upper() != "INCIDENT_LEAD":
            raise HTTPException(status_code=403, detail="Only an INCIDENT_LEAD can resolve/close an incident")
    old_status = incident.status
    for field_name, value in data.items():
        setattr(incident, field_name, value.value if hasattr(value, "value") else value)
    if new_status:
        from datetime import datetime
        incident.resolved_at = datetime.now(UTC) if new_status in ("RESOLVED", "CLOSED") else None
    await db.commit()
    await db.refresh(incident)
    if new_status and new_status != old_status:
        await redis_manager.publish(
            incident.id, "STATUS_CHANGE", content=f"Status changed from {old_status} to {new_status}",
            payload={"old_status": old_status, "new_status": new_status, "incident_id": incident.id},
            actor_id=current_user.id, actor_label=current_user.email, actor_role=current_user.role, session=db,
        )
        await db.refresh(incident)
    return incident


@app.delete("/api/incidents/{incident_id}", status_code=status.HTTP_204_NO_CONTENT, tags=["incidents"])
async def delete_incident(incident_id: int, db: AsyncSession = Depends(get_db), _lead: User = Depends(require_lead)):
    incident = await _get_incident_or_404(db, incident_id)
    for model in (WarRoomEvent, RCAReport):
        rows = (await db.execute(select(model).where(model.incident_id == incident_id))).scalars().all()
        for row in rows:
            await db.delete(row)
    await db.delete(incident)
    await db.commit()
    return None


# --------------------------------------------------------------- war room (REST)
@app.get("/api/incidents/{incident_id}/events", response_model=list[WarRoomEventOut], tags=["war-room"])
@app.get("/api/incidents/{incident_id}/timeline", response_model=list[WarRoomEventOut], tags=["war-room"])
@app.get("/api/incidents/{incident_id}/notes", response_model=list[WarRoomEventOut], tags=["war-room"])
async def get_events(incident_id: int, db: AsyncSession = Depends(get_db), _user: User = Depends(require_viewer),
                     limit: int = 200):
    await _get_incident_or_404(db, incident_id)
    rows = (
        (await db.execute(
            select(WarRoomEvent).where(WarRoomEvent.incident_id == incident_id)
            .order_by(WarRoomEvent.created_at.asc(), WarRoomEvent.id.asc()).limit(limit)
        )).scalars().all()
    )
    return rows


@app.post("/api/incidents/{incident_id}/events", response_model=WarRoomEventOut, status_code=status.HTTP_201_CREATED, tags=["war-room"])
@app.post("/api/incidents/{incident_id}/messages", response_model=WarRoomEventOut, status_code=status.HTTP_201_CREATED, tags=["war-room"])
@app.post("/api/incidents/{incident_id}/notes", response_model=WarRoomEventOut, status_code=status.HTTP_201_CREATED, tags=["war-room"])
@app.post("/api/incidents/{incident_id}/timeline", response_model=WarRoomEventOut, status_code=status.HTTP_201_CREATED, tags=["war-room"])
async def post_event(incident_id: int, payload: EventCreate, db: AsyncSession = Depends(get_db),
                     current_user: User = Depends(require_responder)):
    incident = await _get_incident_or_404(db, incident_id)
    event_type = (payload.event_type or payload.type or "MESSAGE").upper()
    envelope = await redis_manager.publish(
        incident.id, event_type, content=payload.content, payload=payload.payload,
        actor_id=current_user.id, actor_label=current_user.email, actor_role=current_user.role, session=db,
    )
    return envelope


@app.post("/api/incidents/{incident_id}/uploads", tags=["war-room"])
async def upload_file(incident_id: int, file: UploadFile = File(...), db: AsyncSession = Depends(get_db),
                      current_user: User = Depends(require_responder)):
    incident = await _get_incident_or_404(db, incident_id)
    safe_name = Path(file.filename or "upload").name
    dest_dir = settings.uploads_dir / str(incident_id)
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / f"{uuid.uuid4().hex[:8]}-{safe_name}"
    with dest.open("wb") as out:
        shutil.copyfileobj(file.file, out)
    url = f"/uploads/{incident_id}/{dest.name}"
    envelope = await redis_manager.publish(
        incident.id, "FILE_UPLOAD", content=f"Uploaded file {safe_name}",
        payload={"filename": safe_name, "url": url, "size": dest.stat().st_size,
                 "content_type": file.content_type, "incident_id": incident.id},
        actor_id=current_user.id, actor_label=current_user.email, actor_role=current_user.role, session=db,
    )
    return {"id": envelope.get("id"), "filename": safe_name, "url": url,
            "size": dest.stat().st_size, "content_type": file.content_type, "event": envelope}


# --------------------------------------------------------------------------- RCA
@app.post("/api/incidents/{incident_id}/rca", response_model=RCAReportOut, tags=["rca"])
@app.post("/api/incidents/{incident_id}/rca/run", response_model=RCAReportOut, tags=["rca"])
@app.post("/api/incidents/{incident_id}/run-rca", response_model=RCAReportOut, tags=["rca"])
async def run_rca(incident_id: int, payload: RCARequest | None = Body(default=None),
                  db: AsyncSession = Depends(get_db), current_user: User = Depends(require_responder)):
    """Run the 4-tool RCA agent. Streams AGENT_TOOL_CALL cards over the war-room
    WebSocket while running; returns the persisted RCA report."""
    if __package__ in (None, ""):
        from rca_agent import run_rca_analysis
    else:
        from .rca_agent import run_rca_analysis
    incident = await _get_incident_or_404(db, incident_id)
    report = await run_rca_analysis(db, incident, user=current_user)
    return report


@app.get("/api/incidents/{incident_id}/rca", response_model=RCAReportOut, tags=["rca"])
async def get_latest_rca(incident_id: int, db: AsyncSession = Depends(get_db), _user: User = Depends(require_viewer)):
    await _get_incident_or_404(db, incident_id)
    report = (
        await db.execute(
            select(RCAReport).where(RCAReport.incident_id == incident_id)
            .order_by(RCAReport.created_at.desc(), RCAReport.id.desc()).limit(1)
        )
    ).scalars().first()
    if report is None:
        raise HTTPException(status_code=404, detail="No RCA report for this incident yet")
    return report


@app.get("/api/incidents/{incident_id}/rca/history", response_model=list[RCAReportOut], tags=["rca"])
async def get_rca_history(incident_id: int, db: AsyncSession = Depends(get_db), _user: User = Depends(require_viewer)):
    await _get_incident_or_404(db, incident_id)
    rows = (
        (await db.execute(
            select(RCAReport).where(RCAReport.incident_id == incident_id)
            .order_by(RCAReport.created_at.desc(), RCAReport.id.desc())
        )).scalars().all()
    )
    return rows


async def _apply_rca_decision(db: AsyncSession, incident_id: int, new_status: str, current_user: User):
    await _get_incident_or_404(db, incident_id)
    report = (
        await db.execute(
            select(RCAReport).where(RCAReport.incident_id == incident_id)
            .order_by(RCAReport.created_at.desc(), RCAReport.id.desc()).limit(1)
        )
    ).scalars().first()
    if report is None:
        raise HTTPException(status_code=404, detail="No RCA report to decide on")
    report.status = new_status
    await db.commit()
    await db.refresh(report)
    await redis_manager.publish(
        incident_id, "RCA_DECISION", content=f"RCA report {new_status.lower()} by {current_user.email}",
        payload={"incident_id": incident_id, "rca_report_id": report.id, "status": new_status,
                 "decision": new_status},
        actor_id=current_user.id, actor_label=current_user.email, actor_role=current_user.role, session=db,
    )
    await db.refresh(report)
    return report


@app.post("/api/incidents/{incident_id}/rca/approve", response_model=RCAReportOut, tags=["rca"])
async def approve_rca(incident_id: int, payload: dict | None = Body(default=None),
                      db: AsyncSession = Depends(get_db), current_user: User = Depends(require_lead)):
    return await _apply_rca_decision(db, incident_id, "APPROVED", current_user)


@app.post("/api/incidents/{incident_id}/rca/reject", response_model=RCAReportOut, tags=["rca"])
async def reject_rca(incident_id: int, payload: dict | None = Body(default=None),
                     db: AsyncSession = Depends(get_db), current_user: User = Depends(require_lead)):
    return await _apply_rca_decision(db, incident_id, "REJECTED", current_user)


@app.post("/api/incidents/{incident_id}/rca/decide", response_model=RCAReportOut, tags=["rca"])
@app.patch("/api/incidents/{incident_id}/rca", response_model=RCAReportOut, tags=["rca"])
async def decide_rca(incident_id: int, payload: dict | None = Body(default=None),
                     db: AsyncSession = Depends(get_db), current_user: User = Depends(require_lead)):
    body = payload or {}
    raw = str(body.get("decision") or body.get("status") or "").upper()
    if "REJECT" in raw:
        new_status = "REJECTED"
    elif "APPROV" in raw:
        new_status = "APPROVED"
    elif raw in ("DRAFT", ""):
        new_status = "DRAFT" if raw == "DRAFT" else "APPROVED"
    else:
        raise HTTPException(status_code=422, detail="status/decision must be APPROVED or REJECTED")
    return await _apply_rca_decision(db, incident_id, new_status, current_user)


# ------------------------------------------------------ services / telemetry / runbooks
@app.get("/api/services", response_model=list[ServiceOut], tags=["services"])
async def list_services(db: AsyncSession = Depends(get_db), _user: User = Depends(require_viewer)):
    telemetry_rows = (
        await db.execute(select(ServiceTelemetry).order_by(ServiceTelemetry.updated_at.desc(), ServiceTelemetry.id.desc()))
    ).scalars().all()
    runbook_rows = (await db.execute(select(Runbook).order_by(Runbook.service, Runbook.id))).scalars().all()
    incident_rows = (await db.execute(select(Incident))).scalars().all()
    names: set[str] = {r.service for r in telemetry_rows} | {r.service for r in runbook_rows} | {r.service for r in incident_rows}
    services: list[ServiceOut] = []
    for name in sorted(names):
        latest = next((r for r in telemetry_rows if r.service == name), None)
        services.append(ServiceOut(
            service=name,
            telemetry=TelemetryOut.model_validate(latest) if latest else None,
            runbooks=[RunbookOut.model_validate(r) for r in runbook_rows if r.service == name],
            incident_count=sum(1 for r in incident_rows if r.service == name),
            open_incident_count=sum(1 for r in incident_rows if r.service == name and r.status == "OPEN"),
        ))
    return services


@app.get("/api/services/{service}", tags=["services"])
async def get_service(service: str, db: AsyncSession = Depends(get_db), _user: User = Depends(require_viewer)):
    telemetry = (
        await db.execute(select(ServiceTelemetry).where(ServiceTelemetry.service == service)
                         .order_by(ServiceTelemetry.updated_at.desc(), ServiceTelemetry.id.desc()).limit(1))
    ).scalars().first()
    runbooks = (await db.execute(select(Runbook).where(Runbook.service == service))).scalars().all()
    incidents = (await db.execute(select(Incident).where(Incident.service == service)
                                  .order_by(Incident.created_at.desc()))).scalars().all()
    if telemetry is None and not runbooks and not incidents:
        raise HTTPException(status_code=404, detail="Service not found")
    return {
        "service": service,
        "telemetry": telemetry.to_dict() if telemetry else None,
        "runbooks": [r.to_dict() for r in runbooks],
        "incidents": [i.to_dict() for i in incidents],
    }


@app.get("/api/services/{service}/telemetry", response_model=TelemetryOut, tags=["services"])
async def get_service_telemetry(service: str, db: AsyncSession = Depends(get_db), _user: User = Depends(require_viewer)):
    row = (
        await db.execute(select(ServiceTelemetry).where(ServiceTelemetry.service == service)
                         .order_by(ServiceTelemetry.updated_at.desc(), ServiceTelemetry.id.desc()).limit(1))
    ).scalars().first()
    if row is None:
        raise HTTPException(status_code=404, detail="No telemetry for service")
    return row


@app.get("/api/telemetry", response_model=list[TelemetryOut], tags=["services"])
async def list_telemetry(service: str | None = None, db: AsyncSession = Depends(get_db), _user: User = Depends(require_viewer)):
    stmt = select(ServiceTelemetry).order_by(ServiceTelemetry.updated_at.desc(), ServiceTelemetry.id.desc())
    if service:
        stmt = stmt.where(ServiceTelemetry.service == service)
    return (await db.execute(stmt)).scalars().all()


@app.post("/api/telemetry", response_model=TelemetryOut, status_code=status.HTTP_201_CREATED, tags=["services"])
async def create_telemetry(payload: TelemetryCreate, db: AsyncSession = Depends(get_db),
                           _user: User = Depends(require_responder)):
    row = ServiceTelemetry(**payload.model_dump())
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


@app.get("/api/services/{service}/runbooks", response_model=list[RunbookOut], tags=["services"])
async def get_service_runbooks(service: str, db: AsyncSession = Depends(get_db), _user: User = Depends(require_viewer)):
    rows = (await db.execute(select(Runbook).where(Runbook.service == service).order_by(Runbook.id))).scalars().all()
    return rows


@app.get("/api/runbooks", response_model=list[RunbookOut], tags=["services"])
async def list_runbooks(service: str | None = None, db: AsyncSession = Depends(get_db), _user: User = Depends(require_viewer)):
    stmt = select(Runbook).order_by(Runbook.service, Runbook.id)
    if service:
        stmt = stmt.where(Runbook.service == service)
    return (await db.execute(stmt)).scalars().all()


@app.post("/api/runbooks", response_model=RunbookOut, status_code=status.HTTP_201_CREATED, tags=["services"])
async def create_runbook(payload: RunbookCreate, db: AsyncSession = Depends(get_db),
                         _user: User = Depends(require_responder)):
    row = Runbook(**payload.model_dump())
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


# ------------------------------------------------------------------------- stats
@app.get("/api/stats", tags=["stats"])
@app.get("/api/dashboard", tags=["stats"])
async def stats(db: AsyncSession = Depends(get_db), _user: User = Depends(require_viewer)):
    by_status = dict((await db.execute(
        select(Incident.status, func.count()).group_by(Incident.status)
    )).all())
    by_severity = dict((await db.execute(
        select(Incident.severity, func.count()).group_by(Incident.severity)
    )).all())
    total = (await db.execute(select(func.count()).select_from(Incident))).scalar() or 0
    return {"total_incidents": int(total), "by_status": by_status, "by_severity": by_severity,
            "openai_configured": bool(settings.openai_api_key)}


# --------------------------------------------------------------------------- WebSocket war room
async def _ws_user(websocket: WebSocket) -> User | None:
    token = websocket.query_params.get("token") or websocket.query_params.get("access_token")
    if not token:
        auth = websocket.headers.get("authorization", "")
        if auth.lower().startswith("bearer "):
            token = auth[7:]
    if not token:
        return None  # anonymous viewers may watch; invalid tokens are rejected by caller logic below
    try:
        payload = decode_access_token(token)
    except Exception:
        return None
    subject = payload.get("sub") or payload.get("email")
    if subject is None:
        return None
    async with AsyncSessionLocal() as db:
        try:
            user = (await db.execute(select(User).where(User.id == int(subject)))).scalars().first()
        except (TypeError, ValueError):
            user = None
        if user is None:
            user = (await db.execute(select(User).where(User.email == str(subject)))).scalars().first()
        return user


@app.websocket("/ws")
async def global_socket(websocket: WebSocket):
    """Global live feed (all incidents) used by the web dashboard.

    Receives every war-room event via the Redis manager's global fan-out.
    Accepts ``?token=<JWT>`` when available but stays connected with an
    anonymous actor if the token is absent/invalid (demo clients).
    Client messages may carry ``incident_id`` + content to post an event.
    """
    await websocket.accept()
    await redis_manager.register_global(websocket)
    current_user = await _ws_user(websocket)
    try:
        await websocket.send_json({"type": "CONNECTED", "event_type": "CONNECTED"})
        while True:
            raw = await websocket.receive_text()
            text = (raw or "").strip()
            if not text:
                continue
            if text.lower() == "ping":
                await websocket.send_json({"type": "PONG", "event_type": "PONG"})
                continue
            try:
                data = json.loads(text)
            except Exception:
                continue
            if not isinstance(data, dict):
                continue
            msg_type = str(data.get("type") or data.get("event_type") or "").upper()
            if msg_type in ("SUBSCRIBE", "PING", "JOIN"):
                if msg_type == "PING":
                    await websocket.send_json({"type": "PONG", "event_type": "PONG"})
                continue  # global feed implicitly subscribes to everything
            incident_id = data.get("incident_id") or data.get("incidentId")
            content = str(data.get("content") or data.get("message") or data.get("text") or "")
            if incident_id is not None and content:
                await redis_manager.publish(
                    int(incident_id), msg_type or "MESSAGE", content=content,
                    payload={k: v for k, v in data.items()
                             if k not in ("content", "message", "text", "type", "event_type")},
                    actor_id=current_user.id if current_user else None,
                    actor_label=current_user.email if current_user else "guest",
                    actor_role=current_user.role if current_user else "VIEWER",
                )
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.exception("global socket error")
    finally:
        await redis_manager.unregister_global(websocket)


@app.websocket("/ws/incidents/{incident_id}")
@app.websocket("/api/ws/incidents/{incident_id}")
async def war_room_socket(websocket: WebSocket, incident_id: int):
    """Live war room for one incident.

    Connect: ``ws://host/ws/incidents/{incidentId}?token=<JWT>``
    Server -> client: a SYNC frame with history, then one envelope per
    WarRoomEvent (MESSAGE / AGENT_TOOL_CALL / RCA_* / ...).
    Client -> server: JSON ``{"type":"MESSAGE","content":"..."}`` or plain text.
    """
    token = websocket.query_params.get("token") or websocket.query_params.get("access_token")
    if token:
        # An explicitly supplied but invalid token is rejected (1008).
        try:
            decode_access_token(token)
        except Exception:
            await websocket.close(code=1008)
            return
    async with AsyncSessionLocal() as db:
        incident = (await db.execute(select(Incident).where(Incident.id == incident_id))).scalars().first()
        if incident is None:
            await websocket.close(code=4404)
            return
        history = (
            (await db.execute(
                select(WarRoomEvent).where(WarRoomEvent.incident_id == incident_id)
                .order_by(WarRoomEvent.created_at.asc(), WarRoomEvent.id.asc()).limit(200)
            )).scalars().all()
        )
        history_dicts = [r.to_dict() for r in history]

    current_user = await _ws_user(websocket)
    await websocket.accept()
    await redis_manager.register(incident_id, websocket)
    try:
        await websocket.send_json({
            "type": "SYNC", "event_type": "SYNC", "incident_id": incident_id,
            "incident": incident.to_dict(), "events": history_dicts,
        })
        while True:
            raw = await websocket.receive_text()
            text = raw.strip()
            if not text:
                continue
            if text.lower() == "ping":
                await websocket.send_json({"type": "PONG", "event_type": "PONG", "incident_id": incident_id})
                continue
            content, event_type, extra = text, "MESSAGE", {}
            try:
                data = json.loads(text)
                if isinstance(data, dict):
                    content = str(data.get("content") or data.get("message") or data.get("text") or data.get("body") or "")
                    event_type = str(data.get("type") or data.get("event_type") or data.get("action") or "MESSAGE").upper()
                    extra = {k: v for k, v in data.items()
                             if k not in ("content", "message", "text", "body", "type", "event_type", "action")}
            except Exception:
                pass
            if event_type == "PING":
                await websocket.send_json({"type": "PONG", "event_type": "PONG", "incident_id": incident_id})
                continue
            if event_type in ("SYNC", "JOIN"):
                event_type = "MESSAGE" if content else "JOIN"
                if not content:
                    content = f"{current_user.email if current_user else 'A guest'} joined the war room"
            await redis_manager.publish(
                incident_id, event_type, content=content, payload=extra,
                actor_id=current_user.id if current_user else None,
                actor_label=current_user.email if current_user else "guest",
                actor_role=current_user.role if current_user else "VIEWER",
            )
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.exception("war room socket error for incident %s", incident_id)
    finally:
        await redis_manager.unregister(incident_id, websocket)

