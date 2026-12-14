# PulseSync RCA — SRE War Room (web)

Dark-mode Vite + React + TypeScript + Tailwind CSS (v4) frontend for the
PulseSync RCA backend.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
```

The backend is expected on `http://localhost:8000` (REST) and
`ws://localhost:8000` (WebSocket). Override with `.env` (see `.env.example`):

```
VITE_API_BASE_URL=http://localhost:8000
VITE_WS_BASE_URL=ws://localhost:8000
```

## What's wired up

- **Navbar** — 1-Click Demo Role Switcher (VIEWER / RESPONDER / INCIDENT_LEAD)
  calls `POST /api/auth/login`, stores the returned JWT in `localStorage`
  (`pulsesync_token`, `pulsesync_role`) and sends it as `Authorization: Bearer …`
  on every REST call and as `?token=…` on the WebSocket. A live badge shows
  `CONNECTED` / `RECONNECTING` (exponential-backoff auto-reconnect).
- **Dashboard (`/`)** — live incident feed (`GET /api/incidents`, refetched on
  WebSocket events) with SEV1/SEV2/SEV3 badges, service + severity filters, and
  a **+ Report Incident** modal (`POST /api/incidents`, photo upload/URL with
  preview, GPS via `navigator.geolocation` or manual entry).
- **War Room (`/incidents/:id`)** — split pane:
  - Left: incident details, field-photo preview, GPS badge (Google Maps link),
    status selector (`PATCH /api/incidents/:id`), streaming timeline
    (`FIELD_UPDATE` / `NOTE` / `LEAD_APPROVAL` over WebSocket), live note
    composer (`POST /api/incidents/:id/notes` + WebSocket send).
  - Right (RCA Agent Panel): **Run Autonomous RCA** (`POST …/rca/run`, disabled
    for VIEWER). `AGENT_TOOL_CALL` events render as animated cards with
    `toolName`, `arguments` and `outputSummary`. The streamed `RcaReport`
    (DRAFT) shows Root Cause, Confidence %, and Recommended Runbook, with
    **Approve / Reject Mitigation strictly enabled only for INCIDENT_LEAD**.

## Offline behaviour

If nothing is listening on `:8000`, the UI stays explorable against a clearly
labelled local demo dataset (amber banner): a local demo JWT is issued, demo
incidents render, and *Run Autonomous RCA* plays a labelled local simulation.
As soon as the real backend is reachable, live REST + WebSocket data takes over.

## Build / verify

```bash
npm run build      # tsc + vite build
npm run lint       # oxlint
```
