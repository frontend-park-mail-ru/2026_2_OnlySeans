import '../../components/button/button.css';
import './genres.css';
import source from './GenresPage.hbs';
import tileSource from './GenreTiles.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';
import { countLabel } from '../../core/format.js';
import { getGenres } from '../../api/genres.js';
import { filmSearchPage } from '../../api/search.js';
import { SectionHeading } from '../../components/section-heading/SectionHeading.js';
import { directoryTiles } from './genres-directory.js';
import { genrePosition } from './genre-art.js';
import { skeletonMarkup } from '../../components/skeleton/Skeleton.js';

const [template, tilesTemplate] = await Promise.all([source, tileSource].map((template) => loadAssets({ template })));
const fold = (text: string) => text.toLocaleLowerCase('ru').replaceAll('ё', 'е').trim();

export class GenresPage extends Component {
  static template = template;
  #tiles: ReturnType<typeof directoryTiles> = [];
  #catalogCount = '';
  #mobile = matchMedia('(max-width: 760px)');
  #input: HTMLInputElement;

  onRender() {
    document.title = 'Жанры | Frame';
    this.insert('heading', new SectionHeading({ title: 'Жанры', level: 1 }));
    this.find('[data-tiles]').setAttribute('aria-busy', 'true');
    this.find('[data-tiles]').innerHTML = skeletonMarkup({ variant: 'genres', count: 10, label: 'Загружаем жанры…' });
    const controller = new AbortController();
    this.watch(() => controller.abort());
    this.#input = this.find('input');
    this.#input.value = (this.props.query.get('q') || '').slice(0, 100);
    this.on('input', () => this.#search(), this.#input);
    const resize = () => { if (this.#tiles.length) this.#show(); };
    this.#mobile.addEventListener('change', resize);
    this.watch(() => this.#mobile.removeEventListener('change', resize));
    this.delegate('click', '[data-reset]', () => {
      this.#input.value = '';
      this.#search();
      this.#input.focus();
    });
    this.delegate('click', '[data-retry]', () => this.update());
    this.#load(controller.signal);
  }

  async #load(signal: AbortSignal) {
    try {
      const genres = await getGenres(signal);
      if (signal.aborted) return;
      this.#tiles = directoryTiles(genres);
      this.find('.genre-directory__search').hidden = !genres.length;
      this.#show();
      const totals = await filmSearchPage(new URLSearchParams({ q: '' }), 0, 1, signal).then(page => page.counts).catch(() => null);
      if (signal.aborted || !totals) return;
      this.#catalogCount = [countLabel(totals.movies, ['фильм', 'фильма', 'фильмов']),
        countLabel(totals.series, ['сериал', 'сериала', 'сериалов'])].join(' и ');
      if (!this.#input.value.trim()) this.#updateNote(this.#tiles.length, false);
    } catch {
      if (signal.aborted) return;
      this.find('[data-note]').textContent = 'Не удалось загрузить жанры.';
      this.find('[data-tiles]').setAttribute('aria-busy', 'false');
      this.find('[data-tiles]').innerHTML = '<button type="button" class="button genre-control" data-retry>Повторить</button>';
    }
  }

  #search() {
    const q = this.#input.value.trim();
    const url = '/genres' + (q ? '?' + new URLSearchParams({ q }) : '');
    history.replaceState(history.state, '', url);
    this.#show();
  }

  #show() {
    this.find('[data-tiles]').setAttribute('aria-busy', 'false');
    const query = fold(this.#input.value);
    const tiles = this.#tiles.filter((t) => fold(t.name).includes(query))
      .sort((a, b) => genrePosition(a.name, this.#mobile.matches) - genrePosition(b.name, this.#mobile.matches));
    this.#updateNote(tiles.length, !!query);
    this.find('[data-tiles]').innerHTML = tilesTemplate({ tiles, filtered: !!query, message: query ? 'Такого жанра не нашлось.' : 'В каталоге пока нет жанров.' });
  }

  #updateNote(total: number, filtered: boolean) {
    const count = countLabel(total, ['жанр', 'жанра', 'жанров']);
    this.find('[data-note]').textContent = filtered ? 'Найдено: ' + count : [count, this.#catalogCount].filter(Boolean).join(' · ');
  }
}
