import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react'
import { WS_BASE, normalizeWsEvent } from '../lib/api'
import type { WsEvent } from '../lib/types'
import { useAuth } from './AuthContext'

export type WsStatus = 'CONNECTED' | 'RECONNECTING' | 'CONNECTING'

interface WsState {
  status: WsStatus
  subscribe: (handler: (ev: WsEvent) => void) => () => void
  send: (data: unknown) => boolean
  lastEventAt: Date | null
}

const Ctx = createContext<WsState | null>(null)

export function WebSocketProvider({ children }: { children: ReactNode }) {
  const { token } = useAuth()
  const [status, setStatus] = useState<WsStatus>('CONNECTING')
  const [lastEventAt, setLastEventAt] = useState<Date | null>(null)
  const handlers = useRef(new Set<(ev: WsEvent) => void>())
  const socketRef = useRef<WebSocket | null>(null)
  const retryRef = useRef(1000)

  useEffect(() => {
    let disposed = false
    let timer: ReturnType<typeof setTimeout>

    const url = token
      ? `${WS_BASE}/ws?token=${encodeURIComponent(token)}`
      : `${WS_BASE}/ws`

    const connect = () => {
      if (disposed) return
      setStatus((s) => (s === 'CONNECTED' ? s : retryRef.current > 1000 ? 'RECONNECTING' : 'CONNECTING'))
      let ws: WebSocket
      try {
        ws = new WebSocket(url)
      } catch {
        schedule();
        return
      }
      socketRef.current = ws

      ws.onopen = () => {
        if (disposed) return
        retryRef.current = 1000
        setStatus('CONNECTED')
      }
      ws.onmessage = (msg) => {
        const ev = normalizeWsEvent(msg.data)
        if (!ev) return
        setLastEventAt(new Date())
        handlers.current.forEach((h) => {
          try { h(ev) } catch { /* subscriber errors must not kill the socket */ }
        })
      }
      ws.onclose = () => {
        if (disposed) return
        setStatus('RECONNECTING')
        schedule()
      }
      ws.onerror = () => {
        try { ws.close() } catch { /* ignore */ }
      }
    }

    const schedule = () => {
      if (disposed) return
      setStatus('RECONNECTING')
      const delay = retryRef.current
      retryRef.current = Math.min(10000, Math.floor(retryRef.current * 1.6))
      timer = setTimeout(connect, delay)
    }

    connect()
    return () => {
      disposed = true
      clearTimeout(timer)
      try { socketRef.current?.close() } catch { /* ignore */ }
      socketRef.current = null
    }
  }, [token])

  const subscribe = useCallback((handler: (ev: WsEvent) => void) => {
    handlers.current.add(handler)
    return () => { handlers.current.delete(handler) }
  }, [])

  const send = useCallback((data: unknown) => {
    const ws = socketRef.current
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(data))
      return true
    }
    return false
  }, [])

  const value = useMemo<WsState>(
    () => ({ status, subscribe, send, lastEventAt }),
    [status, subscribe, send, lastEventAt],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useWs() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useWs must be used within WebSocketProvider')
  return v
}
