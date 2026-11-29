import './home-page.css';
import templateSource from './HomePage.hbs';
import { Component } from '../../core/component.js';
import { store } from '../../core/store.js';
import { getFilmCards } from '../../api/films.js';
import { getCollections } from '../../api/collections.js';
import { SectionHeading } from '../../components/section-heading/SectionHeading.js';
import { StatusMessage } from '../../components/status-message/StatusMessage.js';
import { loadInto } from '../../components/status-message/load-into.js';
import { CollectionCard } from '../../components/collection-card/CollectionCard.js';
import { SearchPage } from '../search/SearchPage.js';
import { Spotlight } from './spotlight/Spotlight.js';
import { WatchLater } from './watch-later/WatchLater.js';
import { loadAssets } from '../../core/assets.js';

const template = await loadAssets({ template: templateSource });

export class HomePage extends Component {
  static template = template;
  #feed: SearchPage;

  /** Keeps the hero and collections mounted while a filter changes the main feed. */
  reuse(props) {
    if (!this.#feed.reuse({ ...props, catalog: true, title: 'Лента', note: 'Знакомые истории и новые открытия.' })) return false;
    this.props = props; return true;
  }

  onRender() {
    document.title = 'Frame';
    this.insert(
      'collections-heading',
      new SectionHeading({
        title: 'Подборки',
        link: { href: '/collections', text: 'Все подборки' },
      }),
    );
    const contentReady = Promise.allSettled([this.#loadSpotlight(), this.#loadCollections()]);
    this.#feed = this.insert('feed', new SearchPage({ ...this.props, contentReady, catalog: true, title: 'Лента', note: 'Знакомые истории и новые открытия.' }));
    this.#feed.element.id = 'feed';
  }

  #loadSpotlight() {
    const controller = new AbortController();
    this.watch(() => controller.abort());
    if (store.get('user')) this.insert('watch-later', new WatchLater());
    else this.find('[data-slot="watch-later"]').remove();
    return loadInto(this, 'spotlight', {
      loading: 'Загружаем фильм недели...',
      skeleton: { variant: 'spotlight' },
      load: () => getFilmCards(20, controller.signal),
      render: (films) => {
        return films.length
          ? new Spotlight({ films })
          : new StatusMessage({ text: 'Каталог пока пуст.' });
      },
      failure: () => 'Не удалось загрузить каталог.',
    });
  }

  #loadCollections() {
    const grid = this.find('.home-page__collection-grid');
    return loadInto(this, grid, {
      loading: 'Загружаем подборки...',
      skeleton: { variant: 'collections', count: 3 },
      load: () => getCollections({ limit: 3 }),
      render: (collections) => {
        collections.forEach((item) =>
          this.insert(grid, new CollectionCard({ ...item, href: `/collections/${item.id}` })),
        );
        return collections.length ? null : new StatusMessage({ text: 'Подборок пока нет.' });
      },
      failure: () => 'Не удалось загрузить подборки.',
    });
  }
}
