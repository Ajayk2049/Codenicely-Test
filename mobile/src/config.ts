// ─────────────────────────────────────────────────────────────────────────────
// PulseSync RCA — backend configuration
//
// 👉 EDIT THIS ONE LINE for your environment:
//   Android Emulator (default):  http://10.0.2.2:8000   (host machine via emulator)
//   Physical device on same LAN: http://192.168.1.42:8000  (your PC's LAN IP)
//   iOS Simulator:               http://localhost:8000
//
// You can also override it at runtime from the Backend URL field on the
// login screen — no rebuild needed. That UI value wins over this constant.
// ─────────────────────────────────────────────────────────────────────────────
export const API_BASE_URL = 'http://10.0.2.2:8000';

/** Fallback GPS used instantly when location permission/fix is unavailable. */
export const MOCKED_GPS = { latitude: 12.9716, longitude: 77.5946 } as const; // Bengaluru

export const ROLES = ['RESPONDER', 'INCIDENT_LEAD', 'VIEWER'] as const;
export type Role = (typeof ROLES)[number];

export const SERVICES = ['payment-gateway', 'auth-service', 'edge-ingress'] as const;
export type ServiceName = (typeof SERVICES)[number];

export const SEVERITIES = ['SEV1', 'SEV2', 'SEV3'] as const;
export type Severity = (typeof SEVERITIES)[number];

/**
 * Demo accounts seeded by the backend (backend/seed.py — same accounts the
 * web UI role switcher uses). Tapping a role on the login screen performs a
 * real POST /api/auth/login with these credentials and stores the returned
 * JWT; every subsequent API call sends `Authorization: Bearer <token>`.
 */
export const ROLE_LOGIN_CREDENTIALS: Record<Role, { email: string; password: string }> = {
  RESPONDER: { email: 'responder@pulsesync.demo', password: 'demo' },
  INCIDENT_LEAD: { email: 'incident_lead@pulsesync.demo', password: 'demo' },
  VIEWER: { email: 'viewer@pulsesync.demo', password: 'demo' },
};
