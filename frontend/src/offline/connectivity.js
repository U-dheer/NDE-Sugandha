/**
 * Online detection: navigator.onLine + periodic /api/health heartbeat (production).
 * Dev skips health ping — localhost bypasses DevTools Network "Offline" throttling.
 */

const HEALTH_URL = '/api/health';
const CHECK_INTERVAL_MS = 30_000;
const FAIL_THRESHOLD = 2;
const MAX_HEALTH_AGE_MS = 15_000;
const USE_HEALTH_PING = !import.meta.env.DEV;

let _isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
let _browserOffline = typeof navigator !== 'undefined' ? !navigator.onLine : false;
let _consecutiveFails = 0;
let _intervalId = null;
let _checking = false;
const _listeners = new Set();

function emit() {
  _listeners.forEach((fn) => fn(_isOnline));
}

export function getIsOnline() {
  return _isOnline;
}

/** Same check as api.js request interceptor — use in repos before calling the API. */
export function isAppOffline() {
  return !getIsOnline() || (typeof navigator !== 'undefined' && !navigator.onLine);
}

/** Called from api.js when a request fails with no response (network down). */
export function reportNetworkFailure() {
  _consecutiveFails = FAIL_THRESHOLD;
  setOffline();
}

export function subscribeConnectivity(listener) {
  _listeners.add(listener);
  return () => _listeners.delete(listener);
}

function setOffline() {
  if (_isOnline) {
    _isOnline = false;
    emit();
  }
}

function setOnline() {
  if (!_isOnline && navigator.onLine && !_browserOffline) {
    _isOnline = true;
    emit();
  }
}

async function pingHealth() {
  if (!USE_HEALTH_PING) return;
  if (typeof document !== 'undefined' && document.hidden) return;

  if (_browserOffline || !navigator.onLine) {
    setOffline();
    return;
  }

  _checking = true;
  emitChecking();

  try {
    const res = await fetch(`${HEALTH_URL}?_t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store',
        Pragma: 'no-cache',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      registerFail();
      return;
    }

    let body;
    try {
      body = await res.json();
    } catch {
      registerFail();
      return;
    }

    const serverTs = body?.timestamp ? new Date(body.timestamp).getTime() : NaN;
    const ageMs = Number.isFinite(serverTs) ? Date.now() - serverTs : Infinity;

    if (ageMs > MAX_HEALTH_AGE_MS) {
      registerFail();
      return;
    }

    _consecutiveFails = 0;
    setOnline();
  } catch {
    registerFail();
  } finally {
    _checking = false;
    emitChecking();
  }
}

function registerFail() {
  _consecutiveFails += 1;
  if (_consecutiveFails >= FAIL_THRESHOLD) {
    setOffline();
  }
}

const _checkingListeners = new Set();

function emitChecking() {
  _checkingListeners.forEach((fn) => fn(_checking));
}

export function subscribeChecking(listener) {
  _checkingListeners.add(listener);
  return () => _checkingListeners.delete(listener);
}

let _monitorStarted = false;
let _cleanupMonitor = null;

export function startConnectivityMonitor() {
  if (typeof window === 'undefined') return () => {};
  if (_monitorStarted) return _cleanupMonitor ?? (() => {});

  _monitorStarted = true;

  const onOnline = () => {
    _browserOffline = false;
    _consecutiveFails = 0;
    if (USE_HEALTH_PING) {
      pingHealth();
    } else {
      setOnline();
    }
  };
  const onOffline = () => {
    _browserOffline = true;
    _consecutiveFails = FAIL_THRESHOLD;
    setOffline();
  };

  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);

  if (!navigator.onLine) {
    _browserOffline = true;
    setOffline();
  } else if (USE_HEALTH_PING) {
    pingHealth();
  } else {
    setOnline();
  }

  if (USE_HEALTH_PING) {
    _intervalId = setInterval(pingHealth, CHECK_INTERVAL_MS);
  }

  _cleanupMonitor = () => {
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    if (_intervalId) clearInterval(_intervalId);
    _intervalId = null;
    _monitorStarted = false;
    _cleanupMonitor = null;
  };

  return _cleanupMonitor;
}
