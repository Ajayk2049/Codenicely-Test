import type { Role, ServiceName, Severity } from './config';

export type { Role, ServiceName, Severity };

export interface GpsFix {
  latitude: number;
  longitude: number;
  /** 'device' = real fix, 'mocked' = Bengaluru fallback (permission/fix failed) */
  source: 'device' | 'mocked';
  note?: string;
}

/** Shape returned by GET /api/incidents (fields tolerated in either naming style). */
export interface Incident {
  id: string | number;
  title?: string;
  service_name?: string;
  service?: string;
  severity?: string;
  status?: string;
  reported_by?: string;
  created_at?: string;
  latitude?: number;
  longitude?: number;
  [key: string]: unknown;
}

export interface TimelineEvent {
  id?: string | number;
  type?: string;
  kind?: string;
  message?: string;
  content?: string;
  text?: string;
  /** AI agent tool-call fields, when the backend broadcasts them */
  tool?: string;
  tool_name?: string;
  toolName?: string;
  agent?: string;
  role?: string;
  author?: string;
  created_at?: string;
  timestamp?: string | number;
  [key: string]: unknown;
}

/** Shape of a picked photo (mirrors expo-image-picker's asset fields we use). */
export interface IncidentPhoto {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
}

export interface CreateIncidentInput {
  title: string;
  serviceName: ServiceName;
  severity: Severity;
  latitude: number;
  longitude: number;
  reportedBy: Role;
  /** Attached evidence photo from expo-image-picker, if any */
  photo?: IncidentPhoto | null;
}
