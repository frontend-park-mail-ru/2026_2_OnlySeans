/**
 * Personal film score, review state and offline fallback for review and rating changes.
 * @module
 */
import { requireReleased } from './film-premiere.js';
import type { Account } from './offline-storage.js';
import { isUnavailable } from '../api/http.js';
import { clearFilmEdit, pendingFilmEdit, queueFilmEdit } from './offline-film-edits.js';
import { store } from '../core/store.js';
import {
  createReview,
  deleteMyScore,
  deleteReview,
  findMyReview,
  getMyScore,
  setMyScore,
  updateReview,
  type Review,
  type ReviewValues,
} from '../api/reviews.js';

type FilmLoad = {
  filmId: number;
  user: Account | null;
  score: Promise<void>;
  review: Promise<void>;
};
let loading: FilmLoad | null = null;

const mine = (filmId: number) => {
  const state = store.get('myReview');
  return state?.filmId === filmId ? state : null;
};

/**
 * Reads the loaded personal review only when it belongs to the requested film.
 *
 * @param filmId - Film identifier.
 * @returns The loaded review, or null.
 */
export const myReview = (filmId: number) => mine(filmId)?.review ?? null;

/**
 * Prefers a non-conflicting queued score over the score loaded from the server.
 *
 * @param filmId - Film identifier.
 * @returns A personal score, or zero when none is available.
 */
export function myScore(filmId: number) {
  const pending = pendingFilmEdit(filmId, 'score');
  return pending?.kind === 'score' && !pending.conflict ? pending.value : mine(filmId)?.score ?? 0;
}

/**
 * Restores queued review form values, including a draft marked as conflicting.
 *
 * @param filmId - Film identifier.
 * @returns Saved form values, or null.
 */
export function reviewDraft(filmId: number): ReviewValues | null {
  const pending = pendingFilmEdit(filmId, 'review');
  return pending?.kind === 'review' ? pending.values : null;
}

const remember = (filmId: number, changes: { review?: Review | null; score?: number }) => {
  const state = { filmId, review: null, score: 0, ...mine(filmId), ...changes };
  if (state.review && 'score' in changes) state.review = { ...state.review, score: changes.score || null };
  store.set({ myReview: state });
};

/**
 * Starts independent score and review reads and ignores responses for a superseded account or load.
 *
 * @param filmId - Film identifier.
 * @returns Separate promises for score and review state updates.
 */
function startLoad(filmId: number): FilmLoad {
  const user = store.get('user');
  const apply = (state: { score?: number; review?: Review | null }) => {
    if (loading === request && store.get('user') === user) remember(filmId, state);
  };
  const request: FilmLoad = {
    filmId, user,
    score: (user ? getMyScore(filmId) : Promise.resolve(0)).then(score => apply({ score })),
    review: (user ? findMyReview(filmId, user.id) : Promise.resolve(null)).then(review => apply({ review })),
  };
  loading = request;
  return request;
}

/**
 * Starts score and review reads without allowing failure of one to reject the other.
 *
 * @param filmId - Film identifier.
 * @returns Settled outcomes of both reads after their independent store updates.
 */
export function loadMyReview(filmId: number) {
  const request = startLoad(filmId);
  return Promise.allSettled([request.score, request.review]);
}

function loaded(filmId: number, kind: 'score' | 'review') {
  if (loading?.filmId !== filmId || loading.user !== store.get('user')) {
    void loadMyReview(filmId);
  }
  return loading[kind];
}

/** Waits for the current account's existing score read, starting it only when necessary. */
export const waitForMyScore = (filmId: number) => loaded(filmId, 'score');

/** Waits for the current account's existing review read without creating a second load. */
export const waitForMyReview = (filmId: number) => loaded(filmId, 'review');

/**
 * Saves a score online or queues it when the network or gateway is unavailable.
 *
 * @param filmId - Film identifier.
 * @param score - Personal score, or zero to remove it.
 * @returns True when queued offline, false when saved online.
 * @throws {ApiError} When a non-retryable server failure occurs.
 * @throws {Error} When an offline edit cannot be persisted.
 */
export async function setScore(filmId: number, score: number) {
  if (score) await requireReleased(filmId);
  const pending = pendingFilmEdit(filmId, 'score');
  if (navigator.onLine) {
    try {
      await loaded(filmId, 'score');
      if (score) await setMyScore(filmId, score);
      else await deleteMyScore(filmId);
      clearFilmEdit(filmId, 'score', pending?.token);
      remember(filmId, { score });
      return false;
    } catch (error) {
      if (!isUnavailable(error)) throw error;
    }
  }
  queueFilmEdit(filmId, { kind: 'score', value: score });
  remember(filmId, { score });
  return true;
}

/**
 * Clears a personal score using the same online and offline flow as setScore.
 *
 * @param filmId - Film identifier.
 * @returns True when queued offline, false when completed online.
 * @throws {ApiError} When deletion is rejected.
 * @throws {Error} When offline persistence fails.
 */
export const clearScore = (filmId: number) => setScore(filmId, 0);

/**
 * Creates or version-updates a review online, or persists form values for later synchronization.
 *
 * @param filmId - Film identifier.
 * @param values - Validated title, text and spoiler flag.
 * @returns True when queued offline, false when saved online.
 * @throws {ApiError} When the server rejects the review, including a version conflict.
 * @throws {Error} When offline persistence fails.
 */
export async function saveReview(filmId: number, values: ReviewValues) {
  await requireReleased(filmId);
  const pending = pendingFilmEdit(filmId, 'review');
  let current = myReview(filmId);
  if (navigator.onLine) {
    try {
      await loaded(filmId, 'review');
      current = myReview(filmId);
      if (current) {
        const review = await updateReview(current.id, values, current.version);
        remember(filmId, { review });
      } else {
        await createReview(filmId, values);
        remember(filmId, { review: await findMyReview(filmId, store.get('user').id) });
      }
      clearFilmEdit(filmId, 'review', pending?.token);
      return false;
    } catch (error) {
      if (!isUnavailable(error)) throw error;
    }
  }
  queueFilmEdit(filmId, { kind: 'review', values, previous: current && { id: current.id, version: current.version } });
  return true;
}

/**
 * Deletes a loaded personal review online or queues deletion with its last known version.
 *
 * @param filmId - Film identifier.
 * @returns True when deletion was queued, false when completed online or no review exists.
 * @throws {ApiError} When deletion is rejected.
 * @throws {Error} When offline persistence fails.
 */
export async function removeReview(filmId: number) {
  const pending = pendingFilmEdit(filmId, 'review');
  let current = myReview(filmId);
  if (navigator.onLine) {
    try {
      await loaded(filmId, 'review');
      current = myReview(filmId);
      if (!current) return false;
      await deleteReview(current.id);
      clearFilmEdit(filmId, 'review', pending?.token);
      remember(filmId, { review: null });
      return false;
    } catch (error) {
      if (!isUnavailable(error)) throw error;
    }
  }
  if (!current) return false;
  queueFilmEdit(filmId, { kind: 'delete', previous: { id: current.id, version: current.version } });
  return true;
}
