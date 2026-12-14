import type { Incident, RcaReport, TimelineEvent } from './types'

/**
 * Local demo dataset, used only when the backend on localhost:8000 is
 * unreachable. The UI labels this state explicitly ("Backend offline").
 */
export const DEMO_INCIDENTS: Incident[] = [
  {
    id: 'inc-1042',
    title: 'payments-api connection pool exhaustion — checkout failures',
    description:
      'Checkout success rate dropped to 81%. p99 latency on POST /charge spiked from 420ms to 3.8s after the 14:02 deploy. Field team reports gateway timeouts from the retail edge cluster.',
    severity: 'SEV1',
    service: 'payments-api',
    status: 'INVESTIGATING',
    photoUrl: 'https://picsum.photos/seed/pulsesync-gateway/1200/700',
    latitude: 37.7749,
    longitude: -122.4194,
    createdAt: new Date(Date.now() - 1000 * 60 * 24).toISOString(),
    reporter: 'field.ops.mchenry',
  },
  {
    id: 'inc-1041',
    title: 'auth-service token refresh storm after IdP maintenance',
    description:
      'Refresh-token endpoint returning 429s at 6x baseline. Users report forced logouts. Suspect clock-skew between auth pods and the IdP.',
    severity: 'SEV2',
    service: 'auth-service',
    status: 'MITIGATING',
    photoUrl: 'https://picsum.photos/seed/pulsesync-auth/1200/700',
    latitude: 40.7128,
    longitude: -74.006,
    createdAt: new Date(Date.now() - 1000 * 60 * 58).toISOString(),
    reporter: 'sre.oncall',
  },
  {
    id: 'inc-1039',
    title: 'checkout-web CDN cache purge loop on /cart',
    description:
      'Origin shield seeing repeated invalidations for /cart. Cache hit ratio fell from 96% to 61%. No customer impact yet; burn-rate alert firing.',
    severity: 'SEV3',
    service: 'checkout-web',
    status: 'OPEN',
    photoUrl: 'https://picsum.photos/seed/pulsesync-cdn/1200/700',
    latitude: 51.5074,
    longitude: -0.1278,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 3).toISOString(),
    reporter: 'edge.watch',
  },
  {
    id: 'inc-1036',
    title: 'postgres-primary replication lag > 45s',
    description:
      'Primary-to-replica lag breached 45s during nightly backfill. Read replicas serving stale inventory. Paused the backfill job.',
    severity: 'SEV2',
    service: 'postgres-primary',
    status: 'OPEN',
    latitude: 35.6762,
    longitude: 139.6503,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 6).toISOString(),
    reporter: 'db.oncall',
  },
  {
    id: 'inc-1031',
    title: 'ingress TLS handshake failures in eu-west-1',
    description:
      'Intermittent TLS handshake resets on ingress pods. Correlates with node rotation in eu-west-1a.',
    severity: 'SEV3',
    service: 'kubernetes-ingress',
    status: 'RESOLVED',
    photoUrl: 'https://picsum.photos/seed/pulsesync-ingress/1200/700',
    latitude: 53.3498,
    longitude: -6.2603,
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 26).toISOString(),
    reporter: 'platform.team',
  },
]

export function demoTimelineFor(incident: Incident): TimelineEvent[] {
  const t0 = incident.createdAt ?? new Date().toISOString()
  return [
    {
      id: `${incident.id}-ev1`,
      incidentId: incident.id,
      type: 'FIELD_UPDATE',
      content: `Field team on site at ${incident.service}. Uploaded first photo and confirmed customer impact matches the alert.`,
      author: incident.reporter ?? 'field.ops',
      role: 'RESPONDER',
      createdAt: t0,
    },
    {
      id: `${incident.id}-ev2`,
      incidentId: incident.id,
      type: 'NOTE',
      content: 'Correlation check: error onset lines up with the most recent deploy window. Pulling deploy diffs and golden-signal dashboards now.',
      author: 'sre.oncall',
      role: 'RESPONDER',
      createdAt: new Date(new Date(t0).getTime() + 1000 * 60 * 9).toISOString(),
    },
    {
      id: `${incident.id}-ev3`,
      incidentId: incident.id,
      type: 'NOTE',
      content: 'Mitigation candidate identified. Waiting on RCA agent evidence before recommending a rollback; hold traffic shift for now.',
      author: 'incident.lead',
      role: 'INCIDENT_LEAD',
      createdAt: new Date(new Date(t0).getTime() + 1000 * 60 * 17).toISOString(),
    },
  ]
}

export interface SimulatedToolCall {
  toolName: string
  args: Record<string, unknown>
  outputSummary: string
}

export const SIMULATED_TOOL_CALLS: SimulatedToolCall[] = [
  {
    toolName: 'query_golden_metrics',
    args: { service: 'payments-api', window: '30m', signals: ['latency_p99', 'error_rate', 'saturation'] },
    outputSummary: 'p99 latency 420ms → 3.8s, 5xx rate 12.4%, DB connection saturation at 100% since 14:02 UTC.',
  },
  {
    toolName: 'search_logs',
    args: { service: 'payments-api', query: 'pool exhausted OR timeout', limit: 200 },
    outputSummary: '214 matching log lines: "connection pool171 wait queue full" — requests timing out after 30s waiting for a connection.',
  },
  {
    toolName: 'inspect_recent_deploys',
    args: { service: 'payments-api', since: '2h' },
    outputSummary: 'Deploy payments-api@v2.14.1 at 14:02 UTC changed DB pool max from 100 → 10 (config PR #4821).',
  },
  {
    toolName: 'correlate_incidents',
    args: { service: 'payments-api', window: '24h' },
    outputSummary: 'No matching prior incidents in 24h. Blast radius: checkout-api callers reporting timeout cascades.',
  },
]

export const SIMULATED_RCA_REPORT: RcaReport = {
  status: 'DRAFT',
  rootCause:
    'Deploy payments-api@v2.14.1 (PR #4821) lowered the Postgres connection-pool maximum from 100 to 10. Under normal checkout concurrency the pool saturates instantly, so requests queue for 30s and time out — matching the 14:02 error onset exactly.',
  confidence: 94,
  recommendedRunbook:
    'RB-PAYMENTS-POOL-01 · Restore pool max to 100 via config hotfix, roll pods in eu-west-1, then watch pool saturation <70% for 15m before closing. Rollback to v2.14.0 if saturation does not recover.',
  mitigation: 'Config hotfix: db.pool.max = 100 (RB-PAYMENTS-POOL-01)',
}
