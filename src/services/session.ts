/**
 * Session restoration, account changes and loading of account-specific client state.
 * @module
 */
import * as authApi from '../api/auth.js';
import { isUnavailable } from '../api/http.js';
import { type Account, offlineAccount, saveOfflineAccount } from './offline-storage.js';
import { disableReleasePush } from './release-push.js';
import { loadLibrary } from './library.js';
import { loadPreferences } from './storage.js';
import { store } from '../core/store.js';

const RETURN_CHECK_AGE = 60_000;

let lastCheck = 0;
let pending = null;

const sameUser = (a, b) =>
  (a?.id ?? null) === (b?.id ?? null) && a?.username === b?.username && a?.email === b?.email;

async function setUser(user: Account | null) {
  saveOfflineAccount(user);
  if (sameUser(store.get('user'), user)) return;
  store.set({ user, myReview: null });
  await Promise.allSettled([loadLibrary(), loadPreferences()]);
}

/**
 * Restores the cookie session, using the saved account on temporary network failures.
 *
 * @returns Completion after the account is applied and library and preference reads settle. Session
 *   read failures are absorbed.
 */
export async function restoreSession() {
  try {
    await setUser(await authApi.fetchCurrentUser());
  } catch (error) {
    if (isUnavailable(error)) await setUser(offlineAccount());
  }
  lastCheck = Date.now();
}

/**
 * Rechecks the session with shared in-flight work and an optional freshness interval.
 *
 * @param options - maxAge is the accepted age in milliseconds of the previous successful check.
 * @returns The shared refresh promise, or an already resolved promise for a recent check. Refresh
 *   errors are absorbed.
 */
export function refreshSession({ maxAge = 0 } = {}) {
  if (pending) return pending;
  if (Date.now() - lastCheck < maxAge) return Promise.resolve();
  pending = authApi
    .fetchCurrentUser()
    .then((user) => {
      lastCheck = Date.now();
      return setUser(user);
    })
    .catch(() => {})
    .finally(() => {
      pending = null;
    });
  return pending;
}

/**
 * Registers a document visibility listener that rechecks the session when the tab becomes visible.
 *
 * @param onChange - Callback invoked only when the stored account object changes after the check.
 */
export function watchSessionOnReturn(onChange) {
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) return;
    const before = store.get('user');
    await refreshSession({ maxAge: RETURN_CHECK_AGE });
    if (store.get('user') !== before) onChange();
  });
}

/**
 * Signs in and updates the account, offline snapshot, library and preferences.
 *
 * @param credentials - Email and password passed to the authentication API.
 * @returns Completion after account state has been applied.
 * @throws {ApiError} When authentication is rejected.
 * @throws {TypeError} When the session request cannot reach the API.
 */
export async function login(credentials) {
  await setUser(await authApi.login(credentials));
  lastCheck = Date.now();
}

/**
 * Registers an account and applies its initial authenticated state.
 *
 * @param data - Email, username and password for registration.
 * @returns Completion after account state has been applied.
 * @throws {ApiError} When registration fails.
 * @throws {TypeError} When the session request cannot reach the API.
 */
export async function register(data) {
  await setUser(await authApi.register(data));
  lastCheck = Date.now();
}

/**
 * Ends the server session before clearing the account and its private offline data.
 *
 * @returns Completion after local account state has been cleared.
 * @throws {ApiError} When the logout request fails and the local account must remain available.
 */
export async function logout() {
  // Удаление подписки на сервере требует действующей сессии.
  try {
    await disableReleasePush();
  } catch {
    console.warn('Не удалось отключить push-уведомления при выходе.');
  }
  await authApi.logout();
  await setUser(null);
  lastCheck = Date.now();
}

/**
 * Chooses the account username, email or the generic Russian account label.
 *
 * @param user - Account information, or an absent account.
 * @returns A non-empty display label.
 */
export const displayName = (user) => user?.username || user?.email || 'Пользователь';
