"""Seed data: demo users, service telemetry, runbooks, 6 resolved incidents
(with RCAs) and 2 active OPEN incidents.

Auto-run contract: ``main.py`` calls :func:`seed_if_empty` on startup, which
only seeds when the users table is empty. Run manually with::

    python seed.py            # seed only if empty
    python seed.py --force    # wipe and re-seed
"""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select

if __package__ in (None, ""):
    from database import AsyncSessionLocal, init_db
    from models import Incident, RCAReport, Runbook, ServiceTelemetry, User, WarRoomEvent
    from security import get_password_hash
else:
    from .database import AsyncSessionLocal, init_db
    from .models import Incident, RCAReport, Runbook, ServiceTelemetry, User, WarRoomEvent
    from .security import get_password_hash

logger = logging.getLogger(__name__)


def _days_ago(days: float, hours: float = 0) -> datetime:
    return datetime.now(UTC) - timedelta(days=days, hours=hours)


# --------------------------------------------------------------------- users
USERS = [
    # email, password, full_name, role
    ("lead@pulsesync.local", "Lead123!", "Avery Lead (Incident Lead)", "INCIDENT_LEAD"),
    ("responder@pulsesync.local", "Responder123!", "Riley Responder", "RESPONDER"),
    ("viewer@pulsesync.local", "Viewer123!", "Quinn Viewer", "VIEWER"),
    ("admin@example.com", "admin123", "Admin", "INCIDENT_LEAD"),
    ("responder@example.com", "responder123", "Responder", "RESPONDER"),
    ("viewer@example.com", "viewer123", "Viewer", "VIEWER"),
    # Demo-role login accounts used by the web UI role switcher (password "demo").
    ("viewer@pulsesync.demo", "demo", "Demo Viewer", "VIEWER"),
    ("responder@pulsesync.demo", "demo", "Demo Responder", "RESPONDER"),
    ("incident_lead@pulsesync.demo", "demo", "Demo Incident Lead", "INCIDENT_LEAD"),
]

# --------------------------------------------------------------- telemetry
# (service, hours_ago_of_snapshot, cpu, mem, latency_ms, error_rate, rps, health)
TELEMETRY = [
    ("auth-service", 48, 32, 45, 120, 0.2, 420, "HEALTHY"),
    ("auth-service", 0, 82, 71, 920, 4.8, 390, "DEGRADED"),
    ("payment-gateway", 72, 28, 40, 180, 0.1, 650, "HEALTHY"),
    ("payment-gateway", 0, 64, 58, 1860, 12.6, 610, "CRITICAL"),
    ("edge-ingress", 96, 22, 35, 45, 0.0, 5200, "HEALTHY"),
    ("edge-ingress", 0, 38, 44, 210, 1.9, 4800, "DEGRADED"),
    ("checkout-api", 24, 45, 52, 260, 0.6, 300, "HEALTHY"),
    ("user-service", 24, 30, 48, 140, 0.3, 380, "HEALTHY"),
    ("search-indexer", 24, 55, 63, 380, 0.9, 120, "HEALTHY"),
    ("notification-worker", 24, 25, 30, 90, 0.1, 900, "HEALTHY"),
]

