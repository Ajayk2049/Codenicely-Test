"""Pydantic request/response schemas (API contract)."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

if __package__ in (None, ""):
    from models import IncidentStatus, Severity, UserRole
else:
    from .models import IncidentStatus, Severity, UserRole


def _check_email(v: str) -> str:
    v = (v or "").strip().lower()
    if "@" not in v or "." not in v.split("@")[-1]:
        raise ValueError("Invalid email address")
    return v


class UserCreate(BaseModel):
    email: str
    password: str = Field(min_length=6)
    full_name: str = ""
    role: UserRole = UserRole.VIEWER

    _email = field_validator("email")(_check_email)


class UserLogin(BaseModel):
    email: str
    password: str

    _email = field_validator("email")(_check_email)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    full_name: str = ""
    role: UserRole
    is_active: bool = True
    created_at: datetime | None = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut | None = None


class IncidentCreate(BaseModel):
    title: str = Field(min_length=1)
    description: str = ""
    service: str = Field(min_length=1)
    severity: Severity = Severity.SEV2
    status: IncidentStatus = IncidentStatus.OPEN
    assigned_to: int | None = None
    code: str | None = None
    photo_url: str | None = None
    latitude: float | None = None
    longitude: float | None = None


class IncidentUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    service: str | None = None
    severity: Severity | None = None
    status: IncidentStatus | None = None
    assigned_to: int | None = None
    root_cause: str | None = None


class IncidentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str | None = None
    title: str
    description: str = ""
    service: str
    severity: Severity = Severity.SEV2
    status: IncidentStatus = IncidentStatus.OPEN
    root_cause: str | None = None
    photo_url: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    created_by: int | None = None
    assigned_to: int | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
    resolved_at: datetime | None = None


class EventCreate(BaseModel):
    content: str = ""
    message: str | None = None
    text: str | None = None
    event_type: str | None = None
    type: str | None = None
    payload: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _fill_content(self):
        if not self.content:
            self.content = self.message or self.text or ""
        return self


class WarRoomEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    event_uuid: str | None = None
    incident_id: int
    actor_id: int | None = None
    actor_label: str | None = None
    actor_role: str | None = None
    event_type: str
    type: str | None = None
    content: str = ""
    message: str | None = None
    payload: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime | None = None

    @model_validator(mode="after")
    def _aliases(self):
        if not self.type:
            self.type = self.event_type
        if self.message is None:
            self.message = self.content
        # Many clients read content/author from inside `payload`; backfill them.
        payload = dict(self.payload or {})
        payload.setdefault("content", self.content)
        payload.setdefault("message", self.content)
        payload.setdefault("type", self.event_type)
        payload.setdefault("event_type", self.event_type)
        if self.actor_label:
            payload.setdefault("author", self.actor_label)
        if self.actor_role:
            payload.setdefault("role", self.actor_role)
            payload.setdefault("author_role", self.actor_role)
        self.payload = payload
        return self


class RCARequest(BaseModel):
    service: str | None = None
    prompt: str | None = None
    context: str | None = None


class RCAReportOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    incident_id: int
    created_by: int | None = None
    provider: str = "fallback"
    model: str | None = None
    status: str = "DRAFT"
    mitigation: str | None = None
    recommended_runbook: str | None = None
    summary: str = ""
    root_cause: str = ""
    impact: str = ""
    remediation_steps: list[Any] = Field(default_factory=list)
    preventive_actions: list[Any] = Field(default_factory=list)
    confidence: float = 0.0
    tool_calls: list[Any] = Field(default_factory=list)
    report: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime | None = None

    @model_validator(mode="after")
    def _report_aliases(self):
        rep = self.report or {}
        if not self.mitigation:
            steps = rep.get("remediation_steps") or []
            self.mitigation = "; ".join(str(s) for s in steps) if steps else rep.get("mitigation")
        if not self.recommended_runbook:
            self.recommended_runbook = rep.get("recommended_runbook") or rep.get("recommendedRunbook")
        return self


class TelemetryCreate(BaseModel):
    service: str = Field(min_length=1)
    cpu_percent: float = 0.0
    memory_percent: float = 0.0
    latency_ms: float = 0.0
    error_rate: float = 0.0
    throughput_rps: float = 0.0
    health_status: str = "HEALTHY"
    payload: dict[str, Any] = Field(default_factory=dict)


class TelemetryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    service: str
    cpu_percent: float = 0.0
    memory_percent: float = 0.0
    latency_ms: float = 0.0
    error_rate: float = 0.0
    throughput_rps: float = 0.0
    health_status: str = "HEALTHY"
    payload: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime | None = None
    updated_at: datetime | None = None


class RunbookCreate(BaseModel):
    service: str = Field(min_length=1)
    title: str = Field(min_length=1)
    content: str = ""
    steps: list[Any] = Field(default_factory=list)
    tags: list[Any] = Field(default_factory=list)


class RunbookOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    service: str
    title: str
    content: str = ""
    steps: list[Any] = Field(default_factory=list)
    tags: list[Any] = Field(default_factory=list)
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ServiceOut(BaseModel):
    service: str
    telemetry: TelemetryOut | dict[str, Any] | None = None
    runbooks: list[RunbookOut] = Field(default_factory=list)
    incident_count: int = 0
    open_incident_count: int = 0
