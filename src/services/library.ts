/**
 * Current-account film lists with serialized mutations and account-change guards.
 * @module
 */
import { store } from '../core/store.js';
import { eventBus } from '../core/event-bus.js';
import { request } from '../api/http.js';

/**
 * Backend list identifiers supported by the library controls.
 */
export const LISTS = ['favorite', 'watchlater', 'watched'];

const empty = () => ({ favorite: [], watchlater: [], watched: [] });

let library = empty();
let owner = null;
let queue = Promise.resolve();

const currentUserId = () => store.get('user')?.id ?? null;

function remember(data, userId) {
  if (currentUserId() !== userId) return;
  owner = userId;
  library = { ...empty(), ...data };
  eventBus.emit('library:change', library);
}

function reset() {
  owner = null;
  library = empty();
  eventBus.emit('library:change', library);
}

/**
 * Returns film lists belonging to the current account.
 *
 * @returns The loaded library, or empty favorite, watchlater and watched arrays for an absent or
 *   different owner.
 */
export const readLibrary = () => (owner !== null && owner === currentUserId() ? library : empty());

/** Loads the API library if the current account has no successful snapshot, without treating failure as empty. */
export async function ensureLibrary() {
  if (owner !== currentUserId() || owner === null) await loadLibrary();
  return readLibrary();
}

/**
 * Checks film membership in one current-account library list.
 *
 * @param list - favorite, watchlater or watched.
 * @param filmId - Numeric film identifier.
 * @returns Whether the list contains the identifier.
 */
export const isSaved = (list, filmId) => readLibrary()[list].includes(filmId);

/**
 * Waits for pending mutations and reads the current account library, or resets it for a guest.
 *
 * @returns Completion after applying data only if the account still matches the request owner.
 * @throws {ApiError} When the library request is rejected.
 * @throws {TypeError} When no network response is available.
 */
export async function loadLibrary() {
  const userId = currentUserId();
  if (!userId) {
    reset();
    return;
  }
  await queue;
  remember(await request('/me/library'), userId);
}

function change(action) {
  const userId = currentUserId();
  if (!userId) return Promise.reject(new Error('Войдите, чтобы сохранять фильмы.'));
  const next = queue.then(() => {
    if (currentUserId() !== userId) throw new Error('Пользователь изменился. Повторите действие.');
    return action(userId);
  });
  queue = next.catch(() => {});
  return next;
}

/**
 * Serializes a membership toggle and applies the resulting full library for the same account.
 *
 * @param list - favorite, watchlater or watched.
 * @param filmId - Numeric film identifier.
 * @returns Completion after the toggle and library update.
 * @throws {Error} When the user is a guest or changes before execution.
 * @throws {ApiError} When the mutation is rejected.
 */
export const toggleSaved = (list, filmId) =>
  change(async (userId) => {
    const data = await request(`/me/library/lists/${list}/${filmId}`, {
      method: 'PUT',
      body: { saved: !isSaved(list, filmId) },
    });
    remember(data, userId);
  });

/**
 * Subscribes to library changes, including resets after an account change.
 *
 * @param handler - Callback receiving the updated library.
 * @returns An unsubscribe function.
 */
export const watchLibrary = (handler) => eventBus.on('library:change', handler);

/**
 * Waits for all library mutations currently queued, including changes to other lists.
 *
 * @returns The queue promise, which absorbs earlier mutation failures.
 */
export const waitForFavorites = () => queue;
