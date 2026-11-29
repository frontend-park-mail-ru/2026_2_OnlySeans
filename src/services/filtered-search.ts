/** Applies the account's search preferences and selects paginated API results. @module */
import { searchResults, PAGE_SIZE } from '../api/search.js';
import { ApiError } from '../api/http.js';
import { store } from '../core/store.js';
import { canonicalFilters, hasListFilters } from './search-filter-state.js';
import { readJson, StorageKey } from './storage.js';

export class SearchLoginRequired extends Error {}

/** Reads a single page. The API resolves list membership from the current session. */
export async function filteredSearch(query: URLSearchParams, tab: string, offset: number, signal: AbortSignal, limit = PAGE_SIZE, peoplePreview = true) {
  query = new URLSearchParams(query);
  if (readJson(StorageKey.HIDE_ADULT_SEARCH, false) === true) {
    const ages = query.getAll('age_rating').filter(value => value !== '18');
    query.delete('age_rating');
    (ages.length ? ages : ['0', '6', '12', '16']).forEach(value => query.append('age_rating', value));
  }
  const personal = tab !== 'persons' && hasListFilters(query);
  const owner = store.get('user')?.id;
  if (personal && !owner) throw new SearchLoginRequired('Войдите, чтобы искать в своих списках.');
  try {
    const page = await searchResults(query, tab, offset, signal, limit, peoplePreview);
    signal.throwIfAborted();
    if (personal && owner !== store.get('user')?.id) throw new SearchLoginRequired('Аккаунт изменился. Повторите поиск.');
    return page;
  } catch (error) {
    if (personal && error instanceof ApiError && error.status === 401) throw new SearchLoginRequired('Войдите, чтобы искать в своих списках.');
    throw error;
  }
}

/** Reads totals for a mobile filter draft without loading a full result page. */
export async function previewFilteredSearch(query: URLSearchParams, tab: string, signal: AbortSignal) {
  const data = await filteredSearch(canonicalFilters(query), tab, 0, signal, 1, false);
  return data.counts[tab === 'all' ? 'total' : tab];
}
