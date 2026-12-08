import { getMeta, setMeta } from './repositories/meta.repo';
import { DATASET_KEYS } from './db';

function newDeviceId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `dev-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Stable per-browser install id for sync push. */
export async function getDeviceId() {
  const existing = await getMeta(DATASET_KEYS.deviceId);
  if (typeof existing === 'string' && existing.length > 0) return existing;
  const id = newDeviceId();
  await setMeta(DATASET_KEYS.deviceId, id);
  return id;
}
