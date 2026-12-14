import type {
  Incident, IncidentStatus, LoginResult, RcaReport, Role, Severity, TimelineEvent, WsEvent,
} from './types'

export const API_BASE =
  (import.meta.env?.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || 'http://localhost:8000'
export const WS_BASE =
  (import.meta.env?.VITE_WS_BASE_URL as string | undefined)?.replace(/\/$/, '') || 'ws://localhost:8000'

export const TOKEN_KEY = 'pulsesync_token'
export const ROLE_KEY = 'pulsesync_role'

const pick = (obj: Record<string, any>, keys: string[]) => {
  for (const k of keys) if (obj?.[k] !== undefined && obj?.[k] !== null && obj?.[k] !== '') return obj[k]
  return undefined
}
const asNum = (v: unknown) => {
  const n = typeof v === 'number' ? v : v != null ? Number(v) : NaN
  return Number.isFinite(n) ? n : undefined
}
const normSeverity = (v: unknown): Severity => {
  const s = String(v ?? '').toUpperCase().replace(/[\s_-]/g, '')
  if (s.includes('SEV1') || s === '1' || s.includes('CRITICAL')) return 'SEV1'
  if (s.includes('SEV2') || s === '2' || s.includes('HIGH') || s.includes('MAJOR')) return 'SEV2'
  return 'SEV3'
}
const normStatus = (v: unknown): IncidentStatus => {
  const s = String(v ?? '').toUpperCase()
  if (['INVESTIGATING', 'IN_PROGRESS', 'ACKNOWLEDGED'].includes(s)) return 'INVESTIGATING'
  if (['MITIGATING', 'MITIGATION'].includes(s)) return 'MITIGATING'
  if (['RESOLVED', 'FIXED'].includes(s)) return 'RESOLVED'
  if (['CLOSED', 'DONE'].includes(s)) return 'CLOSED'
  return 'OPEN'
}
export const normalizeConfidence = (v: unknown): number => {
  const n = asNum(v) ?? 0
  const pct = n <= 1 ? n * 100 : n
  return Math.max(0, Math.min(100, Math.round(pct)))
}

/* ------------------------------- de-duplication --------------------------------
   Every list that grows from an API response or a WebSocket message is kept
   unique by `id`: first occurrence wins, original order is preserved, and
   items without an id are always kept (they cannot be proven duplicates). */

/** Remove later occurrences of an already-seen `id`. */
export function dedupeById<T extends { id?: string | null }>(items: readonly T[]): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const item of items) {
    if (item.id) {
      const id = String(item.id)
      if (seen.has(id)) continue
      seen.add(id)
    }
    out.push(item)
  }
  return out
}

/** Append `incoming` only when no existing item already carries its `id`. */
export function appendUniqueById<T extends { id?: string | null }>(prev: readonly T[], incoming: T): T[] {
  if (incoming.id && prev.some((x) => x.id === incoming.id)) return [...prev]
  return [...prev, incoming]
}

/** React list key: stable `id` when present, otherwise the row index. */
export const keyExtractor = <T extends { id?: string | null }>(item: T, idx: number): string =>
  item.id || String(idx)

/* ---------------------------------- normalizers ---------------------------------- */

/**
 * Resolve a backend media path against the API origin. Uploads are served
 * as relative URLs ("/uploads/11/abc.jpg") by the API on :8000 — used as-is
 * from the :5173 dev origin they 404, which is why field photos vanished.
 */
export function resolveMediaUrl(url?: string | null): string | undefined {
  if (!url) return undefined
  const u = String(url)
  if (/^(https?:|blob:|data:)/i.test(u)) return u
  return u.startsWith('/') ? `${API_BASE}${u}` : `${API_BASE}/${u}`
}

function payloadMedia(payload: any): { mediaUrl?: string; mediaName?: string } {
  if (!payload || typeof payload !== 'object') return {}
  const url = resolveMediaUrl(pick(payload, ['url', 'media_url', 'mediaUrl', 'photo_url', 'image_url', 'file_url']))
  const name = pick(payload, ['filename', 'file_name', 'name'])
  // Only defined keys, so spreading a second payload can't clobber the first.
  return {
    ...(url ? { mediaUrl: url } : {}),
    ...(name ? { mediaName: String(name) } : {}),
  }
}

