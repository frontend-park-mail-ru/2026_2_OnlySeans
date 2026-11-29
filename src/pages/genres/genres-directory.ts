import type { Genre } from '../../api/genres.js';
import { countLabel } from '../../core/format.js';
import { genrePath, genreTitle } from '../../services/genre-state.js';
import { genreArt } from './genre-art.js';

/** Builds tiles from aggregated counts in the genre dictionary. */
export function directoryTiles(genres: Genre[]) {
  return genres.map(genre => {
    const { movies, series } = genre;
    const detail = [movies && countLabel(movies, ['фильм', 'фильма', 'фильмов']),
      series && countLabel(series, ['сериал', 'сериала', 'сериалов'])].filter(Boolean).join(' · ');
    return { name: genreTitle(genre.name), href: genrePath(genre.slug), cover: genreArt(genre.slug),
      detail, count: movies && series ? (movies + series) + ' в каталоге' : detail || 'Пока нет фильмов' };
  });
}
