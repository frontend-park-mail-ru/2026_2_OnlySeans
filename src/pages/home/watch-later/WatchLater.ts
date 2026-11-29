import './watch-later.css';
import templateSource from './WatchLater.hbs';
import { filmsByIds } from '../../../services/catalog.js';
import { loadInto } from '../../../components/status-message/load-into.js';
import { Component } from '../../../core/component.js';
import { countLabel } from '../../../core/format.js';
import { readLibrary, watchLibrary } from '../../../services/library.js';
import { SectionHeading } from '../../../components/section-heading/SectionHeading.js';
import { MovieCard } from '../../../components/movie-card/MovieCard.js';
import { loadAssets } from '../../../core/assets.js';

const template = await loadAssets({ template: templateSource });

export class WatchLater extends Component {
  static template = template;
  context() {
    return { films: readLibrary().watchlater };
  }

  onRender() {
    const ids = readLibrary().watchlater;
    const members = ids.join(',');
    this.watch(watchLibrary(() => {
      if (readLibrary().watchlater.join(',') !== members) this.update();
    }));
    if (!ids.length) return;
    const count = countLabel(ids.length, ['фильм', 'фильма', 'фильмов']);
    const limit = 8;
    const link = ids.length > limit ? { href: '/watch-later', text: 'Весь список' } : null;
    this.insert('heading', new SectionHeading({ title: 'Смотреть позже', count, link }));
    const controller = new AbortController();
    this.watch(() => controller.abort());
    const row = this.find('.watch-later__row');
    loadInto(this, row, {
      skeleton: { variant: 'films', count: Math.min(limit, ids.length) },
      load: () => filmsByIds(ids.slice(0, limit), controller.signal),
      render: films => {
        films.forEach(film => this.insert(row, new MovieCard({ film })));
        return null;
      },
    });
  }
}
