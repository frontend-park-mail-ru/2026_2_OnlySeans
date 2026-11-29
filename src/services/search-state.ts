/**
 * Search URL state, safe query normalization and best-effort recent search history.
 * @module
 */
const HISTORY_KEY = 'frame:recent-searches';
/** Notifies mounted search controls when the local recent-query list changes. */
const SEARCH_HISTORY_CHANGED = 'frame:search-history-changed';

/** Subscribes a mounted search view and returns its lifecycle cleanup. */
export function watchQueryHistory(listener: () => void) {
  window.addEventListener(SEARCH_HISTORY_CHANGED, listener);
  return () => window.removeEventListener(SEARCH_HISTORY_CHANGED, listener);
}
/**
 * Search tab identifiers and their Russian navigation labels.
 */
export const tabs = { all: 'Всё', movies: 'Фильмы', series: 'Сериалы', persons: 'Люди' };
/**
 * Query keys forwarded from the search page to result endpoints.
 */
export const filterKeys = ['genre_include', 'genre_exclude', 'genre_mode', 'country_include', 'country_exclude', 'country_mode',
  'year_from', 'year_to', 'rating_from', 'rating_to', 'age_rating', 'role_include', 'role_exclude', 'role_mode', 'match', 'sort'] as const;

/**
 * Builds a search route from a query string value or existing search parameters.
 *
 * @param params - Search text placed in q, or full URLSearchParams.
 * @returns A local /search route.
 */
export function searchPath(params: URLSearchParams | string = '') {
  const query = typeof params === 'string' ? new URLSearchParams(params ? { q: params } : {}) : params;
  return '/search' + (query.size ? '?' + query : '');
}

/**
 * Builds a film or person route carrying the original search parameters for a return link.
 *
 * @param type - film or person route kind.
 * @param id - Entity identifier.
 * @param params - Search parameters to preserve.
 * @returns The detail route with encoded fromSearch state.
 */
export function detailPath(type: 'film' | 'person', id: number, params: URLSearchParams) {
  return '/' + type + '/' + id + '?' + new URLSearchParams({ fromSearch: params.toString() });
}

/**
 * Reconstructs a local search destination from a detail page fromSearch parameter.
 *
 * @param query - Detail page URL parameters.
 * @returns Return-link text and href, or null when no search context exists.
 */
export function searchReturn(query: URLSearchParams) {
  if (!query.has('fromSearch')) return null;
  return { href: searchPath(new URLSearchParams(query.get('fromSearch'))), text: 'К поиску' };
}

/**
 * Trims surrounding whitespace and limits search text to two hundred Unicode code points.
 *
 * @param value - Raw search input.
 * @returns The cleaned search text.
 */
export function cleanQuery(value: string) {
  return [...value.trim()].slice(0, 200).join('');
}

/**
 * Reads up to six string entries from local search history.
 *
 * @returns Recent queries, or an empty array for invalid or inaccessible storage.
 */
export function recentQueries(): string[] {
  try {
    const entries = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(entries) ? entries.filter((s) => typeof s === 'string').slice(0, 6) : [];
  } catch { return []; }
}

/**
 * Saves a query of at least two code points, deduplicates case-insensitively, and retains six entries.
 *
 * @param query - Search text to remember. An absent or empty value clears history.
 */
export function saveQuery(query?: string) {
  try {
    if (!query) localStorage.removeItem(HISTORY_KEY);
    else if ([...query].length >= 2) {
      const previous = recentQueries().filter((s) => s.toLowerCase() !== query.toLowerCase());
      localStorage.setItem(HISTORY_KEY, JSON.stringify([query, ...previous].slice(0, 6)));
    }
  } catch { /* Search also works when local storage is unavailable. */ }
  window.dispatchEvent(new Event(SEARCH_HISTORY_CHANGED));
}

/** Removes one recent query case-insensitively while preserving the remaining order. */
export function removeQuery(query: string) {
  try {
    const remaining = recentQueries().filter(value => value.toLowerCase() !== query.toLowerCase());
    if (remaining.length) localStorage.setItem(HISTORY_KEY, JSON.stringify(remaining));
    else localStorage.removeItem(HISTORY_KEY);
  } catch { /* History must not prevent searching when storage is unavailable. */ }
  window.dispatchEvent(new Event(SEARCH_HISTORY_CHANGED));
}
