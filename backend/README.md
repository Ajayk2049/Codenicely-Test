# PulseSync RCA Backend

FastAPI + async SQLAlchemy/PostgreSQL + Redis Pub/Sub war room + JWT/RBAC +
4-tool RCA agent (OpenAI function calling, with a no-key fallback).

## Run (Docker, recommended)

```bash
# from repo root — leave OPENAI_API_KEY empty to exercise the fallback
docker compose up --build
```

- API: http://localhost:8000  (docs: http://localhost:8000/docs)
- Postgres 16 on :5432, Redis 7 on :6379, backend on :8000
- CORS is enabled for all origins; uploads are served at `/uploads/...`.
- Tables are auto-created and demo data is auto-seeded on first startup
  (`seed.py`, skipped when the DB is already populated).

## Seeded demo accounts

| Email | Password | Role |
|---|---|---|
| `lead@pulsesync.local` | `Lead123!` | INCIDENT_LEAD |
| `responder@pulsesync.local` | `Responder123!` | RESPONDER |
| `viewer@pulsesync.local` | `Viewer123!` | VIEWER |
| `admin@example.com` | `admin123` | INCIDENT_LEAD |
| `responder@example.com` | `responder123` | RESPONDER |
| `viewer@example.com` | `viewer123` | VIEWER |
| `viewer@pulsesync.demo` / `responder@pulsesync.demo` / `incident_lead@pulsesync.demo` | `demo` | VIEWER / RESPONDER / INCIDENT_LEAD (web UI role switcher) |

Seeded data: 6 resolved incidents with RCAs, telemetry + runbooks for
`auth-service`, `payment-gateway`, `edge-ingress` (and more), and 2 OPEN
incidents (`INC-2001` payment-gateway SEV1, `INC-2002` auth-service SEV2).

## Key endpoints

| Method & path | Role | Notes |
|---|---|---|
| `POST /api/auth/register` / `login` / `token` | — | JWT bearer tokens |
| `GET /api/auth/me` | any | current user |
| `GET /api/incidents` | VIEWER+ | filters: `status`, `severity`, `service` |
| `POST /api/incidents` | RESPONDER+ | |
| `PATCH /api/incidents/{id}` | RESPONDER+ (resolve: LEAD) | status changes broadcast to WS |
| `DELETE /api/incidents/{id}` | INCIDENT_LEAD | |
| `GET/POST /api/incidents/{id}/events` | VIEWER+ / RESPONDER+ | war-room history / post message |
| `POST /api/incidents/{id}/uploads` | RESPONDER+ | multipart file → `/uploads/...` |
| `POST /api/incidents/{id}/rca` | RESPONDER+ | run the 4-tool RCA agent |
| `GET /api/incidents/{id}/rca` | VIEWER+ | latest report |
| `GET /api/services`, `/api/services/{s}/telemetry`, `/api/runbooks` | VIEWER+ | |
| `GET /api/stats` | VIEWER+ | counts by status/severity |
| `WS /ws/incidents/{incidentId}?token=...` | JWT (token optional) | SYNC history frame, then live events |

RBAC hierarchy: `VIEWER < RESPONDER < INCIDENT_LEAD`.

## RCA agent & the no-key fallback

`POST /api/incidents/{id}/rca` (`rca_agent.py` + `tools.py`) uses the 4 tools
`get_incident_timeline`, `search_historical_incidents`, `get_service_telemetry`,
`fetch_runbooks`. With `OPENAI_API_KEY` set it drives them via OpenAI function
calling. When the key is missing/empty (or the OpenAI call fails) it still calls
all 4 Python tool functions **sequentially with a 1-second delay between
tools**, broadcasting an `AGENT_TOOL_CALL` (started/completed) card per tool
over the war-room WebSocket and via Redis, then persists a deterministic
`RCAReport`. So the live streaming experience works identically with no key.

## Local (non-Docker) run

```bash
cd backend
python -m venv .venv && pip install -r requirements.txt
DATABASE_URL=sqlite+aiosqlite:///./dev.db REDIS_URL=redis://localhost:6379/0 uvicorn main:app --port 8000
python seed.py            # optional; auto-seeded on startup if DB empty
python seed.py --force    # wipe + reseed
```