export function normalizeIncident(raw: any): Incident {
  const r = raw?.incident ?? raw ?? {}
  return {
    id: String(pick(r, ['id', 'incident_id', 'incidentId', '_id']) ?? ''),
    title: String(pick(r, ['title', 'name', 'summary', 'subject']) ?? 'Untitled incident'),
    description: pick(r, ['description', 'details', 'body']),
    severity: normSeverity(pick(r, ['severity', 'sev', 'priority'])),
    service: String(pick(r, ['service', 'service_name', 'serviceName', 'component']) ?? 'unknown-service'),
    status: normStatus(pick(r, ['status', 'state'])),
    photoUrl: resolveMediaUrl(pick(r, ['photo_url', 'photoUrl', 'image_url', 'imageUrl', 'photo', 'image'])),
    latitude: asNum(pick(r, ['latitude', 'lat'])),
    longitude: asNum(pick(r, ['longitude', 'lng', 'lon', 'long'])),
    createdAt: pick(r, ['created_at', 'createdAt', 'timestamp', 'created']),
    reporter: pick(r, ['reporter', 'reported_by', 'created_by', 'author']),
  }
}

export function normalizeRcaReport(raw: any, incidentId?: string): RcaReport | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw.rcaReport ?? raw.rca_report ?? raw.report ?? raw.payload ?? raw.data ?? raw
  const rootCause = pick(r, ['rootCause', 'root_cause', 'rootcause', 'cause', 'summary', 'analysis'])
  if (!rootCause) return undefined
  const statusRaw = String(pick(r, ['status', 'state', 'decision']) ?? 'DRAFT').toUpperCase()
  return {
    id: pick(r, ['id', 'report_id', 'rca_id']),
    incidentId: pick(r, ['incident_id', 'incidentId']) ?? incidentId,
    status: statusRaw.includes('APPROV') ? 'APPROVED' : statusRaw.includes('REJECT') ? 'REJECTED' : 'DRAFT',
    rootCause: String(rootCause),
    confidence: normalizeConfidence(pick(r, ['confidence', 'confidence_score', 'confidenceScore'])),
    recommendedRunbook: String(
      pick(r, ['recommendedRunbook', 'recommended_runbook', 'runbook']) ?? 'See linked runbook.',
    ),
    mitigation: pick(r, ['mitigation', 'recommended_mitigation', 'recommendation']),
  }
}

export function normalizeTimelineEvent(raw: any): TimelineEvent {
  const p = raw?.payload ?? raw?.data ?? raw ?? {}
  const type = String(pick(p, ['type', 'event_type', 'eventType', 'kind']) ?? raw?.type ?? 'NOTE').toUpperCase()
  const report = type.includes('RCA') ? normalizeRcaReport(p) ?? normalizeRcaReport(raw) : normalizeRcaReport(p)
  return {
    // Real id lives on the envelope, not inside payload — check raw first
    // so re-fetched/re-delivered events dedupe by their true id.
    id: String(pick(raw, ['id', 'event_id', 'event_uuid', '_id']) ?? pick(p, ['id', 'event_id', '_id']) ?? `${Date.now()}-${Math.random()}`),
    incidentId: pick(raw, ['incident_id', 'incidentId']) ?? pick(p, ['incident_id', 'incidentId']),
    type,
    content: String(pick(p, ['content', 'body', 'message', 'text', 'note', 'summary']) ?? ''),
    author: pick(p, ['author', 'author_name', 'actor_label', 'actor', 'actorLabel', 'user', 'created_by', 'reporter']),
    role: pick(p, ['role', 'author_role', 'actor_role', 'actorRole']),
    createdAt: pick(p, ['created_at', 'createdAt', 'timestamp']),
    toolName: pick(p, ['toolName', 'tool_name', 'tool']),
    toolCallId: pick(p, ['toolCallId', 'tool_call_id', 'call_id']),
    args: pick(p, ['arguments', 'args', 'input', 'params']),
    outputSummary: pick(p, ['outputSummary', 'output_summary', 'output', 'result']),
    rcaReport: report,
    ...payloadMedia(p),
    ...payloadMedia(raw?.payload),
  }
}

