/**
 * Persisted rating and review edits with ownership, version and cross-tab synchronization guards.
 * @module
 */
import { requireReleased } from './film-premiere.js';
import { fetchCurrentUser } from '../api/auth.js';
import { errorMessage } from '../api/errors.js';
import { ApiError, isUnavailable } from '../api/http.js';
import {
  createReview, deleteMyScore, deleteReview, findMyReview, setMyScore, updateReview,
  type ReviewValues,
} from '../api/reviews.js';
import { store } from '../core/store.js';
import { notify } from './notice.js';
import { offlineAccount, offlineKeys, privateKey, readOffline, removeOffline, writeOffline } from './offline-storage.js';

type PreviousReview = { id: number; version: number };
type FilmEdit =
  | { kind: 'score'; value: number }
  | { kind: 'review'; values: ReviewValues; previous?: PreviousReview }
  | { kind: 'delete'; previous: PreviousReview };

type PendingEdit = FilmEdit & { filmId: number; token: string; conflict?: boolean };

function editKey(accountId: number, filmId: number, kind: 'score' | 'review') {
  return privateKey(accountId, 'edit:' + filmId + ':' + kind);
}

/**
 * Reads a pending edit only when the active account matches the persisted offline account.
 *
 * @param filmId - Film identifier.
 * @param kind - score or review edit slot.
 * @returns The pending edit, including conflict information, or undefined.
 */
export function pendingFilmEdit(filmId: number, kind: 'score' | 'review') {
  const account = store.get('user');
  return account && offlineAccount()?.id === account.id
    ? readOffline<PendingEdit>(editKey(account.id, filmId, kind))
    : undefined;
}

/**
 * Replaces a pending edit in its account, film and kind slot with a new concurrency token.
 *
 * @param filmId - Film identifier.
 * @param edit - Score, review creation/update, or review deletion to persist.
 * @throws {Error} When no matching offline account exists or the browser cannot persist the edit.
 */
export function queueFilmEdit(filmId: number, edit: FilmEdit) {
  const account = store.get('user');
  if (!account || offlineAccount()?.id !== account.id) throw new Error('Для работы офлайн сначала войдите.');
  const key = editKey(account.id, filmId, edit.kind === 'score' ? 'score' : 'review');
  if (!writeOffline(key, { ...edit, filmId, token: crypto.randomUUID() })) {
    throw new Error('Браузер не смог сохранить изменение.');
  }
}

/**
 * Removes an edit only if the supplied token still identifies the currently stored edit.
 *
 * @param filmId - Film identifier.
 * @param kind - score or review slot.
 * @param token - Token of the edit being acknowledged. An absent token leaves it stored.
 */
export function clearFilmEdit(filmId: number, kind: 'score' | 'review', token?: string) {
  const account = store.get('user');
  if (token && account && pendingFilmEdit(filmId, kind)?.token === token) {
    removeOffline(editKey(account.id, filmId, kind));
  }
}

/**
 * Sends one queued edit, checking current review identity and version before review mutations.
 *
 * @param edit - Persisted edit being synchronized.
 * @param accountId - Account whose review is being checked.
 * @returns Completion after applying the mutation or recognizing that the desired state already exists.
 * @throws {ApiError} With status 409 when a review changed since the queued edit was based on it.
 */
async function applyEdit(edit: PendingEdit, accountId: number) {
  if (edit.kind === 'review' || (edit.kind === 'score' && edit.value)) await requireReleased(edit.filmId);
  if (edit.kind === 'score') {
    if (edit.value) await setMyScore(edit.filmId, edit.value);
    else await deleteMyScore(edit.filmId).catch(error => {
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    });
    return;
  }

  const current = await findMyReview(edit.filmId, accountId, { fresh: true });
  if (edit.kind === 'delete' && !current) return;
  if (edit.kind === 'review' && current &&
      current.title === edit.values.title && current.text === edit.values.text &&
      current.spoiler === edit.values.spoiler) return;

  const previous = edit.previous;
  if (current?.id !== previous?.id || current?.version !== previous?.version) {
    throw new ApiError(409, 'review was changed by someone else, reload it');
  }
  if (edit.kind === 'delete') await deleteReview(edit.previous.id);
  else if (previous) await updateReview(previous.id, edit.values, previous.version);
  else await createReview(edit.filmId, edit.values);
}

/**
 * Confirms the server session owner and sends pending edits until completion or a retryable failure.
 *
 * @returns Whether at least one edit was applied. Conflicting edits remain stored and produce a
 *   notification.
 */
async function sendPendingEdits() {
  if (!navigator.onLine) return false;
  const account = store.get('user');
  if (!account || offlineAccount()?.id !== account.id) return false;
  const keys = offlineKeys(privateKey(account.id, 'edit:'));
  if (!keys.length || (await fetchCurrentUser())?.id !== account.id) return false;

  let changed = false;
  for (const key of keys) {
    if (offlineAccount()?.id !== account.id || store.get('user')?.id !== account.id) break;
    const edit = readOffline<PendingEdit>(key);
    if (!edit || edit.conflict) continue;
    try {
      await applyEdit(edit, account.id);
      if (readOffline<PendingEdit>(key)?.token === edit.token) removeOffline(key);
      changed = true;
    } catch (error) {
      if (isUnavailable(error) || !(error instanceof ApiError) || error.status >= 500 || error.status === 401) break;
      if (readOffline<PendingEdit>(key)?.token === edit.token) writeOffline(key, { ...edit, conflict: true });
      notify('Не удалось отправить изменение из офлайна. ' + errorMessage(error), { type: 'error' });
    }
  }
  if (changed) notify('Изменения из офлайна отправлены.', { type: 'success' });
  return changed;
}

let syncing: Promise<boolean> | undefined;

/**
 * Shares an in-flight synchronization and uses a Web Lock across tabs when supported.
 *
 * @returns Whether any edits were applied. Network and synchronization failures resolve to false.
 */
export function syncFilmEdits(): Promise<boolean> {
  syncing ??= Promise.resolve(navigator.locks
    ? navigator.locks.request('frame:film-edits', sendPendingEdits)
    : sendPendingEdits())
    .catch(() => false)
    .finally(() => { syncing = undefined; });
  return syncing;
}
