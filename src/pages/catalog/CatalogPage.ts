import '../../components/button/button.css';
import './catalog-page.css';
import templateSource from './CatalogPage.hbs';
import { Component } from '../../core/component.js';
import { SearchPage } from '../search/SearchPage.js';
import { loadAssets } from '../../core/assets.js';

const template = await loadAssets({ template: templateSource });

const SECTIONS = {
  movie: {
    title: 'Фильмы',
    note: 'Большие истории для вашего экрана.',
  },
  series: {
    title: 'Сериалы',
    note: 'Истории, с которыми хочется остаться подольше.',
  },
};

export class CatalogPage extends Component {
  static template = template;
  #feed: SearchPage;

  /** Preserves the active filter inputs when only URL conditions change. */
  reuse(props) {
    if (props.type !== this.props.type) return false;
    if (!this.#feed.reuse({ ...props, catalog: true, ...SECTIONS[props.type] })) return false;
    this.props = props; return true;
  }

  context() {
    return { movies: this.props.type === 'movie' };
  }

  onRender() {
    const section = SECTIONS[this.props.type];
    document.title = `${section.title} | Frame`;
    this.#feed = this.insert('feed', new SearchPage({ ...this.props, catalog: true, ...section }));
  }
}
