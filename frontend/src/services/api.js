import axios from 'axios';
import {
  getAccessTokenSync,
  getRefreshTokenSync,
  setAuth,
  clearAuth,
  getAuth,
} from '../offline/authStore';
import { reportNetworkFailure, getIsOnline, isAppOffline } from '../offline/connectivity';

function createOfflineError(config) {
  const err = new axios.AxiosError(
    'Network unavailable — you are offline',
    axios.AxiosError.ERR_NETWORK,
    config
  );
  err.code = 'ERR_NETWORK';
  return err;
}

const api = axios.create({
  baseURL: '/api',
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// ── Request: block when offline, attach access token + idempotency key ───────
api.interceptors.request.use((config) => {
  if (isAppOffline()) {
    return Promise.reject(createOfflineError(config));
  }

  const token = getAccessTokenSync();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
    delete config.headers['Content-Type'];
  }

  // Stable idempotency key: callers pass `idempotencyKey` for mutating actions so
  // a retry (after timeout/421/429/503) dedupes server-side instead of duplicating.
  if (config.idempotencyKey && !config.headers['Idempotency-Key']) {
    config.headers['Idempotency-Key'] = config.idempotencyKey;
  }
  return config;
});

// ── Transient-failure retry: ONLY fast error RESPONSES — 421 (misdirected,
//    HTTP/2 coalescing), 429 (rate limit), 502/503/504 (gateway). These come
//    back immediately with a response, so a short backed-off retry is cheap.
//
//    We deliberately DO NOT retry timeouts or network errors: those are slow
//    (one full timeout each) and the repos' offline cache/queue fallback must
//    run the instant a request fails — not after several 10s timeouts. Retrying
//    timeouts is what made offline mode hang ~60s. ─────────────────────────────
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 600;
const RETRY_STATUSES = new Set([421, 429, 502, 503, 504]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffDelay(attempt, retryAfterHeader) {
  const retryAfter = Number(retryAfterHeader);
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    return Math.min(retryAfter * 1000, 15000);
  }
  const expo = BASE_DELAY_MS * 2 ** attempt;
  const jitter = Math.random() * BASE_DELAY_MS;
  return Math.min(expo + jitter, 8000);
}

function isRetriable(error) {
  const config = error.config;
  if (!config) return false;
  if ((config._retryCount || 0) >= MAX_RETRIES) return false;
  const status = error.response?.status;
  return Boolean(status && RETRY_STATUSES.has(status));
}

api.interceptors.response.use(undefined, async (error) => {
  if (!isRetriable(error)) return Promise.reject(error);

  const config = error.config;
  config._retryCount = (config._retryCount || 0) + 1;
  await sleep(backoffDelay(config._retryCount - 1, error.response?.headers?.['retry-after']));
  return api(config);
});

// ── Response: attempt token refresh on 401, handle 423 lock, then redirect ────
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // 423 = account locked or time restricted — show lock screen
    if (error.response?.status === 423) {
      const data = error.response.data || {};
      try {
        localStorage.setItem('system_lock', JSON.stringify({
          code:         data.code         || 'LOCKED',
          message:      data.message      || 'System is locked.',
          access_start: data.access_start || null,
          access_end:   data.access_end   || null,
        }));
      } catch {}
      window.location.href = '/locked';
      return Promise.reject(error);
    }

    if (
      error.response?.status === 401 &&
      !originalRequest._retry &&
      !originalRequest.url?.includes('/auth/')
    ) {
      originalRequest._retry = true;
      const refreshToken = getRefreshTokenSync();

      if (refreshToken && navigator.onLine) {
        try {
          const res = await api.post('/auth/refresh', { refreshToken });
          const newToken = res.data.accessToken;
          const existing = await getAuth();
          await setAuth({
            accessToken: newToken,
            refreshToken: existing?.refreshToken ?? refreshToken,
            user: existing?.user ?? null,
          });
          originalRequest.headers.Authorization = `Bearer ${newToken}`;
          return api(originalRequest);
        } catch {
          // Refresh failed — fall through
        }
      }

      // Never redirect to login while offline — rep keeps cached session
      if (!navigator.onLine) {
        return Promise.reject(error);
      }

      await clearAuth();
      window.location.href = '/login';
    }

    return Promise.reject(error);
  }
);

// Report unexpected network failures (production health ping / edge cases)
api.interceptors.response.use(undefined, (error) => {
  if (!error.response && error.config && error.code !== 'ERR_NETWORK') {
    reportNetworkFailure();
  }
  return Promise.reject(error);
});

export default api;
