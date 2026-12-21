/**
 * Film API readers and conversion from backend fields to the shared UI film model.
 * @module
 */
import { assetUrl, request } from './http.js';

const CATALOG_PAGE_LIMIT = 100;
const CATALOG_CONCURRENCY = 4;

/**
 * Film payload returned by the backend. Detail fields can be absent in list responses.
 */
export interface FilmResponse {
  id: number;
  title: string;
  original_title?: string;
  film_type: string;
  release_year: number;
  release_date?: string | null;
  rating?: number;
  duration_min?: number;
  age_limit?: number;
  age_limit_unknown?: boolean;
  description?: string;
  poster_url?: string;
  trailer_url?: string;
  genres?: { name: string; slug?: string }[];
  seasons?: { episodes: number }[];
}

/**
 * Normalized UI film model produced by toFilm, including resolved poster URLs.
 */
export type Film = ReturnType<typeof toFilm>;
type FilmList = { films: FilmResponse[]; total: number };

/**
 * Normalizes backend field names and supplies display defaults for absent film details.
 *
 * @param film - Backend film payload.
 * @returns A UI film with genre labels, resolved poster URL and nullable duration and age limit.
 */
export const toFilm = (film: FilmResponse) => ({
  id: film.id,
  title: film.title,
  originalTitle: film.original_title || '',
  type: film.film_type,
  isSeries: film.film_type === 'series',
  year: film.release_year,
  releaseDate: film.release_date,
  rating: film.rating ?? null,
  duration: film.duration_min || null,
  ageLimit: film.age_limit_unknown || film.age_limit == null ? null : film.age_limit,
  description: film.description || '',
  poster: assetUrl(film.poster_url),
  trailer: film.trailer_url || '',
  genres: (film.genres || []).map((genre) => genre.name),
  genreEntries: film.genres || [],
  seasons: film.seasons || [],
});

/** Reads a bounded page of detailed cards for a carousel or related films. */
export async function getFilmCards(limit: number, signal?: AbortSignal, genre?: string) {
  const page = await request<FilmList>('/films', {
    params: { limit, details: true, ...(genre ? { genre } : {}) }, signal,
  });
  return page.films.map(toFilm);
}

/**
 * Reads the complete catalogue with film details, fetching at most four pages at a time.
 * The first response determines the effective server page size; results retain server order.
 *
 * @param options - Optional AbortSignal forwarded to each page request.
 * @returns All normalized films in server order.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function getFilms({ signal }: { signal?: AbortSignal } = {}) {
  const read = (limit: number, offset: number) => request<FilmList>('/films', {
    params: { details: true, limit, offset }, signal,
  });
  const first = await read(CATALOG_PAGE_LIMIT, 0);
  const pageSize = first.films.length;
  const pages = [first];
  if (!pageSize) return [];
  for (let offset = pageSize; offset < first.total; offset += pageSize * CATALOG_CONCURRENCY) {
    const offsets = Array.from({ length: CATALOG_CONCURRENCY }, (_, index) => offset + index * pageSize)
      .filter(next => next < first.total);
    pages.push(...await Promise.all(offsets.map(next => read(pageSize, next))));
  }
  return pages.flatMap((page) => page.films.map(toFilm));
}

/**
 * Reads a film by its numeric identifier.
 *
 * @param id - Film identifier encoded into the route.
 * @param options - Optional request cancellation.
 * @returns The normalized film.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export const getFilm = async (id: number | string, { signal }: { signal?: AbortSignal } = {}) =>
  toFilm((await request<{ film: FilmResponse }>(`/films/${encodeURIComponent(id)}`, { signal })).film);

/** Reads film recommendations in the order returned by the backend. */
export async function getSimilarFilms(id: number, signal?: AbortSignal) {
  const { films } = await request<{ films: FilmResponse[] }>(`/films/${encodeURIComponent(id)}/similar`, { signal });
  return films.map(toFilm);
}

/**
 * Reads one catalogue page and keeps films with an explicit poster URL.
 *
 * @param limit - Maximum number of films requested from the server.
 * @param options - Optional request cancellation.
 * @returns Title and absolute poster URL pairs. The count can be smaller than limit.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function getFilmPosters(limit: number, { signal }: { signal?: AbortSignal } = {}) {
  const { films } = await request<FilmList>('/films', { params: { limit }, signal });
  return films
    .filter((film) => film.poster_url)
    .map((film) => ({
      title: film.title,
      poster: assetUrl(film.poster_url),
    }));
}
