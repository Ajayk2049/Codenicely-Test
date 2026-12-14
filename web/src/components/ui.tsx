import { useEffect, useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import type { Severity } from '../lib/types'

export function SevBadge({ severity }: { severity: Severity }) {
  const styles: Record<Severity, string> = {
    SEV1: 'bg-red-500/15 text-red-400 ring-red-500/40',
    SEV2: 'bg-amber-500/15 text-amber-400 ring-amber-500/40',
    SEV3: 'bg-sky-500/15 text-sky-400 ring-sky-500/40',
  }
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold tracking-wide ring-1 ring-inset ${styles[severity]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${severity === 'SEV1' ? 'bg-red-400 animate-pulse' : 'bg-current'}`} />
      {severity}
    </span>
  )
}

export function StatusPill({ status }: { status: string }) {
  const styles: Record<string, string> = {
    OPEN: 'bg-zinc-500/15 text-zinc-300 ring-zinc-500/40',
    INVESTIGATING: 'bg-violet-500/15 text-violet-300 ring-violet-500/40',
    MITIGATING: 'bg-amber-500/15 text-amber-300 ring-amber-500/40',
    RESOLVED: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40',
    CLOSED: 'bg-zinc-700/40 text-zinc-400 ring-zinc-600/40',
  }
  return (
    <span className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${styles[status] ?? styles.OPEN}`}>
      {status}
    </span>
  )
}

export function timeAgo(iso?: string): string {
  if (!iso) return '—'
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return '—'
  const mins = Math.round((Date.now() - then) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.round(hrs / 24)}d ago`
}

export function formatTime(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

interface ToastItem { id: number; kind: 'success' | 'error' | 'warn'; message: string }

export function Toaster() {
  const [toasts, setToasts] = useState<ToastItem[]>([])

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as { kind: ToastItem['kind']; message: string }
      const id = Date.now() + Math.random()
      setToasts((t) => [...t.slice(-3), { id, ...detail }])
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
    }
    window.addEventListener('pulsesync-toast', handler)
    return () => window.removeEventListener('pulsesync-toast', handler)
  }, [])

  const icon = (kind: ToastItem['kind']) =>
    kind === 'success' ? <CheckCircle2 className="h-4 w-4 text-emerald-400" />
      : kind === 'error' ? <AlertTriangle className="h-4 w-4 text-red-400" />
      : <Info className="h-4 w-4 text-amber-400" />

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[90] flex w-[min(92vw,380px)] flex-col gap-2">
      {toasts.map((t) => (
        <div key={t.id} className="animate-pop-in glass pointer-events-auto flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-sm text-zinc-100 shadow-2xl ring-1 ring-white/10">
          <span className="mt-0.5 shrink-0">{icon(t.kind)}</span>
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  )
}

export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
    </svg>
  )
}

export function ModalShell({
  title, subtitle, onClose, children,
}: { title: string; subtitle?: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="animate-fade-in fixed inset-0 z-[80] flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div
        className="animate-pop-in max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-zinc-900 shadow-2xl ring-1 ring-white/10"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex items-start justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-white">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-zinc-400">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-zinc-400 transition hover:bg-white/10 hover:text-white"
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>
  )
}
