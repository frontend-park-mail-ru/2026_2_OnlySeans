/**
 * Genre filters, sort order and navigation state encoded in local routes.
 * @module
 */
import { currentPageNumber } from './feed-state.js';

/**
 * Supported genre sort values and their Russian labels.
 */
export const sortLabels = { rating: 'По рейтингу', newest: 'Сначала новые', title: 'По названию' };
/**
 * Genre sort identifier accepted by the page.
 */
export type GenreSort = keyof typeof sortLabels;
/**
 * Normalized genre filter state with a one-based page number.
 */
export interface GenreState { type: 'all' | 'movie' | 'series'; year: string; sort: GenreSort; page: number }

/**
 * Normalizes genre query parameters and substitutes defaults for invalid values.
 *
 * @param query - Current URL search parameters.
 * @returns Film type, four-digit year or empty year, sort and page.
 */
export function genreState(query: URLSearchParams): GenreState {
  const type = query.get('type');
  const sort = query.get('sort');
  const year = query.get('year') || '';
  return { type: type === 'movie' || type === 'series' ? type : 'all',
    sort: Object.hasOwn(sortLabels, sort) ? sort as GenreSort : 'rating',
    year: /^\d{4}$/.test(year) ? year : '', page: currentPageNumber(query) };
}

function parameters(state: GenreState) {
  const query = new URLSearchParams();
  if (state.type !== 'all') query.set('type', state.type);
  if (state.year) query.set('year', state.year);
  if (state.sort !== 'rating') query.set('sort', state.sort);
  if (state.page > 1) query.set('page', String(state.page));
  return query;
}

/**
 * Builds a genre URL, omitting default filters and encoding the slug.
 *
 * @param slug - Backend genre slug.
 * @param state - Optional normalized filters and page.
 * @returns A local genre route.
 */
export function genrePath(slug: string, state?: GenreState) {
  const query = state && parameters(state).toString();
  return '/genres/' + encodeURIComponent(slug) + (query ? '?' + query : '');
}

/**
 * Builds a film link preserving its originating genre selection.
 *
 * @param id - Film identifier.
 * @param slug - Originating genre slug.
 * @param state - Genre filters and page to restore.
 * @returns A local film route containing fromGenre and filter parameters.
 */
export function genreFilmPath(id: number, slug: string, state: GenreState) {
  const query = parameters(state);
  query.set('fromGenre', slug);
  return '/film/' + id + '?' + query;
}

/**
 * Validates the originating genre slug and rebuilds its filtered selection URL.
 *
 * @param query - Film detail query parameters.
 * @returns Return-link text and href, or null for absent or invalid genre context.
 */
export function genreReturn(query: URLSearchParams) {
  const slug = query.get('fromGenre');
  if (!slug || slug === '.' || slug === '..' || slug.includes('/')) return null;
  return { href: genrePath(slug, genreState(query)), text: 'К фильмам жанра' };
}

/**
 * Capitalizes the first character of a Russian genre label.
 *
 * @param name - Genre name.
 * @returns Genre heading text.
 */
export function genreTitle(name: string) { return name.charAt(0).toLocaleUpperCase('ru') + name.slice(1); }
