import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertOctagon, ArrowRight, Flame, Plus, RefreshCw, Server } from 'lucide-react'
import { dedupeById, fetchIncidents, keyExtractor } from '../lib/api'
import { DEMO_INCIDENTS } from '../lib/demo'
import { useAuth, toast } from '../context/AuthContext'
import { useWs } from '../context/WebSocketContext'
import { ReportIncidentModal } from '../components/ReportIncidentModal'
import { SevBadge, Spinner, StatusPill, timeAgo } from '../components/ui'
import type { Incident, Severity } from '../lib/types'

type SevFilter = 'ALL' | Severity

export function DashboardPage() {
  const { role, token, loginAs } = useAuth()
  const { subscribe } = useWs()
  const [incidents, setIncidents] = useState<Incident[]>([])
  const [loading, setLoading] = useState(true)
  const [offlineDemo, setOfflineDemo] = useState(false)
  const [serviceFilter, setServiceFilter] = useState('ALL')
  const [sevFilter, setSevFilter] = useState<SevFilter>('ALL')
  const [showReport, setShowReport] = useState(false)
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      const data = await fetchIncidents()
      setIncidents(dedupeById(data))
      setOfflineDemo(false)
    } catch (err) {
      // A 401 means the backend is up but the session is missing/stale —
      // re-login for the current demo role and retry once, instead of
      // falling back to demo incidents.
      const msg = err instanceof Error ? err.message : ''
      if (msg.startsWith('401')) {
        try {
          await loginAs(role, { silent: true })
          const data = await fetchIncidents()
          setIncidents(dedupeById(data))
          setOfflineDemo(false)
          return
        } catch { /* fall through to demo fallback below */ }
      }
      setIncidents((prev) => dedupeById(prev.length ? prev : DEMO_INCIDENTS))
      setOfflineDemo(true)
    } finally {
      setLoading(false)
    }
  }, [role, loginAs])

  // Gate the first fetch on a session existing: AuthProvider auto-logs in
  // on mount, and this re-runs when the token lands (or changes via the
  // role switcher). Fetching before that got a 401 even with a healthy
  // backend and painted the "backend unreachable" banner.
  useEffect(() => { if (token) void load() }, [load, token])

  // Live feed: any WebSocket event triggers a debounced refetch (and
  // incident-shaped payloads are upserted immediately).
  useEffect(() => {
    return subscribe((ev) => {
      if (ev.incident?.id) {
        const incoming = ev.incident
        setIncidents((prev) => {
          // Known id: merge in place (never append a second copy).
          // New id: prepend only if not already present, then purge any dupes.
          if (prev.some((x) => x.id === incoming.id)) {
            return dedupeById(prev.map((x) => (x.id === incoming.id ? { ...x, ...incoming } : x)))
          }
          return dedupeById([incoming, ...prev])
        })
      }
      if (refreshTimer.current) clearTimeout(refreshTimer.current)
      refreshTimer.current = setTimeout(() => { void load(true) }, 600)
    })
  }, [subscribe, load])

  const services = useMemo(
    () => Array.from(new Set(incidents.map((i) => i.service))).sort(),
    [incidents],
  )

  const filtered = useMemo(
    () =>
      incidents.filter(
        (i) =>
          (serviceFilter === 'ALL' || i.service === serviceFilter) &&
          (sevFilter === 'ALL' || i.severity === sevFilter),
      ),
    [incidents, serviceFilter, sevFilter],
  )

  const sev1 = incidents.filter((i) => i.severity === 'SEV1' && i.status !== 'RESOLVED' && i.status !== 'CLOSED').length
  const open = incidents.filter((i) => i.status !== 'RESOLVED' && i.status !== 'CLOSED').length

  const isViewer = role === 'VIEWER'

  return (
    <main className="grid-bg mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">Live Incident Feed</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Real-time operations across all services · updates stream in over WebSocket.
          </p>
        </div>
        <div className="ms-auto flex items-center gap-2">
          <button
            onClick={() => void load()}
            className="inline-flex items-center gap-2 rounded-xl bg-white/5 px-3.5 py-2.5 text-sm font-semibold text-zinc-200 ring-1 ring-white/10 transition hover:bg-white/10"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            onClick={() => setShowReport(true)}
            disabled={isViewer}
            title={isViewer ? 'VIEWER is read-only — switch to RESPONDER or INCIDENT_LEAD to report' : 'Report a new incident'}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-orange-600 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-red-600/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus className="h-4 w-4" strokeWidth={3} /> Report Incident
          </button>
        </div>
      </div>

      {offlineDemo && (
        <div className="mt-4 flex items-start gap-2.5 rounded-xl bg-amber-500/10 px-4 py-3 text-sm text-amber-200 ring-1 ring-inset ring-amber-500/30">
          <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Live incidents couldn't be loaded from <span className="font-mono">http://localhost:8000</span> (backend
            offline or session unauthorized) — showing local demo incidents so the war room stays explorable. Start
            the API and this feed switches to live data automatically.
          </span>
        </div>
      )}

      {/* Stats */}
      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Active incidents', value: open, icon: Flame, color: 'text-orange-400' },
          { label: 'SEV1 in progress', value: sev1, icon: AlertOctagon, color: 'text-red-400' },
          { label: 'Services monitored', value: services.length || '—', icon: Server, color: 'text-sky-400' },
          { label: 'Showing', value: filtered.length, icon: RefreshCw, color: 'text-emerald-400' },
        ].map(({ label, value, icon: Icon, color }) => (
          <div key={label} className="rounded-2xl bg-zinc-900/80 px-4 py-3.5 ring-1 ring-white/10">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-500">{label}</span>
              <Icon className={`h-4 w-4 ${color}`} />
            </div>
            <div className="mt-1 text-2xl font-extrabold text-white">{value}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm text-zinc-300">
          <Server className="h-4 w-4 text-zinc-500" />
          <span className="hidden text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-500 sm:inline">Service</span>
          <select
            value={serviceFilter}
            onChange={(e) => setServiceFilter(e.target.value)}
            className="rounded-xl bg-zinc-900 px-3 py-2.5 text-sm font-semibold text-white ring-1 ring-white/10 outline-none transition focus:ring-2 focus:ring-red-500/60"
            aria-label="Filter by service"
          >
            <option value="ALL">All services</option>
            {services.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>

        <div className="flex gap-1.5 rounded-xl bg-black/40 p-1 ring-1 ring-white/10" role="tablist" aria-label="Filter by severity">
          {(['ALL', 'SEV1', 'SEV2', 'SEV3'] as SevFilter[]).map((s) => (
            <button
              key={s}
              role="tab"
              aria-selected={sevFilter === s}
              onClick={() => setSevFilter(s)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                sevFilter === s ? 'bg-white text-black shadow' : 'text-zinc-400 hover:bg-white/10 hover:text-white'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
        <span className="text-xs text-zinc-500">{filtered.length} incident{filtered.length === 1 ? '' : 's'}</span>
      </div>

      {/* Feed */}
      <section className="mt-4 overflow-hidden rounded-2xl bg-zinc-900/80 ring-1 ring-white/10">
        {loading && incidents.length === 0 ? (
          <div className="flex items-center justify-center gap-3 px-6 py-16 text-sm text-zinc-400">
            <Spinner className="h-5 w-5" /> Connecting to http://localhost:8000/api/incidents …
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <p className="text-base font-semibold text-white">No incidents match these filters</p>
            <p className="mt-1 text-sm text-zinc-500">Clear the service or severity filter, or report a new incident.</p>
          </div>
        ) : (
          <ul className="divide-y divide-white/5">
            {filtered.map((inc, idx) => (
              <li key={keyExtractor(inc, idx)}>
                <Link
                  to={`/incidents/${inc.id}`}
                  className="group grid grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-4 transition hover:bg-white/[0.04] sm:gap-4 sm:px-5"
                >
                  <SevBadge severity={inc.severity} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-white group-hover:text-red-300 sm:text-[15px]">
                      {inc.title}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
                      <span className="font-mono text-zinc-400">{inc.service}</span>
                      <StatusPill status={inc.status} />
                      {inc.latitude != null && inc.longitude != null && (
                        <span className="font-mono">{inc.latitude.toFixed(4)}, {inc.longitude.toFixed(4)}</span>
                      )}
                      <span>{timeAgo(inc.createdAt)}</span>
                      <span className="hidden font-mono text-zinc-600 sm:inline">#{inc.id}</span>
                    </span>
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-zinc-600 transition group-hover:translate-x-0.5 group-hover:text-red-400" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {showReport && (
        <ReportIncidentModal
          services={services.length ? services : ['payments-api', 'auth-service', 'checkout-web']}
          onClose={() => setShowReport(false)}
          onCreated={(inc) => {
            setIncidents((prev) =>
              dedupeById(
                inc.id && prev.some((x) => x.id === inc.id)
                  ? prev.map((x) => (x.id === inc.id ? { ...x, ...inc } : x))
                  : [inc, ...prev],
              ),
            )
            toast('success', 'Incident added to the live feed.')
          }}
        />
      )}
    </main>
  )
}
