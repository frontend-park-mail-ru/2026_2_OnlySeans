/**
 * Search suggestions, filtered result pages and normalized film and person hits.
 * @module
 */
import { ApiError, request, assetUrl } from './http.js';
import { toFilm, type FilmResponse } from './films.js';
import { ROLE_LABELS } from './people.js';
import { countLabel } from '../core/format.js';
import { apiFilterParams, hasListFilters, LIST_FILTERS } from '../services/search-filter-state.js';

interface Counts { total: number; movies: number; series: number; persons: number }
interface FilmHit extends Omit<FilmResponse, 'genres' | 'release_year'> {
  genres?: string[]; year?: number;
}
interface PersonHit { id: number; name: string; photo_url?: string; roles?: string[]; works_count?: number }
interface Hits { counts: Counts; films?: FilmHit[]; persons?: PersonHit[] }
/**
 * Number of results requested for one search continuation batch.
 */
export const PAGE_SIZE = 20;
const recentResponses = new Map<string, { at: number; data: Hits }>();

async function readHits(path: string, params: URLSearchParams, signal: AbortSignal) {
  const key = path + '?' + params;
  if (path.startsWith('/me/')) return request<Hits>(key, { signal });
  const cached = recentResponses.get(key);
  if (cached && Date.now() - cached.at < 45000) return cached.data;
  const data = await request<Hits>(key, { signal });
  if (!signal.aborted) {
    if (recentResponses.size >= 32) recentResponses.delete(recentResponses.keys().next().value);
    recentResponses.set(key, { at: Date.now(), data });
  }
  return data;
}
/**
 * Adapts the search hit year and genre fields to the common film model.
 *
 * @param hit - Backend film search hit.
 * @returns A normalized film suitable for shared movie components.
 */
export const toSearchFilm = (hit: FilmHit) => toFilm({
  ...hit, release_date: hit.release_date || null, release_year: hit.year, genres: (hit.genres || []).map((name) => ({ name })),
});

/** Reads one film-only page and retains the totals for each media type. */
export async function filmSearchPage(params: URLSearchParams, offset = 0, limit = PAGE_SIZE, signal?: AbortSignal) {
  const query = new URLSearchParams(params);
  query.set('offset', String(offset));
  query.set('limit', String(limit));
  const data = await readHits('/search/films', query, signal);
  return { items: (data.films || []).map(toSearchFilm), counts: data.counts };
}

function normalize(data: Hits) {
  return {
    counts: data.counts,
    films: (data.films || []).map(toSearchFilm),
    people: (data.persons || []).map((p) => ({
      id: p.id, name: p.name, photo: assetUrl(p.photo_url),
      roles: (p.roles || []).map((role) => ROLE_LABELS[role] || role).join(' · '),
      works: p.works_count == null ? '' : countLabel(p.works_count, ['работа', 'работы', 'работ']),
    })),
  };
}

/**
 * Reads a three-item suggestion preview, reusing identical successful reads for up to 45 seconds.
 *
 * @param q - Search text already cleaned by the caller.
 * @param signal - Request cancellation.
 * @returns Normalized film and person previews and counts for all result types.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function suggestions(q: string, signal: AbortSignal) {
  return normalize(await readHits('/search/suggest', new URLSearchParams({ q, limit: '3' }), signal));
}

/**
 * Loads a filtered result batch and retries each failed result read once after HTTP 504.
 *
 * @param query - Search parameters containing a non-null q value and supported filters.
 * @param tab - all, movies, series or persons.
 * @param offset - Number of server results already consumed by this tab.
 * @param signal - Cancels pending result requests.
 * @param limit - Maximum items for the selected tab.
 * @param peoplePreview - Includes people alongside mixed search results.
 * @returns Counts and normalized hits. The all tab includes up to four people from its first page.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function searchResults(query: URLSearchParams, tab: string, offset: number, signal: AbortSignal, limit = PAGE_SIZE, peoplePreview = true) {
  const common = apiFilterParams(query);
  common.set('q', (query.get('q') || '').trim());
  const read = async (kind: 'films' | 'persons') => {
    const params = new URLSearchParams(common);
    const preview = tab === 'all' && kind === 'persons';
    params.set('limit', String(preview ? 4 : limit));
    params.set('offset', String(preview ? 0 : offset));
    if (kind === 'films' && ['movies', 'series'].includes(tab)) {
      params.set('type', tab === 'movies' ? 'movie' : 'series');
    }
    if (kind === 'persons' && params.get('sort') !== 'added_at') params.delete('sort');
    const personal = kind === 'films' && hasListFilters(query);
    if (personal) {
      for (const { key } of LIST_FILTERS) if (query.has(key)) params.set(key, query.get(key));
    }
    const path = (personal ? '/me/search/' : '/search/') + kind;
    try {
      return await readHits(path, params, signal);
    } catch (error) {
      if (signal.aborted || !(error instanceof ApiError) || error.status !== 504) throw error;
      return readHits(path, params, signal);
    }
  };
  const films = tab === 'persons' ? null : await read('films');
  const includePeople = tab === 'persons' || (peoplePreview && tab === 'all' && offset === 0 && films.counts.persons > 0);
  const people = includePeople && !signal.aborted ? await read('persons') : null;
  return normalize({ counts: (films || people).counts, films: films?.films, persons: people?.persons });
}

export { getGenres as searchGenres, type Genre } from './genres.js';
