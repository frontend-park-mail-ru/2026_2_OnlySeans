/**
 * Genre dictionary and full genre selections with short-lived in-memory caches.
 * @module
 */
import { request } from './http.js';

/**
 * Genre identifier, display name and stable URL slug returned by the API.
 */
export interface Genre { id: number; name: string; slug: string; movies: number; series: number; years: number[] | null }
let dictionary: { at: number; genres: Genre[] };
const freshFor = 60000;

/**
 * Returns the genre dictionary, reusing a successful response for up to one minute.
 *
 * @param signal - Cancels a network read when a cached dictionary is unavailable.
 * @returns Backend genre entries.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function getGenres(signal: AbortSignal) {
  if (dictionary && Date.now() - dictionary.at < freshFor) return dictionary.genres;
  const { genres } = await request<{ genres: Genre[] }>('/genres', { signal });
  dictionary = { at: Date.now(), genres };
  return genres;
}
