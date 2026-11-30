import './film-about.css';
import templateSource from './FilmAbout.hbs';
import { Component } from '../../../core/component.js';
import { store } from '../../../core/store.js';
import { countLabel } from '../../../core/format.js';
import { getFilmCards } from '../../../api/films.js';
import { genrePath } from '../../../services/genre-state.js';
import { SectionHeading } from '../../../components/section-heading/SectionHeading.js';
import { MovieGrid } from '../../../components/movie-grid/MovieGrid.js';
import { StatusMessage } from '../../../components/status-message/StatusMessage.js';
import { loadInto } from '../../../components/status-message/load-into.js';
import { FilmPeople } from './FilmPeople.js';
import { isUpcoming } from '../../../services/film-premiere.js';
import { FilmRating } from './FilmRating.js';
import { FilmReviews } from '../reviews/FilmReviews.js';
import { loadMyReview } from '../../../services/my-review.js';
import { loadAssets } from '../../../core/assets.js';

const template = await loadAssets({ template: templateSource });

const SIMILAR_COUNT = 6;

function similarFilms(film, catalog) {
  const genres = new Set(film.genres);
  return catalog
    .filter((other) => other.id !== film.id)
    .map((other) => ({ other, shared: other.genres.filter((genre) => genres.has(genre)).length }))
    .filter(({ shared }) => shared > 0)
    .sort((a, b) => b.shared - a.shared)
    .slice(0, SIMILAR_COUNT)
    .map(({ other }) => other);
}

export class FilmAbout extends Component {
  static template = template;

  context() {
    const { film } = this.props;
    const details = [
      { term: 'Год', value: film.year },
      { term: 'Страны производства', value: this.props.countryNames.join(', ') || 'Нет данных' },
      { term: 'Тип', value: film.isSeries ? 'Сериал' : 'Фильм' },
      { term: 'Жанры', value: film.genres.join(', '), genres: film.genreEntries?.map((g) => ({ name: g.name, href: g.slug && genrePath(g.slug) })) },
      {
        term: film.isSeries ? 'Серия' : 'Длительность',
        value: film.duration ? `${film.duration} мин` : '',
      },
      { term: 'Возраст', value: film.ageLimit === null ? '' : `${film.ageLimit}+` },
      { term: 'Сезоны', value: this.#seasons() },
    ];
    return { film, details: details.filter((item) => item.value) };
  }

  onRender() {
    const { people = [] } = this.props;
    if (people.length) this.insert('people', new FilmPeople({ people }));
    else this.find('[data-slot="people"]').remove();
    this.#loadMine();
    this.insert('rating', new FilmRating({ film: this.props.film, onAudience: this.props.onAudience }));
    this.insert('reviews', new FilmReviews({ film: this.props.film }));
    this.watch(store.watch('user', () => this.#loadMine()));
    this.insert('similar-heading', new SectionHeading({ title: 'Похожие фильмы и сериалы' }));
    this.#loadSimilar();
  }

  #loadMine() {
    if (this.props.film.releaseDate === undefined || isUpcoming(this.props.film)) return;
    loadMyReview(this.props.film.id).catch(() => {});
  }

  #seasons() {
    const { seasons } = this.props.film;
    if (!seasons.length) return '';
    const episodes = seasons.reduce((sum, season) => sum + season.episodes, 0);
    const seasonText = countLabel(seasons.length, ['сезон', 'сезона', 'сезонов']);
    return `${seasonText}, ${countLabel(episodes, ['серия', 'серии', 'серий'])}`;
  }

  #loadSimilar() {
    const controller = new AbortController();
    this.watch(() => controller.abort());
    const film = this.props.film;
    loadInto(this, 'similar', {
      loading: 'Подбираем похожие...',
      skeleton: { variant: 'films', count: 5 },
      load: async () => similarFilms(film, await getFilmCards(20, controller.signal, film.genreEntries[0]?.slug)),
      render: (films) =>
        films.length
          ? new MovieGrid({ films, view: 'grid' })
          : new StatusMessage({ text: 'Похожих пока нет.' }),
      failure: () => 'Не удалось подобрать похожие.',
    });
  }
}
