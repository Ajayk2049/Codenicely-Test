import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft, Bot, Camera, Check, ChevronRight, ExternalLink, ImagePlus, Lock, MapPin, MessageSquare,
  Play, ShieldCheck, SendHorizonal, Wrench, X, Zap,
} from 'lucide-react'
import {
  addNote, appendUniqueById, dedupeById, decideRca, fetchIncident, fetchRcaReport, fetchTimeline,
  keyExtractor, runRca, updateIncidentStatus,
} from '../lib/api'
import { DEMO_INCIDENTS, SIMULATED_RCA_REPORT, SIMULATED_TOOL_CALLS, demoTimelineFor } from '../lib/demo'
import { useAuth, toast } from '../context/AuthContext'
import { useWs } from '../context/WebSocketContext'
import { SevBadge, Spinner, StatusPill, formatTime, timeAgo } from '../components/ui'
import type { Incident, IncidentStatus, RcaReport, TimelineEvent } from '../lib/types'

interface ToolCallCard {
  key: string
  toolName: string
  args?: unknown
  outputSummary?: string
  at: string
}

const STATUS_OPTIONS: IncidentStatus[] = ['OPEN', 'INVESTIGATING', 'MITIGATING', 'RESOLVED', 'CLOSED']

function confidenceColor(c: number) {
  return c >= 80 ? 'bg-emerald-500' : c >= 50 ? 'bg-amber-500' : 'bg-red-500'
}

function loadLocalIncident(id: string): Incident | undefined {
  try {
    const raw = localStorage.getItem('pulsesync_local_incidents')
    const list = raw ? (JSON.parse(raw) as Incident[]) : []
    return list.find((i) => i.id === id)
  } catch { return undefined }
}