# ----------------------------------------------------------------- runbooks
RUNBOOKS = [
    ("auth-service", "Auth token signing-key rotation failure",
     "Use when clients receive a spike of 401s immediately after a signing-key rotation.",
     ["Freeze further key rotations and announce in the war room.",
      "Verify the new public keys (JWKS) are published and reachable from every region.",
      "Roll back to the previous signing key and re-issue sessions.",
      "Check clock skew between auth-service nodes (< 60s) and token TTL config.",
      "Confirm 401 rate returns below 0.5% for 15 minutes before closing."],
     ["auth", "401", "jwt", "keys"]),
    ("auth-service", "Session store latency / failover",
     "Use when login latency p95 climbs above 800ms or session reads time out.",
     ["Check session store (Redis) primary health and replication lag.",
      "Fail over reads to the nearest healthy replica.",
      "Enable brief client-side session caching (60s) to shed load.",
      "Watch login p95 and error_rate; escalate to INCIDENT_LEAD if > 5% errors."],
     ["auth", "sessions", "redis", "latency"]),
    ("payment-gateway", "Payment authorisation failures / PSP timeouts",
     "Use when authorisation error_rate exceeds 2% or PSP latency p95 exceeds 1s.",
     ["Confirm PSP status page and whether the outage is provider-side.",
      "Enable idempotency-key replay protection before any retries.",
      "Shift traffic to the secondary PSP/region if errors persist > 10 minutes.",
      "Pause non-essential retries and increase circuit-breaker threshold temporarily.",
      "Reconcile pending authorisations against PSP webhooks before closing."],
     ["payments", "psp", "idempotency", "authorisation"]),
    ("payment-gateway", "Duplicate charges from webhook replays",
     "Use when duplicate payment webhooks or double-charge reports appear.",
     ["Stop the webhook consumer and snapshot the pending queue.",
      "Deduplicate by provider payment id + idempotency key.",
      "Refund confirmed duplicates and notify finance lead.",
      "Replay the cleaned queue at reduced rate."],
     ["payments", "webhooks", "duplicates"]),
    ("edge-ingress", "TLS certificate expiry at the edge",
     "Use when TLS handshake failures spike or a certificate is within 72h of expiry.",
     ["Identify the expiring certificate and affected hostnames.",
      "Issue/renew the certificate via the approved CA and stage it.",
      "Roll the new cert to the edge with a canary PoP first.",
      "Verify handshake success rate from external probes."],
     ["edge", "tls", "certificates"]),
    ("edge-ingress", "Edge rate-limit / WAF false positives",
     "Use when the WAF or rate limiter blocks legitimate traffic (sudden 403 spike).",
     ["Check which WAF rule / rate-limit bucket is firing and on which paths.",
      "Temporarily relax that single rule (do not disable the whole WAF).",
      "Confirm 403 rate and origin p95 recover; document the rule change."],
     ["edge", "waf", "ratelimit"]),
    ("checkout-api", "DB connection pool exhaustion",
     "Use when checkout-api threads block on DB connections and p95 latency climbs.",
     ["Check active DB connections per instance against the pool max.",
      "Kill long-running idle transactions holding connections.",
      "Temporarily raise pool size by 25% and restart rolling instances.",
      "Add a statement timeout if runaway queries are found."],
     ["checkout", "database", "pool"]),
    ("user-service", "Cache stampede after TTL expiry",
     "Use when user-service latency spikes as a hot cache key expires en masse.",
     ["Enable request coalescing / stale-while-revalidate for the hot key.",
      "Warm the cache in the background with jittered TTLs.",
      "Shed low-priority reads to protect the primary path."],
     ["users", "cache"]),
    ("search-indexer", "Index lag / disk pressure",
     "Use when search freshness lags or indexer disk exceeds 85%.",
     ["Check indexer disk usage and compaction backlog.",
      "Pause non-critical indexing consumers and compact segments.",
      "Verify freshness lag returns under 5 minutes."],
     ["search", "indexer", "disk"]),
]