export function normalizeWsEvent(rawAny: any): WsEvent | null {
  if (rawAny == null) return null
  if (typeof rawAny === 'string') {
    try { return normalizeWsEvent(JSON.parse(rawAny)) }
    catch { return { type: 'MESSAGE', content: rawAny, raw: { message: rawAny } } }
  }
  if (typeof rawAny !== 'object') return null
  const raw = rawAny as Record<string, any>
  const p: Record<string, any> = (raw.payload ?? raw.data ?? raw) as Record<string, any>
  const type = String(
    pick(p, ['type', 'event_type', 'eventType']) ?? pick(raw, ['type', 'event', 'event_type']) ?? 'MESSAGE',
  ).toUpperCase()
  const report = normalizeRcaReport(p) ?? normalizeRcaReport(raw)
  const incidentRaw = p.incident ?? raw.incident
  return {
    id: pick(p, ['id', 'event_id', 'eventId', '_id']) ?? pick(raw, ['id', 'event_id', 'eventId', '_id']),
    type,
    incidentId: pick(p, ['incident_id', 'incidentId']) ?? pick(raw, ['incident_id', 'incidentId']),
    content: pick(p, ['content', 'body', 'message', 'text']),
    author: pick(p, ['author', 'author_name', 'actor_label', 'actor', 'actorLabel', 'user', 'created_by']),
    role: pick(p, ['role', 'author_role', 'actor_role', 'actorRole']),
    createdAt: pick(p, ['created_at', 'createdAt', 'timestamp']),
    toolName: pick(p, ['toolName', 'tool_name', 'tool']),
    toolCallId: pick(p, ['toolCallId', 'tool_call_id', 'call_id']),
    args: pick(p, ['arguments', 'args', 'input', 'params']),
    outputSummary: pick(p, ['outputSummary', 'output_summary', 'output', 'result']),
    status: pick(p, ['status']),
    severity: pick(p, ['severity']),
    service: pick(p, ['service', 'service_name']),
    title: pick(p, ['title', 'name']),
    rcaReport: report ?? (type.includes('RCA') ? normalizeRcaReport(raw) : undefined),
    incident: incidentRaw ? normalizeIncident(incidentRaw) : undefined,
    ...payloadMedia(p),
    ...payloadMedia(raw.payload),
    raw,
  }
}

/* ------------------------------------ HTTP ------------------------------------ */

function authHeaders(token?: string | null): Record<string, string> {
  const t = token ?? localStorage.getItem(TOKEN_KEY)
  return t ? { Authorization: `Bearer ${t}` } : {}
}

export async function apiRequest<T = any>(
  path: string,
  init: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const { token, headers, body, ...rest } = init
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData
  const res = await fetch(`${API_BASE}${path}`, {
    ...rest,
    headers: {
      ...(isForm ? {} : { 'Content-Type': 'application/json' }),
      ...authHeaders(token),
      ...(headers as Record<string, string> | undefined),
    },
    body,
  })
  if (!res.ok) {
    let detail = ''
    try { detail = (await res.clone().json())?.detail ?? '' } catch { /* ignore */ }
    throw new Error(`${res.status} ${res.statusText}${detail ? `: ${detail}` : ''} (${path})`)
  }
  if (res.status === 204) return undefined as T
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}

/** Try several candidate routes; first success wins. */
async function tryRoutes<T>(
  attempts: Array<() => Promise<T>>,
): Promise<T> {
  let lastErr: unknown
  for (const a of attempts) {
    try { return await a() } catch (e) { lastErr = e }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Request failed')
}

/* ------------------------------------ auth ------------------------------------ */

const DEMO_EMAIL: Record<Role, string> = {
  VIEWER: 'viewer@pulsesync.demo',
  RESPONDER: 'responder@pulsesync.demo',
  INCIDENT_LEAD: 'incident_lead@pulsesync.demo',
}

export async function loginAsRole(role: Role): Promise<LoginResult> {
  const slug = role.toLowerCase()
  // The real backend seeds exactly these demo accounts for the role switcher
  // (UserLogin = {email, password}); the extra shapes are fallbacks for
  // other backends that key the demo login off `role` or `username` only.
  const payloads: Record<string, string>[] = [
    { email: DEMO_EMAIL[role], password: 'demo' },
    { email: DEMO_EMAIL[role], password: 'demo', role },
    { role },
    { username: slug, password: 'demo', role },
  ]
  for (const payload of payloads) {
    try {
      const data = await apiRequest<any>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
        token: null,
      })
      const token = pick(data ?? {}, ['access_token', 'accessToken', 'token', 'jwt', 'id_token'])
      if (token) return { token: String(token), role, offline: false }
      // Backend accepted the login but returned no token field we recognize:
      // synthesize a session token so the demo role switch still succeeds.
      return { token: `session.${role}`, role, offline: false }
    } catch {
      // try next payload shape / fall through to offline demo session
    }
  }
  // Backend unreachable (nothing listening on localhost:8000) — local demo session.
  return { token: `demo-token-${slug}`, role, offline: true }
}

/* --------------------------------- incidents ---------------------------------- */

export async function fetchIncidents(): Promise<Incident[]> {
  const data = await apiRequest<any>('/api/incidents')
  const list = Array.isArray(data) ? data : data?.incidents ?? data?.items ?? data?.data ?? []
  return dedupeById((Array.isArray(list) ? list : []).map(normalizeIncident).filter((i) => i.id))
}

export async function fetchIncident(id: string): Promise<Incident> {
  const data = await apiRequest<any>(`/api/incidents/${encodeURIComponent(id)}`)
  return normalizeIncident(data)
}

export interface CreateIncidentInput {
  title: string
  description?: string
  severity: Severity
  service: string
  status?: IncidentStatus
  photoUrl?: string
  latitude?: number
  longitude?: number
}