export function WarRoomPage() {
  const { id = '' } = useParams()
  const { role, token } = useAuth()
  const { subscribe, send, status: wsStatus } = useWs()

  const [incident, setIncident] = useState<Incident | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [offlineDemo, setOfflineDemo] = useState(false)
  const [timeline, setTimeline] = useState<TimelineEvent[]>([])
  const [noteDraft, setNoteDraft] = useState('')
  const [postingNote, setPostingNote] = useState(false)
  const [savingStatus, setSavingStatus] = useState(false)
  const [imgError, setImgError] = useState(false)

  const [toolCalls, setToolCalls] = useState<ToolCallCard[]>([])
  const [rcaReport, setRcaReport] = useState<RcaReport | undefined>(undefined)
  const [rcaRunning, setRcaRunning] = useState(false)
  const [deciding, setDeciding] = useState<'approve' | 'reject' | null>(null)
  const [simulated, setSimulated] = useState(false)

  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const timelineEndRef = useRef<HTMLDivElement>(null)

  const isViewer = role === 'VIEWER'
  const isLead = role === 'INCIDENT_LEAD'

  // Append only when no existing event already carries this id — the check
  // runs against live state inside the updater, so re-delivered WebSocket
  // messages (or a server echo of an optimistic note) can never duplicate.
  const pushTimeline = useCallback((ev: TimelineEvent) => {
    setTimeline((prev) => appendUniqueById(prev, ev))
  }, [])

  // The agent emits a "started" frame and a "completed" frame per tool
  // under the same key: upsert in place so the card flips from Running…
  // to its real output instead of rendering twice.
  const pushToolCall = useCallback((tc: ToolCallCard) => {
    setToolCalls((prev) => {
      const i = prev.findIndex((x) => x.key === tc.key)
      if (i < 0) return [...prev, tc]
      const copy = [...prev]
      copy[i] = {
        ...copy[i],
        args: tc.args ?? copy[i].args,
        outputSummary: tc.outputSummary ?? copy[i].outputSummary,
        at: tc.at,
      }
      return copy
    })
  }, [])

  /* ------------------------------- initial load ------------------------------- */
  // Wait until a session token exists (AuthProvider auto-logs in on mount):
  // fetching the incident unauthenticated got a 401 and painted the
  // "backend unreachable" banner against a perfectly healthy API.
  const hasToken = !!token
  useEffect(() => {
    if (!hasToken) return
    let cancelled = false
    setLoadError(false)
    setImgError(false)

    ;(async () => {
      const [incResult, tlResult, rcaResult] = await Promise.allSettled([
        fetchIncident(id),
        fetchTimeline(id),
        fetchRcaReport(id),
      ])
      if (cancelled) return

      let inc: Incident | undefined = incResult.status === 'fulfilled' ? incResult.value : undefined
      let offline = false
      if (!inc?.id) {
        inc = DEMO_INCIDENTS.find((i) => i.id === id) ?? loadLocalIncident(id)
        offline = !!inc
      }
      if (!inc?.id) {
        setLoadError(true)
        return
      }
      setOfflineDemo(offline || incResult.status === 'rejected')
      setIncident(inc)

      const initialTimeline =
        tlResult.status === 'fulfilled' && tlResult.value.length
          ? tlResult.value
          : offline
            ? demoTimelineFor(inc)
            : []
      setTimeline(dedupeById(initialTimeline))

      if (rcaResult.status === 'fulfilled' && rcaResult.value) setRcaReport(rcaResult.value)
    })()

    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, hasToken])

  /* ------------------------------ WebSocket feed ------------------------------ */
  useEffect(() => {
    return subscribe((ev) => {
      if (ev.incidentId && ev.incidentId !== id) return
      const type = ev.type.toUpperCase()

      if (type.includes('TOOL') && (ev.toolName || ev.outputSummary)) {
        pushToolCall({
          // Stable per tool within a run so started/completed upsert together.
          key: ev.toolCallId ?? ev.toolName ?? 'tool_call',
          toolName: ev.toolName ?? 'tool_call',
          args: ev.args,
          outputSummary: ev.outputSummary,
          at: ev.createdAt ?? new Date().toISOString(),
        })
        setRcaRunning(true)
        return
      }

      if (ev.rcaReport) {
        setRcaReport(ev.rcaReport)
        setRcaRunning(false)
        return
      }

      if (
        type === 'FIELD_UPDATE' || type === 'NOTE' || type === 'LEAD_APPROVAL' ||
        type === 'STATUS_CHANGE' || type === 'TIMELINE' || type === 'INCIDENT_UPDATE' ||
        type === 'FILE_UPLOAD' || type === 'MESSAGE'
      ) {
        if (ev.incident && type === 'INCIDENT_UPDATE') {
          setIncident((prev) => (prev ? { ...prev, ...ev.incident } : prev))
        }
        if (ev.content || type !== 'INCIDENT_UPDATE') {
          pushTimeline({
            // Prefer the server's event id so a re-delivered message dedupes by id.
            id: ev.id || `${type}-${Date.now()}-${Math.random()}`,
            incidentId: id,
            type: type === 'MESSAGE' ? 'NOTE' : type,
            content: ev.content ?? (ev.status ? `Status changed to ${ev.status}` : ''),
            author: ev.author,
            role: ev.role,
            createdAt: ev.createdAt ?? new Date().toISOString(),
            mediaUrl: ev.mediaUrl,
            mediaName: ev.mediaName,
          })
        }
      }
    })
  }, [subscribe, id, pushTimeline, pushToolCall])

  // Announce interest in this incident once the socket is live.
  useEffect(() => {
    if (wsStatus === 'CONNECTED') send({ type: 'SUBSCRIBE', incidentId: id })
  }, [wsStatus, id, send])

  useEffect(() => {
    timelineEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [timeline])

  useEffect(() => () => {
    timers.current.forEach(clearTimeout)
    if (pollRef.current) clearInterval(pollRef.current)
  }, [])

  /* --------------------------------- actions --------------------------------- */

  const onStatusChange = async (next: IncidentStatus) => {
    if (!incident) return
    const prev = incident.status
    setIncident({ ...incident, status: next })
    setSavingStatus(true)
    try {
      await updateIncidentStatus(incident.id, next)
      toast('success', `Status updated to ${next}.`)
    } catch {
      toast('warn', `Status set to ${next} locally — backend on :8000 unreachable.`)
    } finally {
      setSavingStatus(false)
      void prev
    }
  }

  const postNote = async (e: React.FormEvent) => {
    e.preventDefault()
    const content = noteDraft.trim()
    if (!content || !incident || postingNote) return
    setPostingNote(true)
    const optimistic: TimelineEvent = {
      id: `local-note-${Date.now()}`,
      incidentId: incident.id,
      type: 'NOTE',
      content,
      author: role === 'INCIDENT_LEAD' ? 'incident.lead (you)' : 'responder (you)',
      role,
      createdAt: new Date().toISOString(),
    }
    pushTimeline(optimistic)
    setNoteDraft('')
    send({ type: 'NOTE', incidentId: incident.id, content })
    try {
      const saved = await addNote(incident.id, content)
      if (saved && saved.content) {
        // Swap optimistic -> saved, then dedupe: if the WebSocket already
        // echoed this note under its server id, only one copy survives.
        setTimeline((prev) =>
          dedupeById(prev.map((t) => (t.id === optimistic.id ? { ...saved, id: saved.id || t.id } : t))),
        )
      }
    } catch { /* optimistic note stays visible */ }
    finally { setPostingNote(false) }
  }

  const startPollingForReport = useCallback((incidentId: string) => {
    if (pollRef.current) clearInterval(pollRef.current)
    let attempts = 0
    pollRef.current = setInterval(async () => {
      attempts += 1
      const report = await fetchRcaReport(incidentId)
      if (report) {
        setRcaReport(report)
        setRcaRunning(false)
        if (pollRef.current) clearInterval(pollRef.current)
      } else if (attempts >= 12) {
        setRcaRunning(false)
        if (pollRef.current) clearInterval(pollRef.current)
        toast('warn', 'RCA is still running on the agent — tool calls will keep streaming in over WebSocket.')
      }
    }, 3000)
  }, [])

  const simulateRcaStream = useCallback((incidentId: string) => {
    setSimulated(true)
    SIMULATED_TOOL_CALLS.forEach((call, idx) => {
      const t = setTimeout(() => {
        pushToolCall({
          key: `sim-${incidentId}-${call.toolName}`,
          toolName: call.toolName,
          args: call.args,
          outputSummary: call.outputSummary,
          at: new Date().toISOString(),
        })
      }, 700 * (idx + 1))
      timers.current.push(t)
    })
    const done = setTimeout(() => {
      setRcaReport({ ...SIMULATED_RCA_REPORT, incidentId })
      setRcaRunning(false)
    }, 700 * (SIMULATED_TOOL_CALLS.length + 1) + 500)
    timers.current.push(done)
  }, [pushToolCall])

  const onRunRca = async () => {
    if (!incident || isViewer || rcaRunning) return
    setRcaRunning(true)
    setSimulated(false)
    setRcaReport(undefined)
    setToolCalls([])
    toast('success', 'Autonomous RCA started — streaming tool calls over WebSocket.')
    try {
      const report = await runRca(incident.id)
      if (report) {
        setRcaReport(report)
        setRcaRunning(false)
      } else {
        // Accepted: evidence + report should arrive via WebSocket; poll as backup.
        startPollingForReport(incident.id)
      }
    } catch {
      toast('warn', 'Backend on :8000 unreachable — running a labelled local RCA simulation.')
      simulateRcaStream(incident.id)
    }
  }

  const onDecide = async (decision: 'approve' | 'reject') => {
    if (!incident || !rcaReport || !isLead || deciding) return
    setDeciding(decision)
    const nextStatus = decision === 'approve' ? 'APPROVED' : 'REJECTED'
    try {
      await decideRca(incident.id, decision)
      toast('success', `Mitigation ${decision === 'approve' ? 'approved' : 'rejected'} by INCIDENT_LEAD.`)
    } catch {
      toast('warn', `Decision recorded locally (${nextStatus.toLowerCase()}) — backend on :8000 unreachable.`)
    }
    setRcaReport({ ...rcaReport, status: nextStatus })
    pushTimeline({
      id: `local-lead-${Date.now()}`,
      incidentId: incident.id,
      type: 'LEAD_APPROVAL',
      content: decision === 'approve'
        ? `Mitigation approved by Incident Lead: ${rcaReport.mitigation ?? rcaReport.recommendedRunbook}`
        : `RCA mitigation rejected by Incident Lead. Root cause kept for further investigation.`,
      author: 'incident.lead (you)',
      role: 'INCIDENT_LEAD',
      createdAt: new Date().toISOString(),
    })
    setDeciding(null)
    if (decision === 'approve') {
      setIncident((prev) => (prev ? { ...prev, status: 'MITIGATING' } : prev))
      try { await updateIncidentStatus(incident.id, 'MITIGATING') } catch { /* local only */ }
    }
  }

  /* ---------------------------------- render ---------------------------------- */

  if (loadError) {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-16 text-center">
        <h1 className="text-xl font-bold text-white">Incident not found</h1>
        <p className="mt-2 text-sm text-zinc-400">
          No incident <span className="font-mono text-zinc-200">{id}</span> was returned by
          http://localhost:8000 and it is not in the local demo set.
        </p>
        <Link to="/" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-black">
          <ArrowLeft className="h-4 w-4" /> Back to live feed
        </Link>
      </main>
    )
  }

  if (!incident) {
    return (
      <main className="flex items-center justify-center gap-3 px-4 py-24 text-sm text-zinc-400">
        <Spinner className="h-5 w-5" /> Loading war room for <span className="font-mono text-zinc-200">{id}</span> …
      </main>
    )
  }

  const hasGps = incident.latitude != null && incident.longitude != null
  // The backend stores uploads as FILE_UPLOAD timeline events and leaves
  // incident.photo_url null, so fall back to the latest uploaded photo.
  const latestUploadUrl = [...timeline].reverse().find((ev) => ev.mediaUrl)?.mediaUrl
  const headerPhotoUrl = incident.photoUrl ?? latestUploadUrl
  const canDecide = isLead && rcaReport?.status === 'DRAFT' && !deciding
  const decideHint = !isLead
    ? 'Only INCIDENT_LEAD can approve or reject a mitigation.'
    : rcaReport?.status !== 'DRAFT'
      ? `This report is already ${rcaReport?.status}.`
      : undefined

  return (
    <main className="mx-auto w-full max-w-[1500px] px-4 py-5 sm:px-6">
      <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-semibold text-zinc-400 transition hover:text-white">
        <ArrowLeft className="h-4 w-4" /> Live incident feed
      </Link>

      {offlineDemo && (
        <div className="mt-3 rounded-xl bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200 ring-1 ring-inset ring-amber-500/30">
          Live data couldn't be loaded from <span className="font-mono">http://localhost:8000</span> (backend offline
          or session unauthorized) — this war room is showing local demo data and accepting local updates.
        </div>
      )}

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        {/* ------------------------------ LEFT PANE ------------------------------ */}
        <section className="flex min-h-[540px] flex-col overflow-hidden rounded-2xl bg-zinc-900/80 ring-1 ring-white/10 lg:max-h-[calc(100vh-140px)]">
          <div className="border-b border-white/10 px-5 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <SevBadge severity={incident.severity} />
              <StatusPill status={incident.status} />
              <span className="font-mono text-xs text-zinc-500">#{incident.id}</span>
              <span className="text-xs text-zinc-500">{timeAgo(incident.createdAt)}</span>
            </div>
            <h1 className="mt-2.5 text-lg font-bold leading-snug text-white sm:text-xl">{incident.title}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
              <span className="font-mono text-zinc-300">{incident.service}</span>
              {incident.reporter && <span>reported by <span className="text-zinc-300">{incident.reporter}</span></span>}
            </p>

            {incident.description && (
              <p className="mt-3 text-sm leading-relaxed text-zinc-300">{incident.description}</p>
            )}

            {/* Photo + GPS */}
            <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
              <div className="overflow-hidden rounded-xl ring-1 ring-white/10">
                {headerPhotoUrl && !imgError ? (
                  <img
                    key={headerPhotoUrl}
                    src={headerPhotoUrl}
                    alt="Uploaded field photo for this incident"
                    className="h-44 w-full object-cover sm:h-52"
                    onLoad={() => setImgError(false)}
                    onError={() => setImgError(true)}
                  />
                ) : (
                  <div className="flex h-44 flex-col items-center justify-center gap-2 bg-gradient-to-br from-zinc-800 to-zinc-900 text-zinc-500 sm:h-52">
                    <Camera className="h-8 w-8" />
                    <span className="text-xs font-semibold">
                      {headerPhotoUrl ? 'Field photo failed to load' : 'No field photo uploaded yet'}
                    </span>
                  </div>
                )}
              </div>
              <div className="flex flex-col gap-2">
                {hasGps ? (
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${incident.latitude},${incident.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-500/10 px-3.5 py-2.5 text-sm font-bold text-emerald-300 ring-1 ring-inset ring-emerald-500/40 transition hover:bg-emerald-500/20"
                    title="Open coordinates in Google Maps"
                  >
                    <MapPin className="h-4 w-4" />
                    <span className="font-mono text-xs">
                      {incident.latitude!.toFixed(5)}, {incident.longitude!.toFixed(5)}
                    </span>
                    <ExternalLink className="h-3.5 w-3.5 opacity-70" />
                  </a>
                ) : (
                  <span className="inline-flex items-center gap-2 rounded-xl bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-zinc-400 ring-1 ring-inset ring-white/10">
                    <MapPin className="h-4 w-4" /> GPS not reported
                  </span>
                )}
                <label className="text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-500">
                  Incident status
                  <select
                    value={incident.status}
                    disabled={savingStatus || isViewer}
                    title={isViewer ? 'VIEWER is read-only — switch role to change status' : 'Update incident status (PATCH /api/incidents/:id)'}
                    onChange={(e) => void onStatusChange(e.target.value as IncidentStatus)}
                    className="mt-1.5 w-full rounded-xl bg-black/40 px-3 py-2.5 text-sm font-semibold normal-case tracking-normal text-white ring-1 ring-white/10 outline-none transition focus:ring-2 focus:ring-red-500/60 disabled:opacity-50"
                  >
                    {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </label>
                {savingStatus && <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400"><Spinner className="h-3 w-3" /> Saving…</span>}
              </div>
            </div>
          </div>

          {/* Streaming timeline */}
          <div className="min-h-[180px] flex-1 overflow-y-auto px-5 py-4 lg:min-h-0">
            <h2 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-zinc-500">
              <span className={`h-2 w-2 rounded-full ${wsStatus === 'CONNECTED' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
              Live timeline
            </h2>
            <div className="mt-3 space-y-2.5">
              {timeline.length === 0 && (
                <p className="rounded-xl bg-black/30 px-4 py-6 text-center text-sm text-zinc-500 ring-1 ring-white/5">
                  No updates yet. Field updates and notes will stream in here in real time.
                </p>
              )}
              {timeline.map((ev, idx) => (
                <article
                  key={keyExtractor(ev, idx)}
                  className={`animate-slide-in rounded-xl px-3.5 py-3 ring-1 ring-inset ${
                    ev.type === 'LEAD_APPROVAL'
                      ? 'bg-emerald-500/[0.07] ring-emerald-500/30'
                      : ev.type === 'FIELD_UPDATE' || ev.type === 'FILE_UPLOAD'
                        ? 'bg-sky-500/[0.07] ring-sky-500/30'
                        : 'bg-white/[0.03] ring-white/10'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    {ev.type === 'FIELD_UPDATE' ? (
                      <span className="inline-flex items-center gap-1 font-bold text-sky-300"><Camera className="h-3.5 w-3.5" /> FIELD_UPDATE</span>
                    ) : ev.type === 'FILE_UPLOAD' ? (
                      <span className="inline-flex items-center gap-1 font-bold text-sky-300"><ImagePlus className="h-3.5 w-3.5" /> FILE_UPLOAD</span>
                    ) : ev.type === 'LEAD_APPROVAL' ? (
                      <span className="inline-flex items-center gap-1 font-bold text-emerald-300"><ShieldCheck className="h-3.5 w-3.5" /> LEAD_APPROVAL</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-bold text-zinc-300"><MessageSquare className="h-3.5 w-3.5" /> {ev.type || 'NOTE'}</span>
                    )}
                    <span className="font-semibold text-zinc-200">{ev.author ?? 'unknown'}</span>
                    {ev.role && <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">{ev.role}</span>}
                    <span className="ms-auto font-mono text-zinc-600">{formatTime(ev.createdAt)}</span>
                  </div>
                  {ev.content && <p className="mt-1.5 text-sm leading-relaxed text-zinc-200">{ev.content}</p>}
                  {ev.mediaUrl && (
                    <a
                      href={ev.mediaUrl}
                      target="_blank"
                      rel="noreferrer"
                      title={ev.mediaName ? `Open ${ev.mediaName} full size` : 'Open uploaded photo full size'}
                      className="mt-2 block overflow-hidden rounded-lg ring-1 ring-white/10"
                    >
                      <img
                        src={ev.mediaUrl}
                        alt={ev.mediaName ?? 'Uploaded field photo'}
                        className="max-h-44 w-full object-cover"
                        loading="lazy"
                        onError={(e) => { e.currentTarget.style.display = 'none' }}
                      />
                    </a>
                  )}
                </article>
              ))}
              <div ref={timelineEndRef} />
            </div>
          </div>

          {/* Note composer */}
          <form onSubmit={postNote} className="border-t border-white/10 bg-black/30 px-5 py-3.5">
            <label className="sr-only" htmlFor="warroom-note">Add a note to the timeline</label>
            <div className="flex gap-2">
              <textarea
                id="warroom-note"
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                disabled={isViewer}
                rows={2}
                placeholder={isViewer ? 'VIEWER is read-only — switch to RESPONDER or INCIDENT_LEAD to post notes.' : 'Post an update to the war room… (streams live to everyone)'}
                className="max-h-28 min-h-[44px] flex-1 resize-y rounded-xl bg-zinc-900 px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 ring-1 ring-white/10 outline-none transition focus:ring-2 focus:ring-red-500/60 disabled:opacity-60"
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void postNote(e) }}
              />
              <button
                type="submit"
                disabled={isViewer || !noteDraft.trim() || postingNote}
                className="inline-flex items-center gap-1.5 self-end rounded-xl bg-gradient-to-r from-red-600 to-orange-600 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-red-600/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {postingNote ? <Spinner className="h-4 w-4" /> : <SendHorizonal className="h-4 w-4" />}
                Post note
              </button>
            </div>
          </form>
        </section>

        {/* ----------------------------- RIGHT: RCA PANEL ----------------------------- */}
        <section className="flex min-h-[540px] flex-col overflow-hidden rounded-2xl bg-zinc-900/80 ring-1 ring-violet-500/20 lg:max-h-[calc(100vh-140px)]">
          <div className="border-b border-white/10 bg-gradient-to-r from-violet-600/15 via-transparent to-transparent px-5 py-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-600/25 ring-1 ring-violet-500/40">
                <Bot className="h-5 w-5 text-violet-300" />
              </span>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-white">RCA Agent Panel</h2>
                <p className="text-xs text-zinc-400">Autonomous investigation · tool calls stream over WebSocket</p>
              </div>
              <button
                onClick={() => void onRunRca()}
                disabled={isViewer || rcaRunning}
                title={isViewer ? 'VIEWER cannot run RCA — switch to RESPONDER or INCIDENT_LEAD' : 'Kick off autonomous RCA for this incident'}
                className="ms-auto inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-violet-600/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {rcaRunning ? <Spinner className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                {rcaRunning ? 'RCA running…' : 'Run Autonomous RCA'}
              </button>
            </div>
            {isViewer && (
              <p className="mt-2.5 flex items-center gap-1.5 text-xs text-amber-300">
                <Lock className="h-3.5 w-3.5" /> Run Autonomous RCA is disabled for the VIEWER role.
              </p>
            )}
            {simulated && toolCalls.length > 0 && (
              <p className="mt-2.5 text-xs text-amber-300">
                Local simulation — the agent backend on :8000 is unreachable, so these tool calls are illustrative.
              </p>
            )}
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
            {toolCalls.length === 0 && !rcaRunning && !rcaReport && (
              <div className="rounded-2xl border border-dashed border-white/15 px-5 py-10 text-center">
                <Bot className="mx-auto h-9 w-9 text-zinc-600" />
                <p className="mt-3 text-sm font-semibold text-zinc-300">No RCA run yet</p>
                <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-zinc-500">
                  Press <span className="text-violet-300">Run Autonomous RCA</span> and watch the agent query metrics,
                  search logs and inspect deploys — each{' '}
                  <span className="font-mono text-zinc-300">AGENT_TOOL_CALL</span> renders here as it streams in.
                </p>
              </div>
            )}

            {rcaRunning && toolCalls.length === 0 && (
              <div className="flex items-center gap-3 rounded-xl bg-white/[0.03] px-4 py-3.5 text-sm text-zinc-300 ring-1 ring-white/10">
                <Spinner className="h-4 w-4 text-violet-300" />
                Agent started — waiting for the first tool call over WebSocket…
              </div>
            )}

            {/* Animated tool-call cards */}
            {toolCalls.map((tc, idx) => (
              <article
                key={tc.key || String(idx)}
                className="animate-slide-in overflow-hidden rounded-xl bg-violet-500/[0.06] ring-1 ring-inset ring-violet-500/30"
                style={{ animationDelay: `${Math.min(idx, 5) * 60}ms` }}
              >
                <div className="flex items-center gap-2 px-3.5 py-2.5">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-violet-600/30">
                    <Wrench className="h-3.5 w-3.5 text-violet-200" />
                  </span>
                  <span className="font-mono text-[13px] font-bold text-violet-200">{tc.toolName}</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-bold text-violet-300 ring-1 ring-inset ring-violet-500/30">
                    <Zap className="h-3 w-3" /> AGENT_TOOL_CALL
                  </span>
                  <span className="ms-auto font-mono text-[10px] text-zinc-500">{formatTime(tc.at)}</span>
                </div>
                {tc.args !== undefined && (
                  <pre className="max-h-32 overflow-auto border-t border-violet-500/15 bg-black/40 px-3.5 py-2.5 font-mono text-[11px] leading-relaxed text-zinc-300">
                    {typeof tc.args === 'string' ? tc.args : JSON.stringify(tc.args, null, 2)}
                  </pre>
                )}
                {tc.outputSummary && (
                  <p className="border-t border-violet-500/15 px-3.5 py-2.5 text-[13px] leading-relaxed text-zinc-200">
                    <span className="font-bold text-emerald-300">Output: </span>
                    {tc.outputSummary}
                  </p>
                )}
              </article>
            ))}

            {/* RCA Report (DRAFT) */}
            {rcaReport && (
              <article className="animate-slide-in overflow-hidden rounded-2xl bg-zinc-950/70 ring-1 ring-inset ring-fuchsia-500/30">
                <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-3">
                  <ShieldCheck className="h-4 w-4 text-fuchsia-300" />
                  <h3 className="text-sm font-bold text-white">RCA Report</h3>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset ${
                      rcaReport.status === 'APPROVED'
                        ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40'
                        : rcaReport.status === 'REJECTED'
                          ? 'bg-red-500/15 text-red-300 ring-red-500/40'
                          : 'bg-amber-500/15 text-amber-300 ring-amber-500/40'
                    }`}
                  >
                    {rcaReport.status}
                  </span>
                  {simulated && (
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">SIMULATED</span>
                  )}
                </div>

                <div className="space-y-4 px-4 py-4">
                  <div>
                    <h4 className="text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-500">Root cause</h4>
                    <p className="mt-1.5 text-sm leading-relaxed text-zinc-100">{rcaReport.rootCause}</p>
                  </div>

                  <div>
                    <div className="flex items-baseline justify-between">
                      <h4 className="text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-500">Confidence</h4>
                      <span className="font-mono text-lg font-bold text-white">{rcaReport.confidence}%</span>
                    </div>
                    <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white/10">
                      <div
                        className={`h-full rounded-full transition-all duration-700 ${confidenceColor(rcaReport.confidence)}`}
                        style={{ width: `${rcaReport.confidence}%` }}
                      />
                    </div>
                  </div>

                  <div>
                    <h4 className="text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-500">Recommended runbook</h4>
                    <pre className="mt-1.5 whitespace-pre-wrap rounded-xl bg-black/50 px-3.5 py-3 font-mono text-xs leading-relaxed text-zinc-200 ring-1 ring-white/10">
                      {rcaReport.recommendedRunbook}
                    </pre>
                    {rcaReport.mitigation && (
                      <p className="mt-2 text-xs text-zinc-400">
                        <span className="font-bold text-zinc-200">Mitigation:</span> {rcaReport.mitigation}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      onClick={() => void onDecide('approve')}
                      disabled={!canDecide}
                      title={decideHint ?? 'Approve this mitigation (INCIDENT_LEAD only)'}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-emerald-600/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {deciding === 'approve' ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" strokeWidth={3} />}
                      Approve Mitigation
                    </button>
                    <button
                      onClick={() => void onDecide('reject')}
                      disabled={!canDecide}
                      title={decideHint ?? 'Reject this mitigation (INCIDENT_LEAD only)'}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-red-500/10 px-4 py-2.5 text-sm font-bold text-red-300 ring-1 ring-inset ring-red-500/40 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {deciding === 'reject' ? <Spinner className="h-4 w-4" /> : <X className="h-4 w-4" strokeWidth={3} />}
                      Reject Mitigation
                    </button>
                  </div>
                  {decideHint && (
                    <p className="flex items-center gap-1.5 text-xs text-amber-300">
                      <Lock className="h-3.5 w-3.5" /> {decideHint}
                    </p>
                  )}
                  {isLead && rcaReport.status === 'DRAFT' && (
                    <p className="text-xs text-zinc-500">
                      You are signed in as INCIDENT_LEAD — decision rights enabled.
                      <ChevronRight className="inline h-3 w-3" />
                    </p>
                  )}
                </div>
              </article>
            )}
          </div>
        </section>
      </div>
    </main>
  )
}
