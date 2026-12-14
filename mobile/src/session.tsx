import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { API_BASE_URL, ROLES } from './config';
import { loginAsRole, normalizeBaseUrl } from './api';
import type { Role } from './types';

// Same keys the web client uses (localStorage `pulsesync_token` / `pulsesync_role`).
const TOKEN_KEY = 'pulsesync_token';
const ROLE_KEY = 'pulsesync_role';
const BASE_URL_KEY = 'pulsesync_base_url';

interface SessionState {
  /** Effective backend base URL (login-screen override, else config default). */
  baseUrl: string;
  role: Role | null;
  /** JWT from POST /api/auth/login — sent as Authorization: Bearer on every API call. */
  accessToken: string | null;
  setBaseUrl: (url: string) => void;
  /**
   * Await POST /api/auth/login for the tapped role, persist the returned
   * access_token (state + AsyncStorage), and resolve with it.
   * Throws with the backend's error detail when login fails.
   */
  loginWithRole: (role: Role, baseUrl: string) => Promise<string>;
  logout: () => void;
}

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [baseUrl, setBaseUrlState] = useState(API_BASE_URL);
  const [role, setRole] = useState<Role | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);

  // Restore a previous session (token/role/base URL) from AsyncStorage on launch.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [token, storedRole, storedUrl] = await AsyncStorage.multiGet([
          TOKEN_KEY,
          ROLE_KEY,
          BASE_URL_KEY,
        ]);
        if (cancelled) return;
        if (token?.[1]) setAccessToken(token[1]);
        if (storedRole?.[1] && (ROLES as readonly string[]).includes(storedRole[1])) {
          setRole(storedRole[1] as Role);
        }
        if (storedUrl?.[1]) setBaseUrlState(storedUrl[1]);
      } catch {
        /* storage unavailable (e.g. web) — session simply starts empty */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const setBaseUrl = useCallback((url: string) => {
    const next = normalizeBaseUrl(url) || API_BASE_URL;
    setBaseUrlState(next);
    void AsyncStorage.setItem(BASE_URL_KEY, next).catch(() => undefined);
  }, []);

  const loginWithRole = useCallback(async (nextRole: Role, url: string): Promise<string> => {
    const nextUrl = normalizeBaseUrl(url) || API_BASE_URL;
    const { accessToken: token } = await loginAsRole(nextUrl, nextRole);
    setBaseUrlState(nextUrl);
    setRole(nextRole);
    setAccessToken(token);
    void AsyncStorage.multiSet([
      [TOKEN_KEY, token],
      [ROLE_KEY, nextRole],
      [BASE_URL_KEY, nextUrl],
    ]).catch(() => undefined);
    return token;
  }, []);

  const logout = useCallback(() => {
    setRole(null);
    setAccessToken(null);
    void AsyncStorage.multiRemove([TOKEN_KEY, ROLE_KEY]).catch(() => undefined);
  }, []);

  const value = useMemo(
    () => ({ baseUrl, role, accessToken, setBaseUrl, loginWithRole, logout }),
    [baseUrl, role, accessToken, setBaseUrl, loginWithRole, logout],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside <SessionProvider>');
  return ctx;
}