# ------------------------------------------------------- historical incidents
# code, title, service, severity, days_ago_created, days_ago_resolved, description,
# rca{summary, root_cause, impact, remediation_steps, preventive_actions, confidence}
RESOLVED_INCIDENTS = [
    ("INC-1001", "Auth-service 401 spike after signing-key rotation", "auth-service", "SEV1", 42, 42,
     "Clients received a sudden wave of 401 responses minutes after a JWT signing-key rotation; login success rate fell to 61% for 38 minutes.",
     {"summary": "401 spike on auth-service following signing-key rotation.",
      "root_cause": "The new signing key was rolled out to auth-service before the corresponding public keys were published to the JWKS endpoint; three regions kept verifying against the previous key set and rejected newly issued tokens.",
      "impact": "Users in 3 regions could not stay logged in; ~18% of active sessions forced to re-authenticate repeatedly.",
      "remediation_steps": ["Froze further key rotations and declared SEV1.", "Published the new public keys to JWKS in all regions.", "Rolled back to the previous signing key, then re-issued the rotation in the correct order (publish keys first, then rotate).", "Verified 401 rate below 0.5% for 15 minutes."],
      "preventive_actions": ["Add a pre-rotation checklist step asserting JWKS contains the next key.", "Canary rotations to one region first.", "Alert on 401 rate > 2% for 5 minutes."],
      "confidence": 0.95}),
    ("INC-1002", "Payment-gateway duplicate charges from webhook replays", "payment-gateway", "SEV2", 35, 35,
     "A PSP webhook retry storm replayed settlement events; a missing idempotency check double-charged 214 customers.",
     {"summary": "Duplicate PSP webhook processing caused double charges.",
      "root_cause": "The webhook consumer acknowledged events before persisting the idempotency key; a consumer restart replayed the queue and re-processed settlement events that had already been charged.",
      "impact": "214 customers double-charged; refunds issued same day; finance reconciliation took 6 hours.",
      "remediation_steps": ["Stopped the webhook consumer and snapshotted the queue.", "Deduplicated by PSP payment id + idempotency key.", "Refunded confirmed duplicates and notified finance.", "Replayed the cleaned queue at reduced rate."],
      "preventive_actions": ["Persist idempotency key before acknowledgement.", "Add a duplicate-charge detector alert (same payment id charged twice).", "Game-day: replay a webhook batch in staging quarterly."],
      "confidence": 0.92}),
    ("INC-1003", "Edge-ingress TLS certificate expired at a PoP", "edge-ingress", "SEV1", 28, 28,
     "An edge PoP served an expired TLS certificate for 22 minutes; HTTPS handshakes failed for clients pinned to that PoP.",
     {"summary": "Expired TLS certificate served by one edge PoP.",
      "root_cause": "Certificate renewal automation fetched the new cert but the rollout to one PoP silently failed (stale config cache), leaving the expired cert in place.",
      "impact": "Elevated handshake failures (~4% of edge traffic) and browser warnings for affected users.",
      "remediation_steps": ["Identified the affected PoP via handshake-failure telemetry.", "Pushed the renewed certificate and cleared the stale config cache.", "Verified external probe handshake success across all PoPs."],
      "preventive_actions": ["Alert when any PoP serves a cert with < 7 days to expiry.", "Add post-rollout cert fingerprint verification per PoP.", "Run weekly expiry audits."],
      "confidence": 0.97}),
    ("INC-1004", "Checkout-api connection pool exhaustion during sale event", "checkout-api", "SEV3", 21, 21,
     "During a sale event, checkout-api exhausted its Postgres pool; p95 latency rose to 4s and ~3% of checkouts timed out.",
     {"summary": "DB connection pool exhaustion on checkout-api under sale-event load.",
      "root_cause": "A new reporting query inside the checkout transaction held connections for up to 90s; under sale traffic all pool slots were occupied by slow report queries.",
      "impact": "~3% checkout timeouts for 47 minutes; estimated conversion impact 0.8%.",
      "remediation_steps": ["Killed long-running idle report transactions.", "Raised pool size 25% as a stopgap.", "Moved the report query out of the checkout transaction and added a 5s statement timeout."],
      "preventive_actions": ["Pool utilisation alert at 80% for 5 minutes.", "Statement timeout guardrail in CI for transactional queries.", "Load-test checkout at 2x sale-event traffic."],
      "confidence": 0.9}),
    ("INC-1005", "User-service cache stampede after mass TTL expiry", "user-service", "SEV2", 14, 14,
     "A deploy reset cache TTLs to a identical value; simultaneous expiry stampeded the origin DB and user profile latency spiked.",
     {"summary": "Cache stampede on user-service after synchronised TTL expiry.",
      "root_cause": "All hot profile keys were written with the same 24h TTL during a cache warm-up, so they expired within the same minute and thousands of misses hit the origin at once.",
      "impact": "Profile p95 latency 2.8s for 31 minutes; origin DB CPU peaked at 96%.",
      "remediation_steps": ["Enabled stale-while-revalidate and request coalescing.", "Re-warmed cache with jittered TTLs (24h +/- 4h).", "Shed low-priority profile reads until origin recovered."],
      "preventive_actions": ["Mandatory TTL jitter for warmed keys.", "Cache hit-ratio alert below 85%.", "Stampede game-day test each quarter."],
      "confidence": 0.89}),
    ("INC-1006", "Search-indexer disk pressure delayed index freshness", "search-indexer", "SEV4", 7, 7,
     "Indexer disk reached 93%; segment compaction stalled and search results lagged real-time data by up to 3 hours.",
     {"summary": "Disk pressure stalled search-indexer compaction.",
      "root_cause": "Deleted-document tombstones accumulated because the compaction job was paused during a deploy and never resumed; disk filled and merges stopped.",
      "impact": "Search freshness lag up to 3 hours; no user-facing errors, degraded result relevance.",
      "remediation_steps": ["Resumed compaction and purged tombstoned segments.", "Freed disk below 75% and verified freshness lag < 5 minutes.", "Backfilled missed documents."],
      "preventive_actions": ["Disk alert at 80% and compaction-lag alert.", "Compaction heartbeat check in the deploy pipeline."],
      "confidence": 0.94}),
]

OPEN_INCIDENTS = [
    ("INC-2001", "Elevated payment authorisation failures on payment-gateway", "payment-gateway", "SEV1", 0.05,
     "Authorisation error rate on payment-gateway has climbed to ~12% with p95 latency near 1.9s over the last 20 minutes. Checkout success is dropping; PSP status is not yet confirmed."),
    ("INC-2002", "Intermittent login latency spikes on auth-service", "auth-service", "SEV2", 0.08,
     "Login p95 latency on auth-service intermittently exceeds 900ms with error rate around 5%. Some users report repeated login attempts timing out, then succeeding on retry."),
]


