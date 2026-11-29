/** Labels and summaries for groups in the filter panel. @module */
import { LIST_FILTERS, type FilterGroup } from '../../services/search-filter-state.js';

export function filterGroups(query: URLSearchParams, people: boolean) {
  const total = (prefix: string) => query.getAll(prefix + '_include').length + query.getAll(prefix + '_exclude').length;
  const range = (from: string, to: string) => query.has(from) || query.has(to)
    ? (query.get(from) || '…') + '–' + (query.get(to) || '…') : 'Все';
  const groups: { key: FilterGroup; label: string; summary: string }[] = people
    ? [{ key: 'roles', label: 'Профессия', summary: total('role') ? String(total('role')) : 'Все' }]
    : [
      { key: 'genres', label: 'Жанры', summary: total('genre') ? String(total('genre')) : 'Все' },
      { key: 'countries', label: 'Страны', summary: total('country') ? String(total('country')) : 'Все' },
      { key: 'year', label: 'Год', summary: range('year_from', 'year_to') },
      { key: 'rating', label: 'Рейтинг', summary: range('rating_from', 'rating_to') },
      { key: 'age', label: 'Возраст', summary: query.getAll('age_rating').map(age => age + '+').join(', ') || 'Все' },
      { key: 'advanced', label: 'Расширенный', summary: query.has('match') || LIST_FILTERS.some(({ key }) => query.has(key)) ? 'Есть' : '–' },
    ];
  groups.push({ key: 'sort', label: 'Сортировка', summary: ({ popularity: 'популярность', rating: 'рейтинг', release_date: 'выход', added_at: 'добавление' }[query.get('sort')] || 'совпадение') });
  return groups;
}
