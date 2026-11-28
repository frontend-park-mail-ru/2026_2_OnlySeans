import './watch-later.css';
import templateSource from './WatchLater.hbs';
import type { Film } from '../../../api/films.js';
import { Component } from '../../../core/component.js';
import { countLabel } from '../../../core/format.js';
import { readLibrary, watchLibrary } from '../../../services/library.js';
import { SectionHeading } from '../../../components/section-heading/SectionHeading.js';
import { MovieCard } from '../../../components/movie-card/MovieCard.js';
import { loadAssets } from '../../../core/assets.js';

const template = await loadAssets({ template: templateSource });

export class WatchLater extends Component {
  static template = template;
  saved: Film[];

  context() {
    const byId = new Map<number, Film>(this.props.films.map((film) => [film.id, film]));
    this.saved = readLibrary()
      .watchlater.map((id) => byId.get(id))
      .filter(Boolean);
    return { films: this.saved, browseHref: this.props.browseHref };
  }

  onRender() {
    const count = this.saved.length
      ? countLabel(this.saved.length, ['фильм', 'фильма', 'фильмов'])
      : '';
    this.insert('heading', new SectionHeading({ title: 'Смотреть позже', count }));
    const row = this.find('.watch-later__row');
    this.saved.forEach((film) => this.insert(row, new MovieCard({ film })));
    this.watch(watchLibrary(() => this.update()));
  }
}
