import { discussionView, rememberDiscussion } from '../../../services/film-discussion-state.js';
import './film-about.css';
import templateSource from './FilmAbout.hbs';
import { Component } from '../../../core/component.js';
import { store } from '../../../core/store.js';
import { countLabel } from '../../../core/format.js';
import { getSimilarFilms } from '../../../api/films.js';
import { genrePath } from '../../../services/genre-state.js';
import { SectionHeading } from '../../../components/section-heading/SectionHeading.js';
import { MovieGrid } from '../../../components/movie-grid/MovieGrid.js';
import { StatusMessage } from '../../../components/status-message/StatusMessage.js';
import { loadInto } from '../../../components/status-message/load-into.js';
import { getFilmLocations } from '../../../api/film-locations.js';
import { FilmLocations } from '../locations/FilmLocations.js';
import { FilmPeople } from './FilmPeople.js';
import { isUpcoming } from '../../../services/film-premiere.js';
import { FilmRating } from './FilmRating.js';
import { loadDiscussions } from '../../discussions/DiscussionsPage.js';
import { FilmReviews } from '../reviews/FilmReviews.js';
import { loadMyReview } from '../../../services/my-review.js';
import { loadAssets } from '../../../core/assets.js';

const template = await loadAssets({ template: templateSource });

const SIMILAR_COUNT = 6;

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
    this.#setupDetailsTabs();
    this.watch(store.watch('user', () => this.#loadMine()));
    this.insert('similar-heading', new SectionHeading({ title: 'Похожие фильмы и сериалы' }));
    this.#loadSimilar();
  }

  #setupDetailsTabs() {
    this.insert('rating', new FilmRating({ film: this.props.film, onAudience: this.props.onAudience }));
    this.insert('reviews', new FilmReviews({ film: this.props.film }));
    const switcher = this.find<HTMLElement>('.film-about__switcher');
    const tabs = this.findAll<HTMLButtonElement>('.film-about__switch');
    const locationsTab = this.find<HTMLButtonElement>('#film-locations-tab');
    const locationsPanel = this.find<HTMLElement>('#film-locations-panel');
    let locationSection: FilmLocations | undefined;
    const discussionsTab = this.find<HTMLButtonElement>('#film-discussions-tab');

    const select = (tab: HTMLButtonElement) => {
      rememberDiscussion(this.props.film.id, { open: tab === discussionsTab });
      for (const button of tabs) {
        const selected = button === tab;
        this.find('#' + button.getAttribute('aria-controls')).hidden = !selected;
        button.setAttribute('aria-selected', String(selected));
        button.tabIndex = selected ? 0 : -1;
      }
      if (tab === discussionsTab && this.find('[data-slot="discussions"]')) {
        void loadDiscussions(this, this.props.film);
      }
      if (tab === locationsTab && locationSection && !locationSection.element) {
        this.insert(locationsPanel, locationSection);
      }
    };

    for (const tab of tabs) this.on('click', () => select(tab), tab);
    this.on('keydown', (event) => {
      const index = tabs.indexOf(event.target as HTMLButtonElement);
      const destinations = {
        Home: 0,
        End: tabs.length - 1,
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length,
      };
      const next = tabs[destinations[event.key]];
      if (!next) return;
      event.preventDefault();
      select(next);
      next.focus();
    }, switcher);

    if (discussionView(this.props.film.id).open) {
      select(discussionsTab);
    } else if (window.location.hash === '#film-locations-title') {
      select(locationsTab);
      const frame = requestAnimationFrame(() => switcher.scrollIntoView({ block: 'start' }));
      this.watch(() => cancelAnimationFrame(frame));
    }

    const request = new AbortController();
    this.watch(() => request.abort());
    void loadInto(this, 'locations', {
      loading: 'Загружаем места фильма…',
      load: () => getFilmLocations(this.props.film.id, request.signal),
      render: (locations) => {
        locationSection = new FilmLocations({ locations });
        return locationsPanel.hidden ? null : locationSection;
      },
      failure: () => 'Не удалось загрузить места фильма.',
    });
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
      load: async () => (await getSimilarFilms(film.id, controller.signal)).slice(0, SIMILAR_COUNT),
      render: (films) =>
        films.length
          ? new MovieGrid({ films, view: 'grid' })
          : new StatusMessage({ text: 'Похожих пока нет.' }),
      failure: () => 'Не удалось подобрать похожие.',
    });
  }
}
