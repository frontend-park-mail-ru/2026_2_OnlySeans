import '../../components/button/button.css';
import './genres.css';
import source from './GenrePage.hbs';
import controlsSource from './GenreControls.hbs';
import resultsSource from './GenreResults.hbs';
import { Component } from '../../core/component.js';
import { skeletonMarkup } from '../../components/skeleton/Skeleton.js';
import { loadAssets } from '../../core/assets.js';
import { countLabel } from '../../core/format.js';
import { getGenres } from '../../api/genres.js';
import type { Film } from '../../api/films.js';
import { filmSearchPage } from '../../api/search.js';
import { SectionHeading } from '../../components/section-heading/SectionHeading.js';
import { VirtualList } from '../../components/virtual-list/VirtualList.js';
import { MovieCard } from '../../components/movie-card/MovieCard.js';
import { genrePath, genreState, genreTitle, genreFilmPath, sortLabels, type GenreState, type GenreSort } from '../../services/genre-state.js';

const [template, controls, results] = await Promise.all([source, controlsSource, resultsSource].map((template) => loadAssets({ template })));
const PAGE_SIZE = 20;
const labels = { all: 'Всё', movie: 'Фильмы', series: 'Сериалы' };

export class GenrePage extends Component {
  static template = template;
  #slug: string = this.props.params.slug;
  #state = genreState(this.props.query);
  #heading: SectionHeading;
  #request: AbortController;
  #grid: VirtualList<Film>;

  reuse(props) {
    if (props.params.slug !== this.#slug) return false;
    const next = genreState(props.query);
    this.props = props;
    if (JSON.stringify(next) === JSON.stringify(this.#state)) return true;
    this.#state = next;
    this.#requestPage();
    return true;
  }

  /** Cancels the previous page request when the selected genre filters change. */
  #requestPage() {
    this.#request?.abort();
    this.#request = new AbortController();
    this.#load(this.#request.signal);
  }

  #clearGrid() {
    if (this.#grid) this.remove(this.#grid);
    this.#grid = null;
  }

  #path(patch: Partial<GenreState>) { return genrePath(this.#slug, { ...this.#state, page: 1, ...patch }); }

  onRender() {
    document.title = 'Жанры | Frame';
    this.#heading = this.insert('heading', new SectionHeading({ title: 'Жанр', level: 1 }));
    this.watch(() => this.#request?.abort());
    this.on('change', (event) => {
      const select = event.target as HTMLSelectElement;
      if (select.matches('[data-year]')) this.props.navigate(this.#path({ year: select.value }));
      if (select.matches('[data-sort]')) this.props.navigate(this.#path({ sort: select.value as GenreSort }));
    });
    this.delegate('click', '[data-retry]', () => this.#requestPage());
    this.#requestPage();
  }

  #message(title: string, message: string, extra = {}) {
    this.find('[data-results]').setAttribute('aria-busy', 'false');
    this.find('[data-status]').textContent = '';
    this.#clearGrid();
    this.find('[data-results]').innerHTML = results({ title, message, ...extra });
  }

  async #load(signal: AbortSignal) {
    this.find('[data-results]').setAttribute('aria-busy', 'true');
    if (!this.#grid) this.find('[data-results]').innerHTML = skeletonMarkup({ variant: 'films', view: 'grid', label: 'Загружаем фильмы жанра…' });
    try {
      const { type, year, sort, page } = this.#state;
      const params = new URLSearchParams({ q: '', genre_include: this.#slug,
        sort: sort === 'rating' ? 'rating' : sort === 'newest' ? 'release_date' : 'title' });
      if (type !== 'all') params.set('type', type);
      if (year) { params.set('year_from', year); params.set('year_to', year); }
      const readPage = async (offset: number, pageSignal: AbortSignal) => {
        const { items, counts } = await filmSearchPage(params, offset, PAGE_SIZE, pageSignal);
        const total = type === 'movie' ? counts.movies : type === 'series' ? counts.series : counts.movies + counts.series;
        return { items, counts, total };
      };
      const [dictionary, first] = await Promise.all([getGenres(signal), readPage(0, signal)]);
      if (signal.aborted) return;
      const genre = dictionary.find((g) => g.slug === this.#slug);
      if (!genre) {
        this.#heading.update({ title: 'Жанр не найден' });
        document.title = 'Жанр не найден | Frame';
        this.find('[data-name]').textContent = 'Жанр не найден';
        this.#message('Такого жанра нет в каталоге', 'Выберите жанр из списка.', { href: '/genres', action: 'Все жанры' });
        return;
      }
      const name = genreTitle(genre.name);
      if (this.#heading.props.title !== name) this.#heading.update({ title: name });
      this.find('[data-name]').textContent = name;
      document.title = name + ' · Жанры | Frame';
      const years = (genre.years || []).map(String);
      if (year && !years.includes(year)) years.unshift(year);
      const yearSelect = this.find<HTMLSelectElement>('[data-year]');
      if (yearSelect) {
        if (year && !Array.from(yearSelect.options).some(option => option.value === year)) yearSelect.add(new Option(year, year));
        yearSelect.value = year;
        this.find<HTMLSelectElement>('[data-sort]').value = sort;
        for (const link of this.findAll<HTMLAnchorElement>('[data-genre-type]')) {
          const value = link.dataset.genreType as GenreState['type'];
          link.href = this.#path({ type: value });
          link.classList.toggle('button--secondary', value !== type);
          if (value === type) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
        }
      } else this.find('[data-controls]').innerHTML = controls({
        types: Object.entries(labels).map(([key, label]) => ({ key, label, active: key === type, href: this.#path({ type: key as GenreState['type'] }) })),
        years: years.map((value) => ({ value, active: value === year })),
        sorts: Object.entries(sortLabels).map(([key, label]) => ({ key, label, active: key === sort })),
      });
      const { movies, series } = first.counts;
      this.find('[data-note]').textContent = [
        type !== 'series' && movies && countLabel(movies, ['фильм', 'фильма', 'фильмов']),
        type !== 'movie' && series && countLabel(series, ['сериал', 'сериала', 'сериалов']),
        genre.slug === 'drama' && 'истории о людях, выборе и его цене',
      ].filter(Boolean).join(' · ');
      if (!first.items.length) {
        const filtered = type !== 'all' || !!year;
        this.#message(filtered ? 'По этим фильтрам ничего не найдено' : 'В этом жанре пока нет фильмов',
          filtered ? 'Попробуйте другой год или тип.' : 'Посмотрите другие жанры каталога.',
          { href: filtered ? genrePath(this.#slug) : '/genres', action: filtered ? 'Сбросить фильтры' : 'Все жанры' });
        return;
      }
      const films = first.items;
      this.find('[data-status]').textContent = '';
      const replacingFeed = !!this.#grid;
      this.#clearGrid();
      this.find('[data-results]').innerHTML = results({ films });
      this.find('[data-results]').setAttribute('aria-busy', 'false');
      this.#grid = this.insert('grid', new VirtualList<Film>({ items: films, keepScrollOnMount: replacingFeed, view: 'grid', name: 'genre', label: name, pageSize: PAGE_SIZE,
        total: first.total, loadMore: readPage,
        initialIndex: Math.min(first.total - 1, (page - 1) * PAGE_SIZE), key: film => film.id,
        renderItem: film => new MovieCard({ film, href: genreFilmPath(film.id, this.#slug, this.#state),
        }),
      }));
    } catch {
      if (!signal.aborted) this.#message('Не удалось загрузить подборку', 'Проверьте соединение и повторите попытку.', { retry: true });
    }
  }
}
