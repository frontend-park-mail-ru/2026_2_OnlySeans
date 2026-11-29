import './film-page.css';
import templateSource from './FilmPage.hbs';
import { Component } from '../../core/component.js';
import countries from '../../config/filter-countries.json';
import { getFilm } from '../../api/films.js';
import { filmPremiere } from '../../services/film-premiere.js';
import { getFilmPeople } from '../../api/people.js';
import { loadInto } from '../../components/status-message/load-into.js';
import { BackLink } from '../../components/back-link/BackLink.js';
import { searchReturn } from '../../services/search-state.js';
import { calendarReturn } from '../../services/release-calendar.js';
import { genreReturn } from '../../services/genre-state.js';
import { FilmHero } from './film-hero/FilmHero.js';
import { FilmAbout } from './about/FilmAbout.js';
import { loadAssets } from '../../core/assets.js';
import { HttpStatus } from '../../api/errors.js';

const template = await loadAssets({ template: templateSource });

export class FilmPage extends Component {
  static template = template;

  #request = null;

  prepare() {
    this.#request = this.#fetch();
    return Promise.allSettled([this.#request]);
  }

  /** Loads the film and its credits, premiere and countries. Missing supplementary data leaves the film available. */
  #fetch() {
    const { id } = this.props.params;
    const countryNames = import('../../config/film-country-codes.json')
      .then(({ default: codes }) => (codes[id] || []).map(code => countries[code]))
      .catch(() => []);
    return Promise.all([
      getFilm(id),
      getFilmPeople(id).catch(() => []),
      filmPremiere(Number(id)).catch(() => null),
      countryNames,
    ]);
  }

  onRender() {
    document.title = 'Фильм | Frame';
    this.#load();
  }

  #load() {
    loadInto(this, 'hero', {
      loading: 'Загружаем фильм...',
      skeleton: { variant: 'film' },
      load: () => {
        const request = this.#request ?? this.#fetch();
        this.#request = null;
        return request;
      },
      render: ([film, people, premiere, countryNames]) => {
        if (premiere) Object.assign(film, premiere);
        document.title = `${film.title} | Frame`;
        const parent = searchReturn(this.props.query) ?? calendarReturn(this.props.query) ?? genreReturn(this.props.query) ??
          (film.isSeries ? { href: '/series', text: 'Сериалы' } : { href: '/films', text: 'Фильмы' });
        const source = history.state?.pageReturn?.href;
        this.insert('back', new BackLink({
          href: source || parent.href, text: source && source !== parent.href ? 'Назад' : parent.text, pageBack: true,
        }));
        const hero = new FilmHero({ film });
        this.insert('about', new FilmAbout({
          film,
          people,
          countryNames,
          onAudience: (audience) => hero.setAudienceRating(audience),
        }));
        return hero;
      },
      failure: (error) =>
        error.status === HttpStatus.NOT_FOUND
          ? { text: 'Такого фильма нет в каталоге.', retry: false }
          : 'Не удалось загрузить фильм.',
    });
  }
}
