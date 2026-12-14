import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react'
import { ROLE_KEY, TOKEN_KEY, loginAsRole } from '../lib/api'
import type { Role } from '../lib/types'

interface AuthState {
  role: Role
  token: string | null
  switching: boolean
  offlineDemo: boolean
  loginAs: (role: Role, opts?: { silent?: boolean }) => Promise<void>
}

const Ctx = createContext<AuthState | null>(null)

const asRole = (v: string | null): Role =>
  v === 'RESPONDER' || v === 'INCIDENT_LEAD' ? v : 'VIEWER'

/** True when there is no usable session: missing token, an offline demo
 *  token from a previous unreachable run, or an expired JWT. The backend
 *  requires auth on the incident routes, so pages must not fetch before a
 *  real token exists — that was the false "backend unreachable" banner. */
function tokenNeedsLogin(token: string | null): boolean {
  if (!token || token.startsWith('demo-token-') || token.startsWith('session.')) return true
  const parts = token.split('.')
  if (parts.length !== 3) return true
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
    const payload = JSON.parse(atob(padded)) as { exp?: number }
    return typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()
  } catch {
    return false
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [role, setRole] = useState<Role>(() => asRole(localStorage.getItem(ROLE_KEY)))
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY))
  const [switching, setSwitching] = useState(false)
  const [offlineDemo, setOfflineDemo] = useState(false)

  const loginAs = useCallback(async (next: Role, opts?: { silent?: boolean }) => {
    setSwitching(true)
    try {
      const res = await loginAsRole(next)
      localStorage.setItem(TOKEN_KEY, res.token)
      localStorage.setItem(ROLE_KEY, res.role)
      setToken(res.token)
      setRole(res.role)
      setOfflineDemo(res.offline)
      if (!opts?.silent || res.offline) {
        window.dispatchEvent(
          new CustomEvent('pulsesync-toast', {
            detail: {
              kind: res.offline ? 'warn' : 'success',
              message: res.offline
                ? `Signed in locally as ${res.role} — backend on :8000 unreachable, demo token issued.`
                : `Signed in as ${res.role}. JWT stored.`,
            },
          }),
        )
      }
    } finally {
      setSwitching(false)
    }
  }, [])

  // Restore a session on first load. Without this the dashboard fetched
  // /api/incidents unauthenticated, got a 401, and showed demo data even
  // though the backend was up. Runs once; pages gate their first fetch on
  // `token` becoming available.
  const bootstrapped = useRef(false)
  useEffect(() => {
    if (bootstrapped.current) return
    bootstrapped.current = true
    if (tokenNeedsLogin(localStorage.getItem(TOKEN_KEY))) {
      void loginAs(asRole(localStorage.getItem(ROLE_KEY)), { silent: true })
    }
  }, [loginAs])

  const value = useMemo<AuthState>(
    () => ({ role, token, switching, offlineDemo, loginAs }),
    [role, token, switching, offlineDemo, loginAs],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth must be used within AuthProvider')
  return v
}

export function toast(kind: 'success' | 'error' | 'warn', message: string) {
  window.dispatchEvent(new CustomEvent('pulsesync-toast', { detail: { kind, message } }))
}
