import { Link } from 'react-router-dom'
import { Activity, Eye, Shield, UserRound } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useWs } from '../context/WebSocketContext'
import type { Role } from '../lib/types'
import { Spinner } from './ui'

const ROLES: Array<{ role: Role; label: string; icon: typeof Eye }> = [
  { role: 'VIEWER', label: 'Viewer', icon: Eye },
  { role: 'RESPONDER', label: 'Responder', icon: UserRound },
  { role: 'INCIDENT_LEAD', label: 'Incident Lead', icon: Shield },
]

const ROLE_STYLES: Record<Role, string> = {
  VIEWER: 'bg-sky-500/15 text-sky-300 ring-sky-500/40',
  RESPONDER: 'bg-violet-500/15 text-violet-300 ring-violet-500/40',
  INCIDENT_LEAD: 'bg-red-500/15 text-red-300 ring-red-500/40',
}

export function Navbar() {
  const { role, switching, loginAs } = useAuth()
  const { status } = useWs()
  const connected = status === 'CONNECTED'

  return (
    <header className="glass sticky top-0 z-50 border-b border-white/10">
      <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-red-500 to-orange-500 shadow-lg shadow-red-500/25">
            <Activity className="h-5 w-5 text-white" strokeWidth={2.5} />
          </span>
          <span className="leading-tight">
            <span className="block text-[15px] font-extrabold tracking-tight text-white">
              PulseSync <span className="text-red-400">RCA</span>
            </span>
            <span className="block text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
              SRE War Room
            </span>
          </span>
        </Link>

        <div className="ms-auto flex flex-wrap items-center gap-2 sm:gap-3">
          {/* Live WebSocket status */}
          <span
            title={connected ? 'WebSocket connected to ws://localhost:8000' : 'WebSocket disconnected — auto-reconnecting to ws://localhost:8000'}
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold tracking-wide ring-1 ring-inset ${
              connected
                ? 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/40'
                : 'bg-amber-500/10 text-amber-300 ring-amber-500/40'
            }`}
          >
            {connected ? (
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
            ) : (
              <Spinner className="h-3 w-3" />
            )}
            {connected ? 'WS · CONNECTED' : 'WS · RECONNECTING'}
          </span>

          {/* 1-Click Demo Role Switcher */}
          <div className="flex items-center gap-2">
            <span className="hidden text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500 lg:block">
              Demo role
            </span>
            <div className="flex rounded-xl bg-black/40 p-1 ring-1 ring-white/10" role="tablist" aria-label="Demo role switcher">
              {ROLES.map(({ role: r, label, icon: Icon }) => {
                const active = role === r
                return (
                  <button
                    key={r}
                    role="tab"
                    aria-selected={active}
                    disabled={switching}
                    onClick={() => loginAs(r)}
                    title={`Sign in as ${r} via POST /api/auth/login`}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition disabled:opacity-60 sm:px-3 ${
                      active
                        ? 'bg-white text-black shadow'
                        : 'text-zinc-400 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {switching && active ? <Spinner className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
                    <span className="hidden sm:inline">{label}</span>
                    <span className="sm:hidden">{label.replace('Incident ', '')}</span>
                  </button>
                )
              })}
            </div>
            <span className={`hidden rounded-md px-2 py-1 font-mono text-[10px] font-bold ring-1 ring-inset md:block ${ROLE_STYLES[role]}`}>
              {role}
            </span>
          </div>
        </div>
      </div>
    </header>
  )
}
