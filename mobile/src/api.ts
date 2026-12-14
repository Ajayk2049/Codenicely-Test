import * as FileSystem from 'expo-file-system/legacy';

import { ROLE_LOGIN_CREDENTIALS } from './config';
import type { CreateIncidentInput, Incident, Role, TimelineEvent } from './types';

/**
 * Normalize a user-typed backend URL.
 * Accepts: "10.0.2.2:8000", "192.168.1.42:8000", "http://192.168.1.42:8000/",
 *          "ws://192.168.1.42:8000" (converted back to http).
 */
export function normalizeBaseUrl(raw: string): string {
  let url = raw.trim().replace(/\/+$/, '');
  if (!url) return '';
  url = url.replace(/^ws:\/\//i, 'http://').replace(/^wss:\/\//i, 'https://');
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  return url.replace(/\/+$/, '');
}

/**
 * http://host:8000 -> ws://host:8000/ws/incidents/{id} (https -> wss).
 * React Native WebSockets can't send headers, and the backend reads the JWT
 * from the `token` query param — append it when we have one.
 */
export function incidentWsUrl(
  baseUrl: string,
  incidentId: string | number,
  token?: string | null,
): string {
  const wsBase = normalizeBaseUrl(baseUrl)
    .replace(/^http:\/\//i, 'ws://')
    .replace(/^https:\/\//i, 'wss://');
  const path = `${wsBase}/ws/incidents/${encodeURIComponent(String(incidentId))}`;
  return token ? `${path}?token=${encodeURIComponent(token)}` : path;
}

/** Authorization header for authenticated calls (empty when logged out). */
export function authHeaders(token?: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Flatten a FastAPI error body (`detail` string or validation array) to text. */
async function errorDetail(res: Response): Promise<string> {
  try {
    const data = (await res.clone().json()) as { detail?: unknown };
    if (typeof data?.detail === 'string') return data.detail;
    if (Array.isArray(data?.detail)) {
      return data.detail
        .map((d) => (d && typeof d === 'object' ? ((d as { msg?: string }).msg ?? JSON.stringify(d)) : String(d)))
        .join('; ');
    }
  } catch {
    /* non-JSON error body — fall through to status text */
  }
  return res.statusText || 'request failed';
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${ms}ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface LoginResult {
  accessToken: string;
  role: Role;
}

/**
 * Real JWT login: POST {baseUrl}/api/auth/login with the seeded demo
 * credentials for the tapped role. Returns the access_token; throws a
 * descriptive Error (status + backend detail) on any failure so the login
 * screen can show it in a banner instead of silently continuing unauthenticated.
 */
export async function loginAsRole(baseUrl: string, role: Role, timeoutMs = 10000): Promise<LoginResult> {
  const { email, password } = ROLE_LOGIN_CREDENTIALS[role];
  const url = `${normalizeBaseUrl(baseUrl)}/api/auth/login`;
  let res: Response;
  try {
    res = await withTimeout(
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email, password }),
      }),
      timeoutMs,
    );
  } catch (e) {
    throw new Error(
      `POST /api/auth/login to ${url} failed: ${(e as Error).message}. ` +
        'Is the backend running and is the Backend URL correct?',
    );
  }
  if (!res.ok) {
    throw new Error(`POST /api/auth/login failed (${res.status}): ${await errorDetail(res)}`);
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const token = data.access_token ?? data.accessToken ?? data.token;
  if (typeof token !== 'string' || !token) {
    throw new Error('POST /api/auth/login succeeded but returned no access_token');
  }
  return { accessToken: token, role };
}

function asIncidentArray(data: unknown): Incident[] {
  if (Array.isArray(data)) return data as Incident[];
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(obj.incidents)) return obj.incidents as Incident[];
    if (Array.isArray(obj.items)) return obj.items as Incident[];
  }
  return [];
}

export async function fetchIncidents(baseUrl: string, token?: string | null): Promise<Incident[]> {
  const res = await fetch(`${normalizeBaseUrl(baseUrl)}/api/incidents`, {
    headers: { Accept: 'application/json', ...authHeaders(token) },
  });
  if (!res.ok) throw new Error(`GET /api/incidents failed (${res.status}): ${await errorDetail(res)}`);
  return dedupeById(asIncidentArray(await res.json().catch(() => [])));
}

export async function fetchIncidentEvents(
  baseUrl: string,
  incidentId: string | number,
  token?: string | null,
): Promise<TimelineEvent[]> {
  const res = await fetch(
    `${normalizeBaseUrl(baseUrl)}/api/incidents/${encodeURIComponent(String(incidentId))}/events`,
    { headers: { Accept: 'application/json', ...authHeaders(token) } },
  );
  if (!res.ok) throw new Error(`GET events failed (${res.status})`);
  const data: unknown = await res.json().catch(() => []);
  if (Array.isArray(data)) return dedupeById(data as TimelineEvent[]);
  if (data && typeof data === 'object' && Array.isArray((data as { events?: unknown }).events)) {
    return dedupeById((data as { events: TimelineEvent[] }).events);
  }
  return [];
}

