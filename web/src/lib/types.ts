export type Role = 'VIEWER' | 'RESPONDER' | 'INCIDENT_LEAD'
export type Severity = 'SEV1' | 'SEV2' | 'SEV3'
export type IncidentStatus = 'OPEN' | 'INVESTIGATING' | 'MITIGATING' | 'RESOLVED' | 'CLOSED'
export type RcaStatus = 'DRAFT' | 'APPROVED' | 'REJECTED'

export interface Incident {
  id: string
  title: string
  description?: string
  severity: Severity
  service: string
  status: IncidentStatus
  photoUrl?: string
  latitude?: number
  longitude?: number
  createdAt?: string
  reporter?: string
}

export type TimelineEventType =
  | 'FIELD_UPDATE'
  | 'NOTE'
  | 'LEAD_APPROVAL'
  | 'AGENT_TOOL_CALL'
  | 'RCA_REPORT'
  | 'STATUS_CHANGE'
  | string

export interface TimelineEvent {
  id: string
  incidentId?: string
  type: TimelineEventType
  content: string
  author?: string
  role?: string
  createdAt?: string
  /** AGENT_TOOL_CALL fields */
  toolName?: string
  toolCallId?: string
  args?: Record<string, unknown> | unknown
  outputSummary?: string
  rcaReport?: RcaReport
  /** FILE_UPLOAD media, resolved against the API base */
  mediaUrl?: string
  mediaName?: string
}

export interface RcaReport {
  id?: string
  incidentId?: string
  status: RcaStatus
  rootCause: string
  confidence: number // normalized 0..100
  recommendedRunbook: string
  mitigation?: string
}

export interface WsEvent {
  id?: string
  type: string
  incidentId?: string
  content?: string
  author?: string
  role?: string
  createdAt?: string
  toolName?: string
  toolCallId?: string
  args?: Record<string, unknown> | unknown
  outputSummary?: string
  status?: string
  severity?: string
  service?: string
  title?: string
  rcaReport?: RcaReport
  incident?: Incident
  mediaUrl?: string
  mediaName?: string
  raw: Record<string, unknown>
}

export interface LoginResult {
  token: string
  role: Role
  offline: boolean
}
