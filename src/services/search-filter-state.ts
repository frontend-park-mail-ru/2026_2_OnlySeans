/** Canonical filter URLs and shared selection rules for desktop popovers and the mobile draft. @module */
import { filterKeys } from './search-state.js';
import countries from '../config/filter-countries.json';

export const MIN_YEAR = 1888;
export const MAX_YEAR = new Date().getFullYear();
export const AGES = ['0', '6', '12', '16', '18'];
export const LIST_FILTERS = [
  { key: 'list_watched', list: 'watched', label: 'Просмотренные' },
  { key: 'list_watchlater', list: 'watchlater', label: 'Смотреть позже' },
  { key: 'list_favorite', list: 'favorite', label: 'Избранное' },
] as const;
export const SORTS = { relevance: 'По релевантности', popularity: 'По популярности', rating: 'По рейтингу',
  release_date: 'По дате выхода', added_at: 'По дате добавления' };
/** Production catalogue country dictionary; codes match PR39 country facets. */
export const COUNTRIES = countries;
export type FilterGroup = 'genres' | 'countries' | 'year' | 'rating' | 'age' | 'advanced' | 'sort' | 'roles';
const groups: Record<FilterGroup, readonly string[]> = {
  genres: ['genre_include', 'genre_exclude', 'genre_mode'], countries: ['country_include', 'country_exclude', 'country_mode'],
  year: ['year_from', 'year_to'], rating: ['rating_from', 'rating_to'], age: ['age_rating'],
  advanced: ['match', ...LIST_FILTERS.map(item => item.key)], sort: ['sort'], roles: ['role_include', 'role_exclude', 'role_mode'],
};
export const allFilterKeys = [...filterKeys, ...LIST_FILTERS.map(item => item.key)];
const arrays = ['genre_include', 'genre_exclude', 'country_include', 'country_exclude', 'age_rating', 'role_include', 'role_exclude'];

/** Deduplicates repeated facets, resolves contradictions and keeps defaults out of URLs. */
export function canonicalFilters(source: URLSearchParams) {
  const query = new URLSearchParams(source);
  for (const key of arrays) {
    const values = [...new Set(query.getAll(key).filter(Boolean))].sort();
    query.delete(key);
    values.forEach(value => query.append(key, value));
  }
  for (const facet of ['genre', 'country', 'role']) {
    const excluded = new Set(query.getAll(facet + '_exclude'));
    const included = query.getAll(facet + '_include').filter(value => !excluded.has(value));
    query.delete(facet + '_include');
    included.forEach(value => query.append(facet + '_include', value));
    const mode = query.get(facet + '_mode');
    if (!['all', 'any'].includes(mode)) query.delete(facet + '_mode');
  }
  for (const { key } of LIST_FILTERS) if (!['hide', 'only'].includes(query.get(key))) query.delete(key);
  if (query.get('genre_mode') === 'all') query.delete('genre_mode');
  if (query.get('role_mode') === 'all') query.delete('role_mode');
  if (query.get('country_mode') === 'any') query.delete('country_mode');
  if (query.get('sort') === 'relevance') query.delete('sort');
  if (query.get('match') === 'all') query.delete('match');
  if (query.has('sort') && !Object.hasOwn(SORTS, query.get('sort'))) query.delete('sort');
  if (query.has('match') && query.get('match') !== 'title') query.delete('match');
  for (const [prefix, min, max, step] of [['year', MIN_YEAR, 2200, 1], ['rating', 1, 10, 0.1]] as const) {
    for (const suffix of ['from', 'to']) {
      const key = prefix + '_' + suffix;
      if (!query.has(key)) continue;
      const number = Number(query.get(key));
      if (!Number.isFinite(number) || !query.get(key)) query.delete(key);
      else query.set(key, String(Number((Math.round(Math.max(min, Math.min(max, number)) / step) * step).toFixed(1))));
    }
    if (query.has(prefix + '_from') && query.has(prefix + '_to') && Number(query.get(prefix + '_from')) > Number(query.get(prefix + '_to'))) {
      const low = query.get(prefix + '_to'); query.set(prefix + '_to', query.get(prefix + '_from')); query.set(prefix + '_from', low);
    }
  }
  const ages = query.getAll('age_rating').filter(age => AGES.includes(age));
  query.delete('age_rating'); ages.forEach(age => query.append('age_rating', age));
  query.sort();
  return query;
}

/** Removes one group or all filter conditions, preserving the query and selected result tab. */
export function resetFilters(source: URLSearchParams, group?: FilterGroup) {
  const query = new URLSearchParams(source);
  for (const key of group ? groups[group] : allFilterKeys) query.delete(key);
  query.delete('page');
  return canonicalFilters(query);
}

/** Counts active filter groups; sort order is deliberately not a condition. */
export function activeFilterCount(query: URLSearchParams, people = false) {
  const keys: FilterGroup[] = people ? ['roles'] : ['genres', 'countries', 'year', 'rating', 'age', 'advanced'];
  return keys.filter(group => groups[group].some(key => query.has(key) && !key.endsWith('_mode'))).length;
}

/** Whether a film search requires a current-account library intersection. */
export const hasListFilters = (query: URLSearchParams) => LIST_FILTERS.some(({ key }) => ['only', 'hide'].includes(query.get(key)));

/** API defaults to country intersection; the Figma default is any selected country. */
export function apiFilterParams(source: URLSearchParams) {
  const query = new URLSearchParams();
  for (const key of filterKeys) for (const value of source.getAll(key)) if (value) query.append(key, value);
  if (source.has('country_include') && !source.has('country_mode')) query.set('country_mode', 'any');
  return query;
}
