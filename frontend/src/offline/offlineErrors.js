export const OFFLINE_MSG =
  'You are offline. Connect to the internet to load this data.';

export const OFFLINE_ACTION_MSG =
  'You are offline. This action requires an internet connection.';

export function isOfflineError(err) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (!err) return false;
  if (err.code === 'ERR_NETWORK') return true;
  if (err.message === 'Network Error') return true;
  return !err.response;
}
