/**
 * Film ratings and versioned reviews. Mutations require the current session cookie.
 * @module
 */
import { request, type RequestOptions } from './http.js';

const PAGE = 20;
const MAX_PAGES = 50;

const filmReviews = (filmId: number) => `/films/${encodeURIComponent(filmId)}/reviews`;
const filmRating = (filmId: number) => `/films/${encodeURIComponent(filmId)}/rating`;
const review = (id: number) => `/reviews/${encodeURIComponent(id)}`;

interface ReviewResponse {
  id: number;
  author_id: number;
  author_is_private?: boolean;
  author_username?: string;
  author_score?: number;
  title: string;
  content: string;
  contains_spoilers: boolean;
  version: number;
  created_at: string;
}

/**
 * Normalized review with author, optional score, content and optimistic concurrency version.
 */
export type Review = ReturnType<typeof toReview>;

const toReview = (item: ReviewResponse) => ({
  id: item.id,
  author: { id: item.author_id, name: item.author_username || 'Удалённый аккаунт' },
  score: item.author_score ?? null,
  title: item.title,
  text: item.content,
  spoiler: Boolean(item.contains_spoilers),
  version: item.version,
  createdAt: item.created_at,
  edited: item.version > 1,
});

/**
 * Editable review fields sent by the review form.
 */
export interface ReviewValues {
  title: string;
  text: string;
  spoiler: boolean;
}

const toBody = ({ title, text, spoiler }: ReviewValues) => ({
  title,
  content: text,
  contains_spoilers: spoiler,
});

type AudienceRating = { average: number; count: number };
const audienceCache = new Map<number, { at: number; value: AudienceRating }>();

/**
 * Reads a film rating summary, optionally reusing a recent in-memory value.
 *
 * @param filmId - Film identifier.
 * @param options - Optional cancellation and maximum cache age in milliseconds.
 * @returns Average score and vote count.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function getAudienceRating(filmId: number, { maxAge = 0, signal }: { maxAge?: number; signal?: AbortSignal } = {}) {
  const cached = audienceCache.get(filmId);
  if (cached && Date.now() - cached.at < maxAge) return cached.value;
  const { rating } = await request<{ rating: { average_score: number; votes: number } }>(filmRating(filmId), { signal });
  const value = { average: rating.average_score, count: rating.votes };
  audienceCache.set(filmId, { at: Date.now(), value });
  return value;
}

/**
 * Reads the current account score for a film.
 *
 * @param filmId - Film identifier.
 * @returns The personal score, or zero when the account has no rating.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function getMyScore(filmId: number) {
  const { rating } = await request<{ rating: { score: number } | null }>(`${filmRating(filmId)}/me`);
  return rating?.score || 0;
}

/**
 * Saves a personal film score and invalidates the cached audience summary.
 *
 * @param filmId - Film identifier.
 * @param score - Score accepted by the server, normally an integer from 1 to 10.
 * @returns The API acknowledgement.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function setMyScore(filmId: number, score: number) {
  const result = await request(filmRating(filmId), { method: 'PUT', body: { score } });
  audienceCache.delete(filmId);
  return result;
}

/**
 * Deletes a personal film score and invalidates the cached audience summary.
 *
 * @param filmId - Film identifier.
 * @returns The API acknowledgement.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function deleteMyScore(filmId: number) {
  const result = await request(filmRating(filmId), { method: 'DELETE' });
  audienceCache.delete(filmId);
  return result;
}

/**
 * Reads twenty reviews and uses current author names from the API.
 *
 * @param filmId - Film identifier.
 * @param offset - Review offset, defaulting to zero.
 * @param options - Shared transport settings, including cancellation and fresh reads.
 * @returns Normalized reviews, next offset and whether more reviews remain. Missing author metadata
 *   uses display defaults.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function getReviewsPage(filmId: number, offset = 0, options: RequestOptions = {}) {
  const data = await request<{ reviews: ReviewResponse[]; total: number }>(filmReviews(filmId), {
    ...options, params: { limit: PAGE, offset },
  });
  const nextOffset = offset + PAGE;
  return {
    reviews: data.reviews.map(item => toReview(item.author_is_private ? { ...item, author_id: 0 } : item)),
    nextOffset,
    hasMore: nextOffset < data.total,
  };
}

/**
 * Searches paginated reviews for an author, stopping after fifty pages.
 *
 * @param filmId - Film identifier.
 * @param userId - Author account identifier.
 * @param options - Shared read settings.
 * @param page - Initial zero-based page, normally omitted.
 * @returns The matching review, or null when the bounded search finds none.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function findMyReview(filmId: number, userId: number, options: RequestOptions = {}, page = 0): Promise<Review | null> {
  const { reviews, hasMore } = await getReviewsPage(filmId, page * PAGE, options);
  const mine = reviews.find((item) => item.author.id === userId);
  if (mine) return mine;
  return hasMore && page + 1 < MAX_PAGES ? findMyReview(filmId, userId, options, page + 1) : null;
}

/**
 * Creates the current account review for a film.
 *
 * @param filmId - Film identifier.
 * @param values - Review title, text and spoiler flag.
 * @returns The decoded creation response.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 * @throws {ApiError} With status 409 when the account already has a review.
 */
export const createReview = (filmId: number, values: ReviewValues) =>
  request(filmReviews(filmId), { method: 'POST', body: toBody(values) });

/**
 * Updates an existing review using the version last read by the caller.
 *
 * @param id - Review identifier.
 * @param values - Updated title, text and spoiler flag.
 * @param version - Expected current server version.
 * @returns The normalized updated review.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 * @throws {ApiError} With status 409 when the review has changed on the server.
 */
export async function updateReview(id: number, values: ReviewValues, version: number) {
  const data = await request<{ review: ReviewResponse }>(review(id), {
    method: 'PUT',
    body: { ...toBody(values), version },
  });
  return toReview(data.review);
}

/**
 * Deletes the current account review.
 *
 * @param id - Review identifier.
 * @returns The API acknowledgement.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export const deleteReview = (id: number) => request(review(id), { method: 'DELETE' });
