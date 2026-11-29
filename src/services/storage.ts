/**
 * Local UI preferences and serialized synchronization with the current account.
 * @module
 */
import { request } from '../api/http.js';
import { store } from '../core/store.js';
import { notify } from './notice.js';
import { eventBus } from '../core/event-bus.js';

/**
 * Persistent preference keys shared by layouts and catalogue components.
 */
export const StorageKey = Object.freeze({
  SIDEBAR_COLLAPSED: 'frame:sidebar-collapsed',
  CATALOG_VIEW: 'frame:catalog-view',
  HIDE_ADULT_SEARCH: 'frame:hide-adult-search',
});

let preferences: Record<string, unknown> = {};
let owner = null;
let queue = Promise.resolve();

const currentUserId = () => store.get('user')?.id ?? null;
const hasPreferences = () => owner !== null && owner === currentUserId();
const localKey = key => key === StorageKey.HIDE_ADULT_SEARCH ? `${key}:${currentUserId() ?? 'guest'}` : key;
/** Subscribes to loaded or locally changed preferences and returns a lifecycle cleanup. */
export const watchPreferences = (handler: () => void) => eventBus.on('preferences:change', handler);

function readLocal(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/**
 * Clears the previous preference owner and loads preferences for the current account.
 *
 * @returns Completion after a matching account response is applied, or immediately for a guest.
 * @throws {ApiError} When the preference read fails.
 * @throws {TypeError} When no network response is available.
 */
export async function loadPreferences() {
  const userId = currentUserId();
  owner = null;
  preferences = {};
  if (!userId) return;
  await queue;
  const data = await request<Record<string, unknown>>('/me/preferences');
  if (currentUserId() !== userId) return;
  preferences = data;
  owner = userId;
  eventBus.emit('preferences:change', undefined);
}

/**
 * Reads a loaded account preference before falling back to JSON in local storage.
 *
 * @param key - Preference storage key.
 * @param fallback - Value returned for absent, malformed or inaccessible local data.
 * @returns The account or local preference value, or fallback.
 */
export function readJson(key, fallback) {
  if (hasPreferences() && Object.hasOwn(preferences, key)) return preferences[key];
  return readLocal(localKey(key), fallback);
}

/**
 * Writes a preference locally and queues a server write when account preferences are loaded.
 *
 * @param key - Preference storage key.
 * @param value - JSON-serializable preference value.
 * @returns Whether local storage succeeded, or true when an account write was queued. Server failures
 *   produce a notification.
 */
export function writeJson(key, value) {
  const saved = writeLocal(localKey(key), value);
  if (!hasPreferences()) { eventBus.emit('preferences:change', undefined); return saved; }
  preferences[key] = value;
  eventBus.emit('preferences:change', undefined);
  const userId = owner;
  queue = queue
    .then(() => {
      if (currentUserId() !== userId) return null;
      return request<void>('/me/preferences', { method: 'PUT', body: { key, value } });
    })
    .catch(() => notify('Не удалось сохранить настройки.', { type: 'error' }));
  return true;
}
