<div align="center">

# PulseSync RCA

**A live incident war room for engineering teams, with an AI assistant that drafts the "why did it break?" report.**

This guide assumes **no technical background**. If you can install an app and
copy-paste a command, you can run this project.

![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![React Native](https://img.shields.io/badge/React%20Native-0.88-61DAFB?logo=react&logoColor=black)
![Expo](https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)

</div>

---

## Contents

1. [What is PulseSync RCA?](#1-what-is-pulsesync-rca)
2. [Who uses it](#2-who-uses-it)
3. [What you will see](#3-what-you-will-see)
4. [Before you start (requirements)](#4-before-you-start-requirements)
5. [Step-by-step setup](#5-step-by-step-setup)
6. [Your first 10 minutes in the app](#6-your-first-10-minutes-in-the-app)
7. [Stopping, restarting and resetting](#7-stopping-restarting-and-resetting)
8. [Troubleshooting](#8-troubleshooting)
9. [Glossary (plain English)](#9-glossary-plain-english)
10. [How it works (for engineers)](#10-how-it-works-for-engineers)
11. [The RCA agent](#11-the-rca-agent)
12. [API reference](#12-api-reference)
13. [Configuration](#13-configuration)
14. [Running without Docker](#14-running-without-docker)
15. [Project structure](#15-project-structure)
16. [Demo data](#16-demo-data)
17. [Deployment notes](#17-deployment-notes)

---

## 1. What is PulseSync RCA?

When a website or app breaks — payments fail, logins time out, a page stops
loading — engineers call it an **incident**. While it is happening, a lot of
people need to know the same things at the same time:

- What exactly is broken?
- What have we tried so far?
- Who is doing what?
- And afterwards: **why** did it happen?

Today that usually happens across video calls, chat threads, spreadsheets and
someone's memory. Details get lost, and the write-up is done hours later.

PulseSync RCA puts all of it in one place:

| Piece | What it means in plain English |
| --- | --- |
| **War room** | A shared live feed for one incident. Anything anyone types appears on everyone's screen within a second. |
| **Field app** | A phone app for a person at the actual location — they can attach a photo and their GPS position. |
| **RCA report** | "Root Cause Analysis" — the short document explaining what went wrong and how to fix it. |
| **RCA agent** | An AI assistant that reads four sources of information and writes a **draft** of that report while the incident is still open. |

Important: the agent never changes anything by itself. It writes a **draft**.
A person with the right permission has to approve it.

**A detail worth knowing before you start:** the app works **without any paid
API key**. If you do not have an OpenAI key, the assistant still runs — it just
uses a fixed, step-by-step method instead of a language model. This is the path
this guide uses, so you pay nothing.

## 2. Who uses it

The app has three permission levels. You do not need three people — you can
switch between them yourself in the top bar of the website.

| Role | In plain English | Can do |
| --- | --- | --- |
| **Viewer** | Observer. Executives, support, anyone following along. | Read everything. Change nothing. |
| **Responder** | The person fixing it. | Report incidents, post updates, upload evidence, run the AI draft. |
| **Incident Lead** | The person in charge. | Everything above, plus approve or reject the AI report and close the incident. |

That last line matters: only the **Incident Lead** can approve an AI-generated
mitigation plan. The assistant cannot act on its own.

## 3. What you will see

Three screens, described without jargon:

1. **Dashboard** — a list of all incidents, newest first. Each card shows a
   severity badge (`SEV1` = most serious, `SEV3` = least), the affected service,
   and the status (`OPEN`, `INVESTIGATING`, `MITIGATING`, `RESOLVED`). There is a
   **+ Report Incident** button for creating a new one.
2. **War Room** — what you get when you click an incident. Left side: the story
   so far, as a timeline, plus a box to post a note. Right side: the **RCA
   Agent** panel with a **Run Autonomous RCA** button.
3. **The AI panel** — when you press *Run Autonomous RCA*, four small cards
   appear one by one, each showing a step the assistant is taking. Then the
   draft report appears with a **confidence score** and, for an Incident Lead,
   **Approve** / **Reject** buttons.

There is also a **phone app** (optional, for attaching photos and GPS). You can
ignore it completely the first time through — the website is enough to see
everything.

## 4. Before you start (requirements)

### 4.1 What your computer needs

| Requirement | Minimum | Recommended | How to check |
| --- | --- | --- | --- |
| Operating system | Windows 10 (64-bit) or macOS 12 | Windows 11 or macOS 14+ | — |
| Memory (RAM) | 4 GB | 8 GB or more | Windows: Task Manager → Performance. Mac: Apple menu → About This Mac |
| Free disk space | 5 GB | 10 GB | Windows: File Explorer → This PC. Mac: Apple menu → About This Mac → Storage |
| Internet | Required | — | Needed to download the two installers and the first run |
| Admin rights | Required | — | You must be able to install software (a work laptop may be locked down) |

> **On a locked-down company laptop?** Installing Docker Desktop usually needs
> administrator approval and sometimes IT policy changes. If you cannot install
> software, ask IT for access, or use a personal computer.

### 4.2 The two programs you will install

You only need two things. Both are free.

| Program | Why you need it | Download |
| --- | --- | --- |
| **Docker Desktop** | Runs the "engine room" of the app (database + server) in a box so you do not have to configure anything | <https://www.docker.com/products/docker-desktop/> |
| **Node.js (LTS version)** | Runs the website part | <https://nodejs.org/en/download> |

Notes:

- Download the **LTS** ("Long Term Support") version of Node.js, not "Current".
  LTS is the stable one. At the time of writing that is version 22 or newer.
- Docker Desktop is free for personal use and small businesses. You may be asked
  to create a free account; you can skip or use one.
- **Git is NOT required.** There is a download-without-Git option in Step 5.3.

### 4.3 Two words you will see a lot

**Terminal** (Windows calls it *PowerShell*, macOS calls it *Terminal*): a window
where you type a command and press Enter instead of clicking buttons. It looks
intimidating and is not. You will copy-paste about five commands total.

**Port**: a numbered door on your computer. This project uses:

| Port | What is behind it | You will open it in a browser? |
| --- | --- | --- |
| `5173` | The website | ✅ Yes |
| `8000` | The server (API). Also has automatic documentation at `/docs` | ✅ Yes, to check it is alive |
| `5432` | The database | ❌ Never |
| `6379` | A message relay (Redis) | ❌ Never |

If another program on your computer already uses one of these doors, you will
get an error mentioning "port is already allocated". See [Troubleshooting](#8-troubleshooting).

## 5. Step-by-step setup

Total time: **20–40 minutes**, most of it waiting for downloads. You only do
this once.

### Step 5.1 — Install Docker Desktop

**On Windows**

1. Open <https://www.docker.com/products/docker-desktop/> and click
   **Download for Windows**.
2. Run the downloaded file (it will be in your `Downloads` folder, named
   something like `Docker Desktop Installer.exe`).
3. Accept the default options. When it asks about **WSL 2**, leave it ticked —
   this is the piece that lets Docker run on Windows properly.
4. Restart the computer when it asks.
5. After restarting, open **Docker Desktop** from the Start menu. Wait until the
   whale icon in the bottom-right corner of the screen stops animating. That
   means it is ready.
6. If Windows shows a firewall or network prompt, click **Allow access**.

**On macOS**

1. Open <https://www.docker.com/products/docker-desktop/> and download the
   version for your chip. Apple menu → **About This Mac** shows whether you have
   an **Apple** chip or **Intel**.
2. Open the downloaded `.dmg` and drag **Docker** into **Applications**.
3. Open Docker from Applications. Approve the security prompt if macOS shows one
   (System Settings → Privacy & Security → **Open Anyway**).
4. Wait until the whale icon in the top menu bar stops animating.

**Check it worked.** Open a terminal (see Step 5.4) and type:

```bash
docker --version
```

You should see a line like `Docker version 27.3.1, build ce12230`. Any version
number is fine — what matters is that you get a version, not "command not found".

> **Docker Desktop must be running** every time you use this project. If the
> whale icon is not visible, the commands below will fail.

### Step 5.2 — Install Node.js

1. Open <https://nodejs.org/en/download> and download the **LTS** installer for
   your system (Windows: `.msi`, Mac: `.pkg`).
2. Run it and accept all defaults. On Windows, leave the checkbox about "Tools
   for Native Modules" ticked if it appears.
3. **Close every terminal window you have open.** Terminals remember the old list
   of programs; this is the single most common reason the next check fails.
4. Open a **new** terminal and type:

```bash
node --version
npm --version
```

You should see two version numbers, for example `v22.14.0` and `10.9.2`.
If you see "not recognized" or "command not found", the terminal was still the
old one — close it and open a fresh one.

### Step 5.3 — Get the project onto your computer

**Option A — download as a ZIP (easiest, no Git needed)**

1. Open <https://github.com/Ajayk2049/Codenicely-Test>.
2. Click the green **Code** button → **Download ZIP**.
3. Find the ZIP in your `Downloads` folder, right-click it → **Extract All**
   (Windows) or double-click it (macOS).
4. Move the extracted folder somewhere simple, for example:
   - Windows: `C:\Users\YourName\Desktop\pulsesync-rca`
   - macOS: `Documents/pulsesync-rca`

> **Avoid** running the project from inside the ZIP file itself, from OneDrive or
> iCloud-synced folders, or from a path with unusual characters. These cause
> confusing permission and sync errors. A plain local folder is best.

**Option B — use Git (only if you already have Git installed)**

```bash
git clone https://github.com/Ajayk2049/Codenicely-Test.git
```

Either option gives you a folder containing `docker-compose.yml`, `backend/`,
`web/` and `mobile/`.

### Step 5.4 — Open a terminal *inside* the project folder

This is the step people get wrong. The commands only work if the terminal is
"standing in" the right folder.

**On Windows (easiest way)**

1. Open the project folder in File Explorer.
2. Click once on the address bar at the top (where the folder path is shown).
3. Type `powershell` and press **Enter**.

A blue-ish PowerShell window opens, already inside that folder.

**On macOS**

1. Open the project folder in Finder.
2. Right-click the folder → **Services** → **New Terminal at Folder**.
   (If you do not see that, open Terminal manually and type `cd ` — with a space
   — then drag the folder from Finder into the Terminal window and press Enter.)

**Check you are in the right place.** Type:

```bash
dir        # Windows
ls         # macOS
```

You should see `backend`, `web`, `mobile`, `docker-compose.yml` and `README.md`
in the list. If you see your Desktop contents instead, repeat this step.

### Step 5.5 — Start the engine room (backend + database)

In that terminal window, copy-paste this and press Enter:

```bash
docker compose up --build
```

What happens next, and what to expect:

- **First run downloads about 1–2 GB.** This can take 5–15 minutes on a normal
  connection. It will look like it is doing nothing for long stretches. That is
  normal.
- Then you will see a stream of text. You are waiting for lines containing
  **`healthy`** and finally a line like `Application startup complete.`
- **Leave this window open.** It is now "running the app". If you close it, the
  app stops.
- Warnings about the database not being ready yet are normal at the start — the
  app retries by itself.

**Check it worked.** Open a browser and go to:

<http://localhost:8000/api/health>

You should see a short line of text like:

```json
{"status":"ok","service":"PulseSync RCA","openai_configured":false}
```

If you see that, the engine room is up. `"openai_configured":false` simply means
"no paid AI key connected, using the free built-in method" — which is what this
guide intends.

### Step 5.6 — Start the website

You need a **second** terminal window, because the first one is busy running the
server.

1. Open a **new** terminal inside the project folder, exactly like Step 5.4.
2. Go into the website folder and install its parts. Copy-paste these two lines
   **one at a time**:

```bash
cd web
npm install
```

`npm install` downloads the website's building blocks. It takes 1–3 minutes and
prints a lot of lines, sometimes including "deprecated" warnings. Those are
normal and safe.

3. Then start the website:

```bash
npm run dev
```

You will see something like:

```
  VITE v8.4.2  ready in 412 ms

  ➜  Local:   http://localhost:5173/
```

4. Leave this window open too. You now have **two** terminal windows running,
   and that is exactly how it should look.

### Step 5.7 — Open the app

In your browser, go to:

<http://localhost:5173>

You should see a dark screen with incident cards and a **1-Click Demo** role
switcher in the top bar.

If the page is blank, or you see an amber banner saying the backend is not
reachable, go back to Step 5.5 and confirm the first terminal is still running
and `http://localhost:8000/api/health` still works.

**That is it. You are running the app.**

## 6. Your first 10 minutes in the app

Follow these in order. They take about ten minutes and show every important
feature.

**① Sign in as a Viewer**

In the top bar, click **Viewer**. You are now logged in with the built-in demo
account — no signup, no password to remember.

You should see the dashboard with a list of incidents. Notice the coloured
severity labels: `SEV1` (red), `SEV2` (amber), `SEV3` (grey).

**② Open the open incident**

Click the card titled **`INC-2001`** (payment-gateway, `SEV1`). You are now in
the War Room.

Notice the top: the incident details, a photo area, a status dropdown, and a
timeline of everything that happened, oldest at the top.

**③ Try to run the AI assistant as a Viewer**

Click **Run Autonomous RCA** on the right.

It is disabled, or it refuses. **This is correct behaviour** — a Viewer cannot
start work. That is the permission system doing its job.

**④ Switch to Responder and try again**

In the top bar, click **Responder**. Then press **Run Autonomous RCA** again.

Now watch the right-hand panel. Four cards appear **one at a time**, roughly one
per second:

| Card | What it is fetching |
| --- | --- |
| `get_incident_timeline` | Everything that has happened on this incident |
| `search_historical_incidents` | Similar incidents from the past |
| `get_service_telemetry` | Server health numbers: CPU, memory, response time, error rate |
| `fetch_runbooks` | The team's written instructions for this kind of failure |

Then a **draft report** appears, with a root cause, a confidence percentage and a
suggested fix.

> **If you have no OpenAI key**, this is the free built-in mode. The four steps
> still really run and really fetch data; only the final written summary is
> produced by fixed rules instead of an AI model. The experience looks the same.

**⑤ Try to approve it as a Responder**

Press **Approve**. It will be refused or disabled. Again: correct. A Responder can
propose, not approve.

**⑥ Switch to Incident Lead and approve**

Click **Incident Lead** in the top bar, open `INC-2001` again, and press
**Approve** on the report.

It succeeds now, and the decision is added to the timeline. Only this role can do
it — that is the whole governance story of the product.

**⑦ Post an update**

In the left-hand timeline, type a message such as `Field team on site` and send
it. It appears immediately in the timeline.

To see the "live" part: open a second browser tab, go to the same incident, and
post another message in one tab. It appears in the other tab within a second. No
refresh. That is the war room working.

**⑧ Close the incident (optional)**

As Incident Lead, use the status dropdown to change the incident from `OPEN` to
`RESOLVED`. A Viewer would not be able to do this.

**⑨ Look at the API documentation (optional)**

Go to <http://localhost:8000/docs>. This is an automatically generated control
panel for the server. Nobody needs it day to day, but it is how engineers inspect
or test the system. You can click any endpoint → **Try it out** → **Execute** to
call it live.

**Optional ⑩ — The phone app**

Only if you want to see the mobile side:

```bash
cd mobile
npm install
npx expo start
```

Press `a` to open an Android emulator, or scan the QR code with the **Expo Go**
app on a phone. On a physical phone, the phone and the computer must be on the
**same Wi-Fi**, and you enter your computer's local IP address in the phone app's
**Backend URL** field (for example `192.168.1.42:8000`). Skip this entirely if you
only care about the website.

## 7. Stopping, restarting and resetting

| What you want | Do this |
| --- | --- |
| Stop the website | Click the second terminal window and press **Ctrl + C** |
| Stop the engine room | Click the first terminal window and press **Ctrl + C**, then run `docker compose down` |
| Start again tomorrow | Open Docker Desktop, then `docker compose up` in the project folder, then `npm run dev` in `web` |
| Wipe everything and start fresh | `docker compose down -v` (this **deletes** all data you created) |

Your data (incidents, notes, uploaded photos) survives a normal stop/start,
because Docker keeps it in a named volume. It is only lost if you use `down -v`.

The project uses these ports; make sure nothing else is using them after a
restart: `5173`, `8000`, `5432`, `6379`.

## 8. Troubleshooting

Find your symptom in the left column. Most problems are one of the first three.

| Symptom | What it means | Fix |
| --- | --- | --- |
| `docker: command not found` or `'docker' is not recognized` | Docker is not installed, or the terminal was opened before installing | Install Docker Desktop (Step 5.1), then **close and reopen** the terminal. On Windows, restart the computer after installing. |
| `Cannot connect to the Docker daemon` | Docker Desktop is installed but not running | Open Docker Desktop from the Start menu / Applications. Wait for the whale icon to stop animating, then retry. |
| `docker: 'compose' is not a docker command` | Very old Docker install | Update Docker Desktop from its settings, or ask IT. Modern Docker includes `compose`. |
| `npm: command not found` or `'npm' is not recognized` | Node.js is not installed, or the terminal is stale | Install Node.js LTS (Step 5.2). **Close every terminal** and open a new one. Check with `node --version`. |
| `ENOENT: no such file or directory, open ...package.json` | The terminal is not in the right folder | You are probably in the wrong folder, or you skipped `cd web`. Re-run Step 5.4 and check with `ls` / `dir`. |
| `port is already allocated` or `Bind for 0.0.0.0:5432 failed` | Another program (often a locally installed Postgres or another Docker project) is using the door | Stop the other program, or run `docker compose down` in any other project folder, then retry. Last resort: restart the computer. |
| `Error response from daemon: Ports are not available ... 8000` | Something else uses port 8000 | Close that program (often another dev server) and retry. Check with <http://localhost:8000> in a browser. |
| Website loads but shows an **amber banner** about a demo/offline mode | The website cannot reach the server | The first terminal is not running, or crashed. Check <http://localhost:8000/api/health>. Restart Step 5.5. |
| Website is completely blank | Usually the dev server is still starting, or you are at the wrong address | Confirm the address is exactly `http://localhost:5173`. Wait 10 seconds and refresh. Look for red text in the second terminal. |
| Login buttons do nothing | The server is still creating its database on first boot | Wait 30–60 seconds after first start, then refresh the page and click the role again. |
| `permission denied` on macOS when running a command | macOS is protecting a folder | Move the project to your home folder (not Desktop/Documents if sync is on), and avoid running from Downloads. |
| `no space left on device` | Disk is full — Docker images are large | Free at least 5 GB, then `docker system prune` (this deletes unused Docker data, ask before running if unsure). |
| Firewall prompt on first start | Windows is asking permission for Docker's network | Click **Allow access**. On a company network, choose the network you are actually on. |
| Everything hangs / nothing responds | One of the two terminal windows was closed, or the computer slept | Press Ctrl + C in both windows, run `docker compose down`, then start again from Step 5.5. |
| "It worked yesterday, not today" | Docker Desktop is not running, or the computer restarted | Open Docker Desktop first, wait for the whale, then start the two terminals. |

**The universal reset**, safe at any time:

```bash
docker compose down
docker compose up --build
```

then in a second terminal:

```bash
cd web
npm run dev
```

## 9. Glossary (plain English)

| Term | What it means here |
| --- | --- |
| **Incident** | Something is broken in production and people need to act. |
| **Severity (SEV1/2/3)** | How bad it is. SEV1 = revenue or many users affected. SEV3 = minor. |
| **War room** | The shared live page for one incident. |
| **RCA** | Root Cause Analysis — the "why did it break and what do we do" document. |
| **Telemetry** | Health numbers from a system: CPU, memory, response time, error rate. |
| **Runbook** | A written recipe the team follows when a known failure happens. |
| **API** | The server's menu of actions, used by the website and phone app. |
| **WebSocket** | A permanently open phone line between the browser and server, so updates appear without refreshing. |
| **Terminal / PowerShell** | A text window where you type commands instead of clicking. |
| **Command** | A line of text you paste into the terminal and run with Enter. |
| **Docker** | Software that runs pre-configured programs in isolated boxes ("containers") so nothing has to be installed by hand. |
| **Container** | One of those boxes. This project runs three: database, message relay, server. |
| **Image** | The recipe Docker downloads once, then reuses. Explains the long first run. |
| **Port** | A numbered door on your computer. `5173` is the website, `8000` the server. |
| **localhost** | "This computer". `http://localhost:5173` means "the website running on my own machine". |
| **Node.js / npm** | The runtime and package installer for the website part. |
| **Repository (repo)** | The project folder, stored on GitHub with its full history. |
| **Environment variable** | A setting passed to a program when it starts, instead of typed into code. |
| **JWT / token** | A digitally signed pass that proves who you are after you log in. |
| **Seed data** | Fake sample data inserted on first run so the app is not empty. |

## 10. How it works (for engineers)

You do not need any of this to use the app. It is here for the technical reader.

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

Redis fans war-room events out to every connected client **and** events are
persisted to Postgres, so a reconnecting client gets a `SYNC` frame with the
full history. If Redis is unreachable the API degrades to in-process fan-out
rather than failing.

| Capability | Where | Notes |
| --- | --- | --- |
| Live incident war room | Web + mobile | One WebSocket per incident, `SYNC` history frame on reconnect |
| Autonomous RCA | Web | Streams `AGENT_TOOL_CALL` started/completed cards, then a `DRAFT` report |
| Lead-gated mitigation | Web | Approve/reject enabled only for `INCIDENT_LEAD` |
| JWT auth + RBAC | API | `VIEWER < RESPONDER < INCIDENT_LEAD`, enforced per route |
| Field capture | Mobile | GPS (`expo-location`) + camera/gallery evidence (`expo-image-picker`) |
| Evidence uploads | Web + mobile | Multipart to `/uploads/{incidentId}/…`, announced as a timeline event |
| Service telemetry & runbooks | Web | Seeded for `auth-service`, `payment-gateway`, `edge-ingress` |
| Offline demo mode | Web | Clearly labelled local dataset when the API is not reachable |

**Stack:** FastAPI · async SQLAlchemy · PostgreSQL 16 · Redis 7 · PyJWT ·
PBKDF2-HMAC-SHA256 password hashing · React 19 · Vite · Tailwind CSS v4 ·
Expo SDK 58 / React Native 0.88 · Docker Compose.

## 11. The RCA agent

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
as an `RCAReport` with a confidence score. The demo never depends on a paid key.

## 12. API reference

Auth: `Authorization: Bearer <jwt>`. Full interactive reference at `/docs`.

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

## 13. Configuration

All settings are plain environment variables; see [`.env.example`](.env.example).

| Variable | Default | Purpose |
| --- | --- | --- |
| `APP_NAME` | `PulseSync RCA` | Service name shown in `/api/health` |
| `DATABASE_URL` | `postgresql+asyncpg://pulsesync:pulsesync@postgres:5432/pulsesync` | SQLAlchemy async URL (SQLite works locally) |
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

## 14. Running without Docker

For developers who prefer local processes.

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

## 15. Project structure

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

## 16. Demo data

Seeding creates eight incidents — six resolved with RCAs (`INC-1001`…`INC-1006`)
and two open ones to act on (`INC-2001` payment-gateway SEV1, `INC-2002`
auth-service SEV2) — plus telemetry snapshots and runbooks for
`auth-service`, `payment-gateway` and `edge-ingress`.

Demo accounts (all created automatically on first run):

| Email | Password | Role |
| --- | --- | --- |
| `lead@pulsesync.local` | `Lead123!` | `INCIDENT_LEAD` |
| `responder@pulsesync.local` | `Responder123!` | `RESPONDER` |
| `viewer@pulsesync.local` | `Viewer123!` | `VIEWER` |
| `incident_lead@pulsesync.demo` | `demo` | `INCIDENT_LEAD` (role switcher) |
| `responder@pulsesync.demo` | `demo` | `RESPONDER` (role switcher) |
| `viewer@pulsesync.demo` | `demo` | `VIEWER` (role switcher) |

Seeding only runs when the database is empty. To see it again, run
`docker compose down -v` and start over.

## 17. Deployment notes

This is a **demonstration application**, not a hardened production service. The
seeded accounts and default `SECRET_KEY` are public on purpose so the demo runs
with one command. Before exposing it anywhere:

1. set a strong `SECRET_KEY` (rotating it invalidates all issued tokens);
2. replace or delete the seeded demo users in `backend/seed.py`;
3. terminate TLS in a reverse proxy — this stack does not;
4. note that CORS is currently open to all origins and self-registration accepts
   a role from the request body; both need tightening before real use.
