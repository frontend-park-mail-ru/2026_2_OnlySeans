/**
 * Search combobox with debounced, cancellable suggestions and keyboard navigation.
 * @module
 */
import './search-field.css';
import source from './SearchField.hbs';
import optionsSource from './Options.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';
import { suggestions } from '../../api/search.js';
import { skeletonMarkup } from '../skeleton/Skeleton.js';
import { cleanQuery, detailPath, recentQueries, removeQuery, saveQuery, watchQueryHistory, searchPath } from '../../services/search-state.js';

const optionsTemplate = await loadAssets({ template: optionsSource });
const template = await loadAssets({ template: source });

/**
 * Search form taking props.navigate and handling suggestions, recent queries and focus dismissal.
 */
export class SearchField extends Component {
  static template = template;
  #timer: ReturnType<typeof setTimeout>;
  #controller: AbortController;
  #active = -1;
  #input: HTMLInputElement;

  onRender() {
    this.#input = this.find('input');
    this.syncRoute();
    this.on('input', () => this.#schedule(), this.#input);
    this.on('focus', () => this.#schedule(), this.#input);
    this.on('keydown', (event) => this.#key(event), this.#input);
    this.on('pointerdown', (e) => {
      if (!this.element.contains(e.target as Node)) this.#close();
    }, document);
    this.on('focusout', (e) => {
      if (!this.element.contains(e.relatedTarget as Node)) this.#close();
    });
    this.delegate('mousedown', '[role="option"]', (e) => e.preventDefault());
    this.delegate('mousedown', '[data-remove-query]', e => e.preventDefault());
    this.delegate('click', '[data-remove-query]', (_, button) => {
      removeQuery(button.dataset.removeQuery);
      this.#input.focus();
    });
    this.watch(watchQueryHistory(() => {
      if (!this.find('.search-field__popup').hidden && [...cleanQuery(this.#input.value)].length < 2) this.#schedule();
    }));
    this.delegate('click', '[role="option"]', (_, link) => {
      const q = new URL(link.getAttribute('href'), location.origin).searchParams.get('q');
      saveQuery(q || cleanQuery(this.#input.value));
      this.#close();
    });
    this.delegate('click', '[data-clear]', () => {
      if (location.pathname === '/search' && new URLSearchParams(location.search).has('q')) {
        this.props.navigate('/search');
      }
      this.#input.value = '';
      this.#input.focus();
      this.#schedule();
    });
    this.on('submit', (event) => {
      event.preventDefault();
      const q = cleanQuery(this.#input.value);
      if (q) saveQuery(q);
      this.#close();
      this.props.navigate(searchPath(q));
      this.#input.blur();
    });
    this.watch(() => this.#cancel());
  }

  /**
   * Closes suggestions, cancels pending work and synchronizes the input from the current search route.
   */
  syncRoute() {
    this.#close();
    this.#input.value = location.pathname === '/search' ? new URLSearchParams(location.search).get('q') || '' : '';
    this.find('[data-clear]').hidden = !this.#input.value;
  }

  #cancel() {
    clearTimeout(this.#timer);
    this.#controller?.abort();
  }

  #close() {
    this.#cancel();
    this.#active = -1;
    this.find('.search-field__popup').hidden = true;
    this.#input.setAttribute('aria-expanded', 'false');
    this.#input.removeAttribute('aria-activedescendant');
    this.find('#search-options').setAttribute('aria-busy', 'false');
    this.find('#search-options').replaceChildren();
  }

  #draw(data) {
    const list = this.find('#search-options');
    list.setAttribute('aria-busy', String(!!data.loading));
    list.innerHTML = data.loading
      ? skeletonMarkup({ variant: 'suggestions', count: 4, label: 'Ищем подсказки…' })
      : optionsTemplate(data);
    this.findAll('[role="option"]').forEach((el, i) => { el.id = 'search-option-' + i; });
    this.find('.search-field__popup').hidden = false;
    this.#input.setAttribute('aria-expanded', 'true');
  }

  #schedule() {
    this.#close();
    this.find('[data-clear]').hidden = !this.#input.value;
    const q = cleanQuery(this.#input.value);
    if ([...q].length < 2) {
      const rows = recentQueries().map((name) => ({ name, href: searchPath(name), recent: true }));
      if (rows.length) this.#draw({ groups: [{ title: 'Недавно искали', rows }] });
      return;
    }
    this.#draw({ loading: true });
    this.#controller = new AbortController();
    const { signal } = this.#controller;
    this.#timer = setTimeout(async () => {
      try {
        const { films, people, counts } = await suggestions(q, signal);
        if (signal.aborted) return;
        const current = new URLSearchParams(location.search);
        const params = location.pathname === '/search' && current.get('q') === q ? current : new URLSearchParams({ q });
        const groups = [
          { title: 'Фильмы и сериалы', rows: films.map((f) => ({ name: f.title, meta: [f.year, ...f.genres.slice(0, 2)].filter(Boolean).join(' · '),
            image: f.poster, thumbnail: true, href: detailPath('film', f.id, params) })) },
          { title: 'Люди', rows: people.map((p) => ({ name: p.name, meta: p.roles, image: p.photo, person: true,
            thumbnail: true, href: detailPath('person', p.id, params) })) },
        ].filter((g) => g.rows.length);
        this.#draw({ groups, all: searchPath(q), q, total: counts.total, hasCount: true,
          message: !groups.length ? 'Ничего не нашлось' : '' });
      } catch {
        if (!signal.aborted) this.#draw({ message: 'Не удалось загрузить подсказки', all: searchPath(q), q });
      }
    }, 250);
  }

  #key(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === 'Escape') { this.#close(); return; }
    const options = this.findAll<HTMLAnchorElement>('[role="option"]');
    if (this.find('.search-field__popup').hidden || !options.length) return;
    if (event.key === 'Enter' && this.#active >= 0) {
      event.preventDefault();
      options[this.#active].click();
    } else if (['ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      this.#active = this.#active < 0 && step === -1 ? options.length - 1 : (this.#active + step + options.length) % options.length;
      options.forEach((el, i) => el.setAttribute('aria-selected', String(i === this.#active)));
      this.#input.setAttribute('aria-activedescendant', options[this.#active].id);
      options[this.#active].scrollIntoView({ block: 'nearest' });
    }
  }
}
