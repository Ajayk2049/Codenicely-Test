<div align="center">

# PulseSync RCA

**Real-time SRE war room with an autonomous root-cause-analysis agent.**

A web command console and a field responder app share one live incident timeline,
while a 4-tool agent assembles a draft RCA from telemetry, incident history and
runbooks — streaming every tool call as it happens.

![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Expo](https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)

</div>

---

## Why this exists

Incident response is fragmented. The on-call lead is in a video call, a field
technician is on site with a phone, and the postmortem gets written hours later
from memory. Two things usually get lost: **the timeline** and **the evidence**.

PulseSync puts both on one screen:

- the war room is a WebSocket feed, so a note typed on a phone appears on the
  dashboard in under a second;
- the RCA is generated **while the incident is still open**, from four real data
  sources — the incident timeline, similar past incidents, live service
  telemetry, and the relevant runbooks;
- nothing is auto-applied. The agent produces a `DRAFT`; only an
  `INCIDENT_LEAD` can approve or reject the mitigation.

It also runs **with no API key**. The agent's four tools execute for real and
stream over the same WebSocket, so you can clone the repo and see the full
experience without signing up for anything.

## Architecture

```mermaid
flowchart LR
  subgraph clients [Clients]
    W["Web console<br/>React 19 + Vite + Tailwind"]
    M["Field app<br/>Expo / React Native"]
  end

  subgraph api [FastAPI]
    REST["REST /api/*<br/>JWT + RBAC"]
    WS["WebSocket /ws<br/>/ws/incidents/:id"]
    AGENT["RCA agent<br/>4 tools"]
  end

  DB[("PostgreSQL 16<br/>incidents · events · reports")]
  REDIS[("Redis 7<br/>Pub/Sub fan-out")]
  LLM["OpenAI<br/>function calling<br/>(optional)"]

  W <-->|HTTPS| REST
  M <-->|HTTPS| REST
  W <-->|WSS| WS
  M <-->|WSS| WS
  REST --> DB
  WS <--> REDIS
  REST <--> REDIS
  AGENT --> DB
  AGENT -.->|key configured| LLM
  REST --> AGENT
```

Redis fans war-room events out to every connected client **and** persists them
to Postgres, so a reconnecting client gets a `SYNC` frame with the full history.
If Redis is unreachable the API degrades to in-process fan-out instead of
failing — the demo works with Postgres alone.

## Feature tour

| Capability | Where | Notes |
| --- | --- | --- |
| Live incident war room | Web + mobile | One WebSocket per incident, `SYNC` history frame on reconnect |
| Autonomous RCA | Web | Streams `AGENT_TOOL_CALL` started/completed cards, then a `DRAFT` report |
| Lead-gated mitigation | Web | Approve/reject buttons enabled only for `INCIDENT_LEAD` |
| JWT auth + RBAC | API | `VIEWER < RESPONDER < INCIDENT_LEAD`, enforced per route |
| Field capture | Mobile | GPS (`expo-location`) + camera/gallery evidence (`expo-image-picker`) |
| Evidence uploads | Web + mobile | Multipart to `/uploads/{incidentId}/…`, announced as a timeline event |
| Service telemetry & runbooks | Web | Seeded for `auth-service`, `payment-gateway`, `edge-ingress` |
| Offline demo mode | Web | Clearly labelled local dataset when the API is not reachable |
| One-command stack | Docker | Postgres + Redis + API with healthchecks and auto-seed |

## Quickstart

### 1. Backend (Docker — recommended)

```bash
git clone https://github.com/Ajayk2049/Codenicely-Test.git
cd Codenicely-Test

docker compose up --build
```

- API → <http://localhost:8000> · interactive docs → <http://localhost:8000/docs>
- Postgres `:5432`, Redis `:6379`, API `:8000`
- Tables are created and demo data seeded on first boot (`backend/seed.py`),
  skipped when the database is already populated.

### 2. Web console

```bash
cd web
npm install
npm run dev          # http://localhost:5173
```

Pick a role in the navbar — it logs in against the seeded demo accounts, so no
signup is needed:

| Button | Email | Password | Role |
| --- | --- | --- | --- |
| Viewer | `viewer@pulsesync.demo` | `demo` | `VIEWER` |
| Responder | `responder@pulsesync.demo` | `demo` | `RESPONDER` |
| Incident lead | `incident_lead@pulsesync.demo` | `demo` | `INCIDENT_LEAD` |

> Open **INC-2001** (payment-gateway, SEV1) and press **Run Autonomous RCA** to
> watch the four tool cards stream in.

### 3. Mobile field app

```bash
cd mobile
npm install
npx expo start       # press "a" for Android, or scan the QR code
```

The app defaults to `http://10.0.2.2:8000` (the Android emulator's alias for
your host). On a physical device, enter your machine's LAN IP in the **Backend
URL** field on the login screen — no rebuild required. See
[`mobile/README.md`](mobile/README.md) for the GPS mock fallback and upload
details.

## The RCA agent

Run it with `POST /api/incidents/{id}/rca`. It has four tools, defined in
[`backend/tools.py`](backend/tools.py):

| # | Tool | Reads from | Answers |
| --- | --- | --- | --- |
| 1 | `get_incident_timeline` | `war_room_events` | What has happened so far, in order? |
| 2 | `search_historical_incidents` | `incidents` | Has this service failed like this before? |
| 3 | `get_service_telemetry` | `service_telemetry` | CPU, memory, latency, error rate, health |
| 4 | `fetch_runbooks` | `runbooks` | What is the documented mitigation? |

Two execution paths, one observable contract:

- **With `OPENAI_API_KEY`** — OpenAI function calling drives the tools; the model
  returns a structured JSON report.
