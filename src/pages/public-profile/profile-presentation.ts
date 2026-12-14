import type { ProfileFilm } from '../../api/profile.js';
import { assetUrl } from '../../api/http.js';

export const profileTab = (query: URLSearchParams) => {
  const value = query.get('tab') || 'profile';
  return ['ratings', 'watched', 'watch-later', 'favorites', 'reviews'].includes(value) ? value : 'profile';
};

export function sectionCount(section: string, count: number) {
  const forms = section === 'reviews' ? ['отзыв', 'отзыва', 'отзывов']
    : section === 'ratings' ? ['оценка', 'оценки', 'оценок'] : ['фильм', 'фильма', 'фильмов'];
  const last = count % 10;
  const index = count % 100 >= 11 && count % 100 <= 14 ? 2 : last === 1 ? 0 : last >= 2 && last <= 4 ? 1 : 2;
  return `${count} ${forms[index]}`;
}

export const profileMovie = (film: ProfileFilm) => ({
  readOnly: true,
  personalScore: film.score,
  metaLabel: [film.year, film.genres.split(',').slice(0, 2).join(',').trim()].filter(Boolean).join(' · '),
  film: { id: film.id, title: film.title, year: film.year, poster: assetUrl(film.poster), rating: 0,
    isSeries: film.type === 'series', ageLimit: film.age_limit },
});

export const emptySection = (section: string) => ({
  ratings: 'Здесь появятся фильмы, которым пользователь поставит оценку.',
  watched: 'Пользователь пока не отметил просмотренные фильмы.',
  'watch-later': 'Пользователь пока не сохранил фильмы на потом.',
  favorites: 'Пользователь пока не добавил фильмы в избранное.',
  reviews: 'Пользователь пока не написал отзывов.',
}[section] || 'В этом разделе пока ничего нет.');
