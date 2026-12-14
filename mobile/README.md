# PulseSync RCA — Mobile

Expo (SDK 58) + React Native + TypeScript client for the PulseSync RCA backend.
Expo Router file-based navigation: routes live in `src/app/`, everything else in `src/`.

## Run

```bash
cd mobile
npm install
npx expo start          # then press a (Android emulator) / scan QR (Expo Go / dev build)
```

> `expo-location` and `expo-image-picker` need a **development build** for full
> native behaviour (`npx expo run:android` or `eas build --profile development`);
> they also work in Expo Go for basic testing.

## Backend URL (important)

Default constant at the top of [`src/config.ts`](src/config.ts):

```ts
export const API_BASE_URL = 'http://10.0.2.2:8000'; // Android Emulator → host machine
```

| Environment | Base URL |
|---|---|
| Android Emulator | `http://10.0.2.2:8000` |
| Physical phone (same Wi-Fi) | `http://<your-PC-LAN-IP>:8000` e.g. `http://192.168.1.42:8000` |
| iOS Simulator | `http://localhost:8000` |

You can override it without rebuilding: the **Backend URL field on the login
screen** is what the app actually uses (scheme optional — `192.168.1.42:8000`
works, trailing slashes/`ws://` are normalized).

## Screens

1. **Login / Server Config** (`src/app/index.tsx`) — Backend URL input + one-click
   role buttons: `RESPONDER`, `INCIDENT_LEAD`, `VIEWER`. Tapping a role probes
   `GET /api/incidents` (best-effort, never blocks login) and navigates on.
2. **Active Incidents & Quick Capture** (`src/app/incidents.tsx`) — incident list
   (pull-to-refresh, tap → war room) + Report Incident form: Title, Service picker
   (`payment-gateway` / `auth-service` / `edge-ingress`), Severity
   (`SEV1`/`SEV2`/`SEV3`), **Capture GPS** (expo-location) and **Attach Photo**
   (camera/gallery via expo-image-picker). Submits `multipart/form-data`.
3. **Live War Room** (`src/app/war-room/[incidentId].tsx`) — connects to
   `ws://<host>/ws/incidents/{incidentId}` (derived from the base URL, `wss://`
   for https), renders the live timeline with 🤖 AI-agent tool-call badges, and a
   bottom quick-update bar to post field status updates.

## API contract used

| Call | Shape |
|---|---|
| `GET /api/incidents` | `Incident[]` or `{ incidents: [...] }` |
| `POST /api/auth/login` | JSON `{ email, password }` → `{ access_token, user }`. Role buttons use the seeded demo accounts (`responder@pulsesync.demo` / `incident_lead@pulsesync.demo` / `viewer@pulsesync.demo`, password `demo`); the token is stored in AsyncStorage and sent as `Authorization: Bearer …` on every call below |
| `POST /api/incidents` | JSON `{ title, description, service, severity, status, latitude, longitude, photo_url }` → 201. Always JSON — no multipart attempt |
| `POST /api/incidents/{id}/uploads` | Photo evidence, only when a photo is attached: uploaded via `expo-file-system` `FileSystem.uploadAsync` (`uploadType: MULTIPART`, `fieldName: 'file'`, `mimeType: 'image/jpeg'`, `Authorization: Bearer …` header) — no RN `FormData`/`fetch` |
| `GET /api/incidents/{id}/events` | optional seed timeline (best-effort) |
| `POST /api/incidents/{id}/events` | JSON `{ message, content, kind: 'status_update', type: 'field_update', role, author_role }` |
| `WS /ws/incidents/{id}` | JSON events; text read from `message`/`content`/`text`, tool name from `tool`/`tool_name`/`toolName`/`agent` (badged when present) |

## GPS fallback

"Capture GPS" requests foreground permission and a fix (last-known first, then
current position with timeout). Any failure — permission denied, services off,
no fix — **instantly falls back to mocked Bengaluru coordinates
12.9716, 77.5946** (`MOCKED_GPS` in `src/config.ts`), labelled in the UI as mocked.

## Verify

```bash
npm run typecheck   # tsc --noEmit
npx expo lint
npx expo-doctor
npx expo export --platform android --output-dir dist-test   # full Metro bundle smoke test
```