async def seed_database(force: bool = False) -> dict:
    await init_db()
    async with AsyncSessionLocal() as db:
        existing_users = (await db.execute(select(func.count()).select_from(User))).scalar() or 0
        existing_incidents = (await db.execute(select(func.count()).select_from(Incident))).scalar() or 0
        if (existing_users or existing_incidents) and not force:
            logger.info("Seed skipped: database already populated (users=%s incidents=%s)", existing_users, existing_incidents)
            return {"skipped": True, "users": int(existing_users), "incidents": int(existing_incidents)}

        if force:
            for model in (WarRoomEvent, RCAReport, Incident, ServiceTelemetry, Runbook, User):
                await db.execute(model.__table__.delete())
            await db.commit()

        users: dict[str, User] = {}
        for email, password, full_name, role in USERS:
            user = User(email=email, full_name=full_name, hashed_password=get_password_hash(password), role=role)
            db.add(user)
            users[email] = user
        await db.flush()
        lead = users["lead@pulsesync.local"]
        responder = users["responder@pulsesync.local"]

        for service, hours_ago, cpu, mem, latency, errors, rps, health in TELEMETRY:
            stamp = _days_ago(0, hours=hours_ago) if hours_ago < 24 else _days_ago(hours_ago / 24)
            db.add(ServiceTelemetry(
                service=service, cpu_percent=cpu, memory_percent=mem, latency_ms=latency,
                error_rate=errors, throughput_rps=rps, health_status=health,
                payload={"source": "seed"}, created_at=stamp, updated_at=stamp,
            ))

        for service, title, content, steps, tags in RUNBOOKS:
            db.add(Runbook(service=service, title=title, content=content, steps=steps, tags=tags))
        await db.flush()

        def events_for(incident: Incident, messages: list[tuple[int, User | None, str, str]]) -> None:
            """messages: (minutes_after_creation, actor, event_type, content)"""
            for minutes, actor, event_type, content in messages:
                db.add(WarRoomEvent(
                    incident_id=incident.id,
                    actor_id=actor.id if actor else None,
                    actor_label=actor.email if actor else "system",
                    actor_role=actor.role if actor else "SYSTEM",
                    event_type=event_type,
                    content=content,
                    payload={},
                    created_at=incident.created_at + timedelta(minutes=minutes),
                ))

        for code, title, service, severity, created_days, resolved_days, description, rca in RESOLVED_INCIDENTS:
            incident = Incident(
                code=code, title=title, description=description, service=service,
                severity=severity, status="RESOLVED", root_cause=rca["root_cause"],
                created_by=lead.id, assigned_to=responder.id,
                created_at=_days_ago(created_days), updated_at=_days_ago(resolved_days),
                resolved_at=_days_ago(resolved_days),
            )
            db.add(incident)
            await db.flush()
            db.add(RCAReport(
                incident_id=incident.id, created_by=lead.id, provider="seed", model="seed-historical",
                summary=rca["summary"], root_cause=rca["root_cause"], impact=rca["impact"],
                remediation_steps=rca["remediation_steps"], preventive_actions=rca["preventive_actions"],
                confidence=rca["confidence"],
                tool_calls=[{"tool": t, "status": "completed"} for t in
                            ("search_historical_incidents", "get_service_telemetry", "fetch_runbooks")],
                report={**rca, "provider": "seed"},
                created_at=_days_ago(resolved_days),
            ))
            events_for(incident, [
                (0, None, "SYSTEM", f"Incident {code} created from an automated alert on {service}."),
                (4, responder, "MESSAGE", "War room opened; investigating telemetry and recent changes."),
                (18, lead, "MESSAGE", "Root cause identified — see the attached RCA report."),
                (25, lead, "STATUS_CHANGE", "Incident marked RESOLVED after verification."),
            ])

        for code, title, service, severity, age_days_fraction, description in OPEN_INCIDENTS:
            incident = Incident(
                code=code, title=title, description=description, service=service,
                severity=severity, status="OPEN", created_by=responder.id, assigned_to=responder.id,
                created_at=_days_ago(age_days_fraction), updated_at=_days_ago(age_days_fraction),
            )
            db.add(incident)
            await db.flush()
            events_for(incident, [
                (0, None, "SYSTEM", f"Incident {code} created from an automated alert on {service}."),
                (2, responder, "MESSAGE", "Ack — pulling telemetry and checking recent deploys."),
            ])

        await db.commit()
        counts = {
            "skipped": False,
            "users": len(USERS),
            "incidents": len(RESOLVED_INCIDENTS) + len(OPEN_INCIDENTS),
            "resolved_incidents": len(RESOLVED_INCIDENTS),
            "open_incidents": len(OPEN_INCIDENTS),
            "telemetry": len(TELEMETRY),
            "runbooks": len(RUNBOOKS),
        }
        logger.info("Seed complete: %s", counts)
        return counts


async def seed_if_empty() -> dict:
    """Auto-run hook used by the app lifespan: seed only when the DB is empty."""
    return await seed_database(force=False)


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Seed PulseSync demo data")
    parser.add_argument("--force", action="store_true", help="wipe existing data and re-seed")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    print(asyncio.run(seed_database(force=args.force)))
