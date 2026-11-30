/**
 * Shared infinite film feed, empty state and persisted grid or list display.
 * @module
 */
import './film-feed.css';
import templateSource from './FilmFeed.hbs';
import { countLabel } from '../../core/format.js';
import { Component } from '../../core/component.js';
import { StorageKey, readJson, writeJson } from '../../services/storage.js';
import { SectionHeading } from '../section-heading/SectionHeading.js';
import { StatusMessage } from '../status-message/StatusMessage.js';
import { VirtualList } from '../virtual-list/VirtualList.js';
import { MovieCard } from '../movie-card/MovieCard.js';
import type { Film } from '../../api/films.js';
import { ViewToggle } from '../view-toggle/ViewToggle.js';
import { currentPageNumber } from '../../services/feed-state.js';
import { loadAssets } from '../../core/assets.js';

const template = await loadAssets({ template: templateSource });

const PAGE_SIZE = 40;

/**
 * Feed taking props.films, query and title, with optional heading level, count, empty text and scroll
 * anchor. Reveals films in batches and mounts a measured viewport window.
 */
export class FilmFeed extends Component {
  static template = template;
  grid: VirtualList<Film>;

  context() {
    return { ...this.props, empty: !this.props.films.length };
  }

  onRender() {
    const { films, query, title, level, count, empty, anchor } = this.props;
    const view = readJson(StorageKey.CATALOG_VIEW, 'grid') === 'list' ? 'list' : 'grid';
    const tools = films.length
      ? new ViewToggle({ view, onChange: (next) => this.#setView(next) })
      : null;
    this.insert('heading', new SectionHeading({ title, level, count, tools }));
    if (!films.length) {
      this.insert('empty', new StatusMessage({ text: empty }));
      return;
    }
    this.grid = this.insert(
      'grid',
      new VirtualList<Film>({
        items: films, view, name: anchor || title, label: title, pageSize: PAGE_SIZE,
        initialIndex: Math.min(films.length - 1, (currentPageNumber(query) - 1) * PAGE_SIZE),
        key: film => film.id,
        renderItem: film => new MovieCard({ film }),
      }),
    );

    if (anchor && location.hash === `#${anchor}` && !history.state?.virtualFeeds)
      requestAnimationFrame(() => this.element?.scrollIntoView({ block: 'start' }));
  }

  /** Updates the count and remaining cards after a confirmed library removal. */
  retainFilms(ids: ReadonlySet<number>) {
    const films = this.props.films.filter((film: Film) => ids.has(film.id));
    if (films.length === this.props.films.length) return;
    this.props.films = films;
    const count = films.length ? countLabel(films.length, ['фильм', 'фильма', 'фильмов']) : '';
    this.props.count = count;
    const label = this.find('.section-heading__count');
    if (label) label.textContent = count;
    if (films.length) {
      this.grid.setLocalItems(films);
    } else {
      this.find('.view-toggle')?.remove();
      label?.remove();
      this.swap(this.grid, new StatusMessage({ text: this.props.empty }));
    }
  }

  #setView(view) {
    writeJson(StorageKey.CATALOG_VIEW, view);
    this.grid.setView(view);
  }
}