- **Without a key** (or if the API call fails) — the same four Python functions
  run **sequentially with a 1-second delay**, publishing the identical
  `AGENT_TOOL_CALL` events, and a deterministic report is synthesised from the
  results.

Either way the war room sees the same event stream, and the result is persisted
as an `RCAReport` with a confidence score. This is deliberate: the demo never
depends on a paid key.

## API surface

Auth: `Authorization: Bearer <jwt>`. Full interactive reference lives at `/docs`.

| Method & path | Min role | Purpose |
| --- | --- | --- |
| `POST /api/auth/register` | — | Create account |
| `POST /api/auth/login` · `/api/auth/token` | — | JSON / OAuth2-form login |
| `GET /api/auth/me` | any | Current user |
| `GET /api/incidents` | `VIEWER` | List + filter (`status`, `severity`, `service`) |
| `POST /api/incidents` | `RESPONDER` | Report an incident |
| `PATCH /api/incidents/{id}` | `RESPONDER` | Update (resolve/close: `INCIDENT_LEAD`) |
| `DELETE /api/incidents/{id}` | `INCIDENT_LEAD` | Delete incident + children |
| `GET /api/incidents/{id}/events` | `VIEWER` | War-room timeline |
| `POST /api/incidents/{id}/events` | `RESPONDER` | Post a note / status update |
| `POST /api/incidents/{id}/uploads` | `RESPONDER` | Multipart evidence upload |
| `POST /api/incidents/{id}/rca` | `RESPONDER` | Run the agent |
| `GET /api/incidents/{id}/rca` | `VIEWER` | Latest report |
| `POST /api/incidents/{id}/rca/approve`·`/reject` | `INCIDENT_LEAD` | Decide |
| `GET /api/services` · `/api/runbooks` · `/api/stats` | `VIEWER` | Supporting data |
| `WS /ws/incidents/{id}?token=…` | optional | Live war room (`SYNC`, then events) |
| `WS /ws?token=…` | optional | Global feed used by the dashboard |

WebSocket event types include `SYNC`, `MESSAGE`, `FIELD_UPDATE`, `NOTE`,
`STATUS_CHANGE`, `FILE_UPLOAD`, `AGENT_TOOL_CALL`, `RCA_DECISION` and
`RCA_REPORT`. Invalid tokens are rejected with close code `1008`.

## Configuration

All settings are plain environment variables; see [`.env.example`](.env.example).

| Variable | Default | Purpose |
| --- | --- | --- |
| `APP_NAME` | `PulseSync RCA` | Service name shown in `/api/health` |
| `DATABASE_URL` | `postgresql+asyncpg://pulsesync:pulsesync@postgres:5432/pulsesync` | SQLAlchemy async URL (SQLite works for local runs) |
| `REDIS_URL` | `redis://redis:6379/0` | Pub/Sub fan-out; unreachable Redis is not fatal |
| `SECRET_KEY` | dev-only value | JWT signing key — **must** be changed before deploying |
| `JWT_ALGORITHM` | `HS256` | Token signing algorithm |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `1440` | Token lifetime |
| `OPENAI_API_KEY` | empty | Empty ⇒ deterministic fallback agent |
| `OPENAI_MODEL` | `gpt-4o-mini` | Model used when a key is configured |
| `VITE_API_BASE_URL` / `VITE_WS_BASE_URL` | `http://localhost:8000` | Web client endpoints (see `web/.env.example`) |

Generate a real signing key with:

```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

## Running without Docker

```bash
cd backend
python -m venv .venv
source .venv/bin/activate                  # Windows: .venv\Scripts\activate
pip install -r requirements.txt
DATABASE_URL=sqlite+aiosqlite:///./dev.db \
REDIS_URL=redis://localhost:6379/0 \
  uvicorn main:app --reload --port 8000
```

`python seed.py --force` wipes and reseeds the demo dataset.

## Project structure

```text
pulsesync-rca/
├── backend/
│   ├── main.py            FastAPI app — REST routes, WebSockets, CORS, static uploads
│   ├── rca_agent.py       OpenAI function calling + deterministic fallback
│   ├── tools.py           The four agent tools (single source of truth)
│   ├── redis_manager.py   Redis Pub/Sub fan-out with in-process degradation
│   ├── models.py          SQLAlchemy models & enums
│   ├── schemas.py         Pydantic request/response contracts
│   ├── security.py        PBKDF2-HMAC-SHA256 hashing, JWT issue/verify
│   ├── dependencies.py    Auth + RBAC dependencies
│   ├── seed.py            Idempotent demo data
│   └── uploads/           Served at /uploads (git-ignored, created at runtime)
├── web/                   React console — dashboard, war room, RCA panel
├── mobile/                Expo field app — login, incident capture, war room
└── docker-compose.yml     Postgres + Redis + API, with healthchecks
```

## Demo data

Seeding creates eight incidents — six resolved with RCAs (`INC-1001`…`INC-1006`)
and two open ones to act on (`INC-2001` payment-gateway SEV1, `INC-2002`
auth-service SEV2) — plus telemetry snapshots and runbooks for
`auth-service`, `payment-gateway` and `edge-ingress`, and the demo accounts above.

## Deployment notes

This is a **demonstration application**, not a hardened production service. The
seeded accounts and default `SECRET_KEY` are public on purpose so the demo runs
with one command. Before exposing it anywhere:

1. set a strong `SECRET_KEY` (rotating it invalidates all issued tokens);
2. replace or delete the seeded demo users in `backend/seed.py`;
3. terminate TLS in a reverse proxy — this stack does not;
4. note that CORS is currently open to all origins and self-registration accepts
   a role from the request body; both need tightening before real use.