export async function createIncident(input: CreateIncidentInput): Promise<Incident> {
  const data = await apiRequest<any>('/api/incidents', {
    method: 'POST',
    body: JSON.stringify({
      title: input.title,
      description: input.description ?? '',
      severity: input.severity,
      service: input.service,
      status: input.status ?? 'OPEN',
      photo_url: input.photoUrl,
      latitude: input.latitude,
      longitude: input.longitude,
    }),
  })
  return normalizeIncident(data)
}

/**
 * Upload a field photo to an existing incident (multipart). The backend
 * stores it under /uploads/{id}/…, publishes a FILE_UPLOAD war-room event,
 * and returns {url}. The server-relative url is resolved against :8000.
 * Note: the backend does not set incident.photo_url on upload — the photo
 * reaches the UI via that FILE_UPLOAD timeline event.
 */
export async function uploadIncidentPhoto(id: string, file: File): Promise<string | undefined> {
  const form = new FormData()
  form.append('file', file)
  const data = await apiRequest<any>(`/api/incidents/${id}/uploads`, { method: 'POST', body: form })
  return resolveMediaUrl(data?.url)
}

export async function updateIncidentStatus(id: string, status: IncidentStatus): Promise<void> {
  await tryRoutes([
    () => apiRequest(`/api/incidents/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    () => apiRequest(`/api/incidents/${id}`, { method: 'PUT', body: JSON.stringify({ status }) }),
    () => apiRequest(`/api/incidents/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) }),
  ])
}

export async function fetchTimeline(id: string): Promise<TimelineEvent[]> {
  const data = await tryRoutes<any>([
    () => apiRequest(`/api/incidents/${id}/timeline`),
    () => apiRequest(`/api/incidents/${id}/events`),
    () => apiRequest(`/api/incidents/${id}/notes`),
    () => apiRequest(`/api/incidents/${id}`),
  ])
  const list = Array.isArray(data)
    ? data
    : data?.timeline ?? data?.events ?? data?.notes ?? data?.updates ?? []
  return dedupeById((Array.isArray(list) ? list : []).map(normalizeTimelineEvent))
}

export async function addNote(id: string, content: string): Promise<TimelineEvent | undefined> {
  try {
    const data = await tryRoutes<any>([
      () => apiRequest(`/api/incidents/${id}/notes`, { method: 'POST', body: JSON.stringify({ content, body: content, message: content }) }),
      () => apiRequest(`/api/incidents/${id}/timeline`, { method: 'POST', body: JSON.stringify({ type: 'NOTE', content }) }),
    ])
    return data ? normalizeTimelineEvent(data) : undefined
  } catch {
    return undefined
  }
}

/* ------------------------------------- RCA ------------------------------------ */

export async function fetchRcaReport(id: string): Promise<RcaReport | undefined> {
  try {
    const data = await tryRoutes<any>([
      () => apiRequest(`/api/incidents/${id}/rca`),
      () => apiRequest(`/api/incidents/${id}/rca-report`),
    ])
    return normalizeRcaReport(data, id)
  } catch {
    return undefined
  }
}

/**
 * Kick off autonomous RCA. Returns a synchronously-returned report if the
 * backend sends one in the HTTP response; otherwise the report is expected
 * to stream in over the WebSocket (AGENT_TOOL_CALL / RCA_REPORT events).
 * Throws when the backend is unreachable so the caller can run its
 * clearly-labelled local simulation fallback.
 */
export async function runRca(id: string): Promise<RcaReport | undefined> {
  const data = await tryRoutes<any>([
    () => apiRequest(`/api/incidents/${id}/rca/run`, { method: 'POST', body: JSON.stringify({}) }),
    () => apiRequest(`/api/incidents/${id}/run-rca`, { method: 'POST', body: JSON.stringify({}) }),
    () => apiRequest(`/api/incidents/${id}/rca`, { method: 'POST', body: JSON.stringify({}) }),
  ])
  return normalizeRcaReport(data, id)
}

export async function decideRca(id: string, decision: 'approve' | 'reject'): Promise<void> {
  await tryRoutes([
    () => apiRequest(`/api/incidents/${id}/rca/${decision}`, { method: 'POST', body: JSON.stringify({}) }),
    () => apiRequest(`/api/incidents/${id}/rca/decide`, {
      method: 'POST',
      body: JSON.stringify({ decision, status: decision === 'approve' ? 'APPROVED' : 'REJECTED' }),
    }),
    () => apiRequest(`/api/incidents/${id}/rca`, {
      method: 'PATCH',
      body: JSON.stringify({ status: decision === 'approve' ? 'APPROVED' : 'REJECTED' }),
    }),
  ])
}
