import './home-page.css';
import templateSource from './HomePage.hbs';
import { Component } from '../../core/component.js';
import { countLabel } from '../../core/format.js';
import { store } from '../../core/store.js';
import { showcase, showcaseCollections, showcaseFilms, watchShowcase } from '../../services/showcase.js';
import { SectionHeading } from '../../components/section-heading/SectionHeading.js';
import { StatusMessage } from '../../components/status-message/StatusMessage.js';
import { loadInto } from '../../components/status-message/load-into.js';
import { CollectionCard } from '../../components/collection-card/CollectionCard.js';
import { ConfiguredBlocks } from '../../components/configured-blocks/ConfiguredBlocks.js';
import { FilmFeed } from '../../components/film-feed/FilmFeed.js';
import { Spotlight } from './spotlight/Spotlight.js';
import { WatchLater } from './watch-later/WatchLater.js';
import { loadAssets } from '../../core/assets.js';

const template = await loadAssets({ template: templateSource });

export class HomePage extends Component {
  static template = template;
  #collections: Awaited<ReturnType<typeof showcaseCollections>> = [];
  #configuredBlocks?: ConfiguredBlocks;
  #configuredSignature = '';

  context() {
    const s = showcase();
    return { spotlight: s.home_spotlight, watchLater: s.home_watch_later && !!store.get('user'),
      feed: s.home_feed, collections: s.home_collection_limit > 0 };
  }

  onRender() {
    watchShowcase(this, 'home_spotlight', 'home_watch_later', 'home_feed', 'home_collection_limit', 'collection_visibility', 'country_visibility', 'collection_contents');
    this.#collections = [];
    this.#configuredBlocks = undefined;
    this.#configuredSignature = '';
    document.title = 'Frame';
    if (showcase().home_collection_limit > 0) this.insert(
      'collections-heading',
      new SectionHeading({
        title: 'Подборки',
        link: { href: '/collections', text: 'Все подборки' },
      }),
    );
    const { spotlight, watchLater, feed } = this.context();
    if (spotlight || watchLater || feed) this.#loadCatalog();
    this.#loadCollections();
    this.#showConfiguredBlocks();
    this.watch(store.watch('onlineconf', () => this.#showConfiguredBlocks()));
  }

  #showConfiguredBlocks() {
    const blocks: ConfiguredBlocks['props']['blocks'] = [];
    for (const block of store.get('onlineconf').homeBlocks) {
      if (block.type === 'banner') {
        blocks.push(block);
      } else {
        const collection = this.#collections.find((item) => item.id === block.id);
        if (collection) blocks.push({ type: 'collection', collection });
      }
    }
    const signature = JSON.stringify(blocks.map((block) => block.type === 'banner' ? block : block.collection.id));
    if (this.#configuredSignature === signature) return;
    this.#configuredSignature = signature;
    if (this.#configuredBlocks) this.remove(this.#configuredBlocks);
    this.#configuredBlocks = blocks.length
      ? this.insert(this.find('[data-configured-blocks]'), new ConfiguredBlocks({ blocks }))
      : undefined;
  }

  #loadCatalog() {
    loadInto(this, 'catalog-state', {
      loading: 'Загружаем каталог...',
      load: showcaseFilms,
      render: (films) => {
        if (this.find('[data-slot="watch-later"]')) this.insert('watch-later', new WatchLater({ films, browseHref: showcase().home_feed ? '#feed' : '/films' }));
        if (this.find('[data-slot="feed"]')) this.insert(
          'feed',
          new FilmFeed({
            anchor: 'feed',
            title: 'Лента',
            note: 'Знакомые истории и новые открытия.',
            films,
            count: countLabel(films.length, [
              'фильм и сериал',
              'фильма и сериала',
              'фильмов и сериалов',
            ]),
            empty: 'Каталог пока пуст.',
            query: this.props.query,
          }),
        );
        if (this.find('[data-slot="spotlight"]')) this.insert('spotlight', films.length
          ? new Spotlight({ films })
          : new StatusMessage({ text: 'Каталог пока пуст.' }));
        return null;
      },
      failure: () => 'Не удалось загрузить каталог.',
    });
  }

  #loadCollections() {
    const grid = this.find('.home-page__collection-grid');
    loadInto(this, grid || this.find('[data-configured-blocks]'), {
      loading: 'Загружаем подборки...',
      load: showcaseCollections,
      render: (collections) => {
        this.#collections = collections;
        this.#showConfiguredBlocks();
        if (!grid) return null;
        collections
          .slice(0, showcase().home_collection_limit)
          .forEach((item) =>
            this.insert(grid, new CollectionCard({ ...item, href: `/collections/${item.id}` })),
          );
        return collections.length ? null : new StatusMessage({ text: 'Подборок пока нет.' });
      },
      failure: () => 'Не удалось загрузить подборки.',
    });
  }
}
