import './film-feed.css';
import templateSource from './FilmFeed.hbs';
import { Component } from '../../core/component.js';
import { StorageKey, readJson, writeJson } from '../../services/storage.js';
import { arrive } from '../../services/page-transition.js';
import { SectionHeading } from '../section-heading/SectionHeading.js';
import { StatusMessage } from '../status-message/StatusMessage.js';
import { MovieGrid } from '../movie-grid/MovieGrid.js';
import { ViewToggle } from '../view-toggle/ViewToggle.js';
import { Pagination, currentPageNumber } from '../pagination/Pagination.js';
import { loadAssets } from '../../core/assets.js';

const template = await loadAssets({ template: templateSource });

import { showcase, watchShowcase } from '../../services/showcase.js';

export class FilmFeed extends Component {
  static template = template;
  grid: MovieGrid;

  context() {
    return { ...this.props, empty: !this.props.films.length };
  }

  onRender() {
    watchShowcase(this, 'feed_page_size');
    const pageSize = showcase().feed_page_size;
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
    const total = Math.ceil(films.length / pageSize);
    const current = Math.min(currentPageNumber(query), total);
    const start = (current - 1) * pageSize;
    this.grid = this.insert(
      'grid',
      new MovieGrid({ films: films.slice(start, start + pageSize), view }),
    );
    if (total > 1)
      this.insert(
        'pagination',
        new Pagination({ current, total, anchor, label: `Страницы: ${title}` }),
      );
    else this.find('[data-slot="pagination"]').remove();

    if (anchor && location.hash === `#${anchor}`)
      requestAnimationFrame(() => this.element?.scrollIntoView({ block: 'start' }));
  }

  #setView(view) {
    writeJson(StorageKey.CATALOG_VIEW, view);
    this.grid.setView(view);
    arrive(this.grid.element, { duration: 280 });
  }
}
