import { ENTITY_TYPES } from '../db';
import { setMeta, getMeta } from './meta.repo';

const TEMP_PREFIX = 'tmp-unl-';

export function isTempUnloadingId(id) {
  return String(id ?? '').startsWith(TEMP_PREFIX);
}

export function newTempUnloadingId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${TEMP_PREFIX}${crypto.randomUUID()}`;
  }
  return `${TEMP_PREFIX}${Date.now()}`;
}

export async function mapTempUnloadingAfterSync(tempId, serverUnloadingId) {
  await setMeta(`tempUnloadingMap:${tempId}`, String(serverUnloadingId));
}

export async function resolveUnloadingId(id) {
  const s = String(id ?? '');
  if (!isTempUnloadingId(s)) return Number.parseInt(s, 10) || s;
  const mapped = await getMeta(`tempUnloadingMap:${s}`);
  if (mapped) return Number.parseInt(String(mapped), 10) || mapped;
  return s;
}

export async function remapTempUnloadingAfterSync(tempId, serverUnloadingId) {
  await mapTempUnloadingAfterSync(tempId, serverUnloadingId);
}

export { TEMP_PREFIX };
