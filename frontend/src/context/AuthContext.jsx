/**
 * AuthContext
 *
 * Provides: user, loading, isAuthenticated, login(), logout()
 * Also handles inactivity auto-logout (NFR-SEC-03).
 * Phase 1: tokens in IndexedDB; timer paused offline; 8h for reps online.
 */

import { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import api from '../services/api';
import { useOffline } from './OfflineContext';
import {
  initAuthStore,
  setAuth,
  clearAuth,
  getAuth,
} from '../offline/authStore';
import { getIsOnline } from '../offline/connectivity';
import { bootstrapRepDataIfOnline } from '../offline/repBootstrap';
import { bootstrapWarehouseDataIfOnline } from '../offline/warehouseBootstrap';
import { bootstrapBrandingForRep } from '../offline/repositories/branding.repo';

function canReachServer() {
  return getIsOnline() && (typeof navigator === 'undefined' || navigator.onLine);
}

const AuthContext = createContext(null);

const INACTIVITY_MS = 30 * 60 * 1000;
const INACTIVITY_MS_REP = 8 * 60 * 60 * 1000;
const ACTIVITY_EVENTS = ['mousedown', 'mousemove', 'keydown', 'touchstart', 'scroll'];

function isRepRole(role) {
  return role === 'sales_rep';
}

export function AuthProvider({ children }) {
  const { isOnline } = useOffline();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const timerRef = useRef(null);

  const logout = useCallback(async () => {
    clearTimeout(timerRef.current);
    const auth = await getAuth();
    const refreshToken = auth?.refreshToken;
    try {
      if (refreshToken && canReachServer()) {
        await api.post('/auth/logout', { refreshToken });
      }
    } catch {
      // ignore — still clear local state
    }
    await clearAuth();
    setUser(null);
  }, []);

  // Inactivity auto-logout — paused while offline; extended for reps when online
  useEffect(() => {
    if (!user) return;

    if (!isOnline) {
      clearTimeout(timerRef.current);
      return;
    }

    const timeoutMs = isRepRole(user.role) ? INACTIVITY_MS_REP : INACTIVITY_MS;

    const resetTimer = () => {
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(logout, timeoutMs);
    };

    resetTimer();

    ACTIVITY_EVENTS.forEach((e) =>
      window.addEventListener(e, resetTimer, { passive: true })
    );

    return () => {
      clearTimeout(timerRef.current);
      ACTIVITY_EVENTS.forEach((e) =>
        window.removeEventListener(e, resetTimer)
      );
    };
  }, [user, logout, isOnline]);

  // Restore session on page load (online: refresh profile; offline: use cache)
  useEffect(() => {
    let cancelled = false;

    async function restore() {
      await initAuthStore();
      const auth = await getAuth();

      if (!auth?.accessToken) {
        if (!cancelled) setLoading(false);
        return;
      }

      if (!canReachServer()) {
        if (!cancelled && auth.user) {
          setUser(auth.user);
          bootstrapBrandingForRep(auth.user.role).catch(() => {});
        }
      } else {
        try {
          const res = await api.get('/auth/me');
          if (cancelled) return;
          await setAuth({
            accessToken: auth.accessToken,
            refreshToken: auth.refreshToken,
            user: res.data.user,
          });
          setUser(res.data.user);
          bootstrapRepDataIfOnline(res.data.user.role);
          bootstrapWarehouseDataIfOnline(res.data.user.role);
        } catch (err) {
          if (cancelled) return;
          // Only clear session on explicit 401 while online; network/offline → keep cache
          if (err.response?.status === 401) {
            await clearAuth();
          } else if (auth.user) {
            setUser(auth.user);
            bootstrapBrandingForRep(auth.user.role).catch(() => {});
          }
        }
      }

      if (!cancelled) setLoading(false);
    }

    restore();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (username, password) => {
    const res = await api.post('/auth/login', { username, password });
    const { accessToken, refreshToken } = res.data;
    const meRes = await api.get('/auth/me', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    await setAuth({
      accessToken,
      refreshToken,
      user: meRes.data.user,
    });
    setUser(meRes.data.user);
    bootstrapRepDataIfOnline(meRes.data.user.role);
    bootstrapWarehouseDataIfOnline(meRes.data.user.role);
    return meRes.data.user;
  }, []);

  const loginWithPasscode = useCallback(async (passcode) => {
    const res = await api.post('/auth/login-passcode', { passcode });
    const { accessToken, refreshToken } = res.data;
    const meRes = await api.get('/auth/me', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    await setAuth({
      accessToken,
      refreshToken,
      user: meRes.data.user,
    });
    setUser(meRes.data.user);
    bootstrapRepDataIfOnline(meRes.data.user.role);
    bootstrapWarehouseDataIfOnline(meRes.data.user.role);
    return meRes.data.user;
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, loading, login, loginWithPasscode, logout, isAuthenticated: !!user }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within <AuthProvider>');
  return ctx;
}