/**
 * Create an incident in two steps (this backend's contract):
 *  1. POST /api/incidents with a JSON body (IncidentCreate) → 201 + the incident.
 *  2. If a photo is attached, upload it to POST /api/incidents/{id}/uploads via
 *     expo-file-system's FileSystem.uploadAsync (native multipart upload —
 *     bypasses React Native fetch body handling entirely).
 * Both calls send Authorization: Bearer <token>.
 */
export async function createIncident(
  baseUrl: string,
  input: CreateIncidentInput,
  token?: string | null,
): Promise<Incident> {
  const base = normalizeBaseUrl(baseUrl);

  // 1) JSON create.
  const res = await fetch(`${base}/api/incidents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...authHeaders(token) },
    body: JSON.stringify({
      title: input.title.trim(),
      description: '',
      service: input.serviceName,
      severity: input.severity,
      status: 'OPEN',
      latitude: input.latitude,
      longitude: input.longitude,
      photo_url: null,
    }),
  });
  if (!res.ok) {
    throw new Error(`POST /api/incidents failed (${res.status}): ${await errorDetail(res)}`);
  }
  const created = (await res.json().catch(() => ({}))) as Incident;

  // 2) Optional photo upload straight to the war-room uploads endpoint.
  const photo = input.photo;
  if (photo && created.id != null) {
    const uploadUrl = `${base}/api/incidents/${encodeURIComponent(String(created.id))}/uploads`;
    let uploadResult: FileSystem.FileSystemUploadResult;
    try {
      uploadResult = await FileSystem.uploadAsync(uploadUrl, photo.uri, {
        httpMethod: 'POST',
        uploadType: FileSystem.FileSystemUploadType.MULTIPART,
        fieldName: 'file',
        mimeType: photo.mimeType || 'image/jpeg',
        headers: { ...authHeaders(token) },
      });
    } catch (e) {
      throw new Error(
        `Incident ${created.id} was created, but the photo upload to ${uploadUrl} failed: ${(e as Error).message}`,
      );
    }
    if (uploadResult.status < 200 || uploadResult.status >= 300) {
      throw new Error(
        `Incident ${created.id} was created, but the photo upload failed (${uploadResult.status}): ${
          uploadResult.body?.slice(0, 200) ?? 'no response body'
        }`,
      );
    }
  }

  return created;
}

/** POST /api/incidents/{id}/events — a field status update from the war-room bar. */
export async function postIncidentEvent(
  baseUrl: string,
  incidentId: string | number,
  message: string,
  role: Role,
  token?: string | null,
): Promise<TimelineEvent> {
  const res = await fetch(
    `${normalizeBaseUrl(baseUrl)}/api/incidents/${encodeURIComponent(String(incidentId))}/events`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...authHeaders(token) },
      body: JSON.stringify({
        message: message.trim(),
        content: message.trim(),
        kind: 'status_update',
        type: 'field_update',
        role,
        author_role: role,
      }),
    },
  );
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`POST event failed (${res.status})${body ? `: ${body.slice(0, 200)}` : ''}`);
  }
  return (await res.json().catch(() => ({}))) as TimelineEvent;
}

/**
 * Deduplicate a list by `id` (later occurrence wins, first-seen order kept).
 * Items without an id are always kept. Use whenever merging API responses
 * or live WebSocket messages into list state.
 */
export function dedupeById<T extends { id?: string | number | null }>(items: readonly T[]): T[] {
  const byId = new Map<string, T>();
  items.forEach((item, idx) => {
    const key = item.id != null && item.id !== '' ? String(item.id) : `__noid_${idx}`;
    byId.set(key, item);
  });
  return Array.from(byId.values());
}

/** Pull a human-readable line out of a raw WS payload of unknown shape. */
export function eventText(event: TimelineEvent): string {
  const direct = event.message ?? event.content ?? event.text;
  if (typeof direct === 'string' && direct.trim()) return direct;
  const tool = toolNameOf(event);
  if (tool) return `AI agent called ${tool}`;
  return JSON.stringify(event);
}

export function toolNameOf(event: TimelineEvent): string | null {
  const name = event.tool_name ?? event.toolName ?? event.tool ?? event.agent;
  return typeof name === 'string' && name.trim() ? name : null;
}

export function isToolCall(event: TimelineEvent): boolean {
  if (toolNameOf(event)) return true;
  const kind = `${event.type ?? ''} ${event.kind ?? ''}`.toLowerCase();
  return kind.includes('tool') || kind.includes('agent');
}
