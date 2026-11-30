/** Search results, stable filter controls and account-aware virtual feeds. @module */
import './search-page.css';
import source from './SearchPage.hbs';
import resultSource from './SearchResults.hbs';
import recentSource from './RecentQueries.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';
import { countLabel } from '../../core/format.js';
import { store } from '../../core/store.js';
import { SectionHeading } from '../../components/section-heading/SectionHeading.js';
import { MovieCard } from '../../components/movie-card/MovieCard.js';
import { VirtualList } from '../../components/virtual-list/VirtualList.js';
import { SearchFilters } from '../../components/search-filters/SearchFilters.js';
import { SearchPerson } from './SearchPerson.js';
import { skeletonMarkup } from '../../components/skeleton/Skeleton.js';
import type { Film } from '../../api/films.js';
import { searchResults, searchGenres, PAGE_SIZE } from '../../api/search.js';
import { cleanQuery, detailPath, recentQueries, removeQuery, saveQuery, watchQueryHistory, searchPath, tabs } from '../../services/search-state.js';
import { allFilterKeys, canonicalFilters, hasListFilters, resetFilters } from '../../services/search-filter-state.js';
import { filteredSearch, previewFilteredSearch, SearchLoginRequired } from '../../services/filtered-search.js';
import { watchLibrary } from '../../services/library.js';
import { readJson, writeJson, StorageKey, watchPreferences } from '../../services/storage.js';
import { ViewToggle } from '../../components/view-toggle/ViewToggle.js';
import { loginPathHere } from '../../services/auth-return.js';
import { reportFilterPanel, watchFilterToggle } from '../../services/filter-panel.js';

const [resultsTemplate, recentTemplate] = await Promise.all(
  [resultSource, recentSource].map(template => loadAssets({ template })),
);
const template = await loadAssets({ template: source });
const CATALOG_REVEAL_SIZE = 12;
const CATALOG_PREFETCH_SIZE = 24;
function feedTotal(counts: SearchCounts, tab: string): number {
  return tab === 'all' ? counts.movies + counts.series : counts[tab];
}

const firstCatalogBatch = () => window.matchMedia('(max-width: 760px)').matches ? 8 : 16;

type PersonResult = Awaited<ReturnType<typeof searchResults>>['people'][number];
type SearchCounts = Awaited<ReturnType<typeof searchResults>>['counts'];

export class SearchPage extends Component {
  static template = template;
  #lifetime: AbortController;
  #request: AbortController;
  #query = canonicalFilters(this.props.query);
  #q = cleanQuery(this.#query.get('q') || '');
  #valid = this.props.catalog || [...this.#q].length >= 2;
  #tab = this.props.catalog ? ({ movie: 'movies', series: 'series' }[this.props.type] || 'all') : (Object.hasOwn(tabs, this.#query.get('tab')) ? this.#query.get('tab') : 'all');
  #page = Math.min(10000, Math.max(1, Math.floor(Number(this.#query.get('page'))) || 1));
  #owner = store.get('user')?.id;
  #hideAdult = readJson(StorageKey.HIDE_ADULT_SEARCH, false) === true;
  #filters: SearchFilters;
  #active = false;
  #hasRenderedResults = false;
  #proximity: AbortController;
  #results: Component[] = [];
  #view: 'grid' | 'list' = this.props.catalog && (history.state?.feedLayout?.view ?? readJson(StorageKey.CATALOG_VIEW, 'grid')) === 'list' ? 'list' : 'grid';

  #path(changes: Record<string, string | number>) {
    const query = new URLSearchParams(this.#query);
    for (const [key, value] of Object.entries(changes)) {
      if (!value || (key === 'page' && value === 1) || (key === 'tab' && value === 'all')) query.delete(key);
      else query.set(key, String(value));
    }
    return searchPath(query);
  }
  #url(query: URLSearchParams) { return this.props.catalog ? location.pathname + (query.size ? '?' + query : '') : searchPath(query); }
  #reset() { return this.#url(resetFilters(this.#query)); }

  context() {
    return {
      valid: this.#valid, catalog: this.props.catalog,
      message: this.props.catalog ? (this.props.note || 'Выберите условия в фильтрах.') : this.#valid ? 'Ищем…' : (this.#q ? 'Введите хотя бы два символа' : ''),
      tabs: Object.entries(tabs).map(([key, label]) => ({ key, label, active: key === this.#tab, href: this.#path({ tab: key, page: 1 }) })),
    };
  }

  /** Keeps the search controls mounted while navigating within the same result layout. */
  reuse(props) {
    const query = canonicalFilters(props.query);
    const q = cleanQuery(query.get('q') || '');
    const tab = props.catalog ? this.#tab : (Object.hasOwn(tabs, query.get('tab')) ? query.get('tab') : 'all');
    if (!this.#valid || (!props.catalog && [...q].length < 2) || props.catalog !== this.props.catalog ||
      props.type !== this.props.type || (tab === 'persons') !== (this.#tab === 'persons') ||
      store.get('user')?.id !== this.#owner) return false;
    this.props = props;
    this.#q = q;
    this.#tab = tab;
    if (!props.catalog) document.title = q + ' – Поиск | Frame';
    if (this.#query.toString() === query.toString()) return true;
    this.#query = query;
    this.#respectAgePolicy();
    this.#page = Math.min(10000, Math.max(1, Math.floor(Number(query.get('page'))) || 1));
    this.#filters.setQuery(query);
    this.#updateTabLinks();
    if (this.#active) this.#loadResults();
    else if (query.size) this.#activate();
    return true;
  }

  onRender() {
    this.#active = false;
    this.#hasRenderedResults = false;
    this.#results = []; this.#lifetime = new AbortController();
    this.#respectAgePolicy();
    const frame = this.find('[data-results-frame]');
    if (frame) {
      const trim = () => {
        if (!frame.style.minHeight) return;
        const required = Math.ceil(innerHeight - frame.getBoundingClientRect().top);
        if (window.scrollY === 0 || required <= frame.firstElementChild.clientHeight) frame.style.minHeight = '';
        else if (required < parseFloat(frame.style.minHeight)) frame.style.minHeight = required + 'px';
      };
      this.on('scroll', trim, window, { passive: true });
    }
    this.watch(() => { this.#lifetime.abort(); this.#request?.abort(); this.#proximity?.abort(); });
    if (!this.props.catalog) document.title = (this.#q ? this.#q + ' – Поиск' : 'Поиск') + ' | Frame';
    const tools = this.props.catalog ? new ViewToggle({ view: this.#view, onChange: view => {
      this.#view = view; writeJson(StorageKey.CATALOG_VIEW, view); (this.#results[0] as VirtualList<Film>)?.setView(view);
    } }) : null;
    this.insert('heading', new SectionHeading({ title: this.props.title || 'Поиск', level: this.props.catalog && !this.props.type ? 2 : 1, tools }));
    const drawHistory = () => {
      const host = this.find('[data-history]');
      if (host) host.innerHTML = recentTemplate({ history: recentQueries().map(name => ({ name, href: searchPath(name) })) });
    };
    drawHistory(); this.watch(watchQueryHistory(drawHistory));
    this.delegate('click', '[data-clear-history]', () => saveQuery());
    this.delegate('click', '[data-remove-query]', (_, button) => {
      removeQuery(button.dataset.removeQuery);
      (this.find('[data-remove-query]') || document.querySelector<HTMLInputElement>('.search-field input'))?.focus();
    });
    if (this.#valid) {
      this.delegate('click', '[data-retry]', () => this.#loadResults());
      this.on('click', event => {
        if (!(event.target instanceof Element) || !event.target.closest('a[href^="/film/"]')) return;
        const feedLayout = { view: this.#view, filtersOpen: this.element.dataset.filters === 'open' };
        history.replaceState({ ...history.state, feedLayout }, '');
      }, this.element, true);
      if (this.#q) this.#query.set('q', this.#q);
      this.#filters = this.insert('filters', new SearchFilters({
        initialOpen: history.state?.feedLayout?.filtersOpen, query: this.#query, people: this.#tab === 'persons',
        onApply: query => {
          const path = this.#url(canonicalFilters(query));
          if (path !== location.pathname + location.search) this.props.navigate(path, { preserveScroll: true });
        },
        onPreview: (query, signal) => this.props.catalog ? this.#catalogData(query, signal, 1).then(data => feedTotal(data.counts, this.#tab)) : previewFilteredSearch(query, this.#tab, signal),
        onToggle: (open, count) => {
          this.element.dataset.filters = open ? 'open' : 'closed';
          reportFilterPanel(open, count);
        },
      }));
      this.watch(watchFilterToggle(button => {
        this.#activate();
        this.#filters.setOpen(this.element.dataset.filters !== 'open', button);
      }));
      this.watch(watchLibrary(() => {
        if (this.#active && hasListFilters(this.#query)) this.#loadResults();
      }));
      this.watch(watchPreferences(() => {
        const hidden = readJson(StorageKey.HIDE_ADULT_SEARCH, false) === true;
        if (hidden !== this.#hideAdult) {
          this.#hideAdult = hidden;
          this.#respectAgePolicy();
          this.#filters.setQuery(this.#query);
          this.#updateTabLinks();
          if (this.#active) this.#loadResults();
        }
      }));
      this.#updateTabLinks();
      if (this.props.catalog && !this.props.type && !this.#query.size && location.hash !== '#feed') this.#deferHomeFeed();
      else this.#activate();
    }
  }

  #deferHomeFeed() {
    const controller = this.#proximity = new AbortController();
    const results = this.find('[data-results]');
    let contentReady = false;
    const check = () => {
      if (controller.signal.aborted || !this.element?.isConnected || (!contentReady && !window.scrollY)) return;
      const bounds = results.getBoundingClientRect();
      const lead = window.scrollY > 0 ? window.innerHeight * 0.75 : 0;
      if (bounds.bottom >= 0 && bounds.top <= window.innerHeight + lead) this.#activate();
    };
    const observer = new IntersectionObserver(check, { rootMargin: `0px 0px ${window.innerHeight}px` });
    observer.observe(results);
    this.props.contentReady.then(() => { contentReady = true; check(); });
    window.addEventListener('scroll', check, { passive: true, signal: controller.signal });
    window.addEventListener('resize', check, { signal: controller.signal });
    controller.signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  }

  #activate() {
    if (this.#active) return;
    this.#active = true;
    this.#proximity?.abort();
    searchGenres(this.#lifetime.signal).then(genres => {
      if (this.#lifetime.signal.aborted) return;
      this.#filters.setGenres(genres);
    }).catch(() => { if (!this.#lifetime.signal.aborted) this.#filters.setGenres([], true); });
    this.#loadResults();
  }

  #respectAgePolicy() {
    if (!this.#hideAdult || !this.#query.getAll('age_rating').includes('18')) return;
    const ages = this.#query.getAll('age_rating').filter(age => age !== '18');
    this.#query.delete('age_rating'); ages.forEach(age => this.#query.append('age_rating', age));
    this.#query = canonicalFilters(this.#query);
    history.replaceState(history.state, '', this.#url(this.#query));
  }

  #updateTabLinks() {
    if (this.props.catalog) return;
    for (const key of Object.keys(tabs)) {
      const link = this.find('[data-count="' + key + '"]').closest('a');
      link.href = this.#path({ tab: key, page: 1 });
      if (key === this.#tab) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  #skeleton() {
    this.#results.forEach(child => this.remove(child)); this.#results = [];
    const host = this.find('[data-results]'); host.setAttribute('aria-busy', 'true');
    host.innerHTML = skeletonMarkup({ variant: this.#tab === 'persons' ? 'people' : 'films', count: this.props.catalog ? firstCatalogBatch() : 8, view: this.#view,
      rowClass: this.#tab === 'persons' ? 'search-page__people' : this.props.catalog ? 'movie-grid' : 'movie-grid search-page__films', label: 'Ищем результаты…' });
  }

  #showCounts(counts: SearchCounts) {
    const total = this.props.catalog ? feedTotal(counts, this.#tab) : counts.total;
    this.find('.search-page__summary').textContent = (this.props.catalog ? 'Найдено: ' : 'По запросу «' + this.#q + '» – ') + countLabel(total, ['результат', 'результата', 'результатов']);
    if (!this.props.catalog) {
      for (const [tab, value] of Object.entries(counts)) {
        const key = tab === 'total' ? 'all' : tab;
        this.find(`[data-count="${key}"]`).textContent = ' · ' + value;
      }
    }
    this.#filters.setResult(this.props.catalog ? total : counts[this.#tab === 'all' ? 'total' : this.#tab]);
  }

  /** Reads the first page and lets the virtual list request further pages on demand. */
  #catalogData(query: URLSearchParams, signal: AbortSignal, limit = firstCatalogBatch()) {
    return filteredSearch(query, this.#tab, 0, signal, limit, false);
  }

  async #loadResults() {
    this.#request?.abort();
    this.#request = new AbortController();
    const { signal } = this.#request;
    const query = new URLSearchParams(this.#query);
    const host = this.find('[data-results]');
    if (!this.#hasRenderedResults || store.get('user')?.id !== this.#owner) this.#skeleton();
    else host.setAttribute('aria-busy', 'true');
    this.#filters.setResult(null, true);
    try {
      const { counts, films, people } = this.props.catalog ? await this.#catalogData(query, signal) : await filteredSearch(query, this.#tab, 0, signal);
      if (signal.aborted) return;
      this.#showCounts(counts);
      const total = feedTotal(counts, this.#tab);
      this.#renderResults({ empty: !films.length && !people.length, filtered: allFilterKeys.some(key => query.has(key)), reset: this.#reset(),
        people: people.map(person => ({ ...person, href: detailPath('person', person.id, query) })),
        allPeople: !this.props.catalog && this.#tab === 'all' ? this.#path({ tab: 'persons', page: 1 }) : '', virtualPeople: this.#tab === 'persons',
        filmTitle: films.length ? ({ movies: 'Фильмы', series: 'Сериалы' }[this.#tab] || 'Фильмы и сериалы') : '', hideFilmTitle: this.props.catalog,
      }, films, { people, total });
    } catch (error) {
      if (signal.aborted) return;
      this.find('.search-page__summary').textContent = this.props.catalog ? 'Подбор фильмов по вашим условиям' : 'Поиск по запросу «' + this.#q + '»';
      this.findAll('[data-count]').forEach(label => { label.textContent = ''; });
      this.#filters.setResult(null, false, error instanceof SearchLoginRequired ? error.message : 'Не удалось загрузить результаты. Повторите поиск.');
      this.#renderResults(error instanceof SearchLoginRequired ? { loginRequired: true, loginHref: loginPathHere() } : { error: true });
    }
  }

  #renderResults(context: Record<string, unknown>, films: Film[] = [], remote: { people: PersonResult[]; total: number } = null) {
    const host = this.find('[data-results]');
    const replacingFeed = this.#hasRenderedResults;
    this.#hasRenderedResults = true;
    const frame = host.closest<HTMLElement>('[data-results-frame]');
    // Leave enough room for the current viewport when a filter narrows the results.
    if (frame && replacingFeed && window.scrollY > 0) {
      frame.style.minHeight = Math.max(0, Math.ceil(innerHeight - frame.getBoundingClientRect().top)) + 'px';
    }
    // Keep the scroll range during the frame in which the virtual rows are measured.
    if (!frame && this.#results.length && host.getBoundingClientRect().top < 0) {
      host.style.minHeight = host.offsetHeight + 'px';
      requestAnimationFrame(() => requestAnimationFrame(() => { host.style.minHeight = ''; }));
    }
    this.#results.forEach(child => this.remove(child)); this.#results = [];
    host.setAttribute('aria-busy', 'false'); host.innerHTML = resultsTemplate({ ...context, catalog: this.props.catalog });
    const tab = this.#tab;
    const people = tab === 'persons' && remote;
    const items = people ? remote.people : films;
    if (!items.length) return;
    const query = new URLSearchParams(this.#query);
    this.#results.push(this.insert(people ? 'people' : 'films', new VirtualList<Film | PersonResult>({
      items, keepScrollOnMount: replacingFeed, total: remote?.total ?? films.length, name: 'search-' + this.#tab, label: people ? 'Люди' : 'Фильмы и сериалы',
      rowClass: people ? 'search-page__people' : this.props.catalog ? 'movie-grid' : 'movie-grid search-page__films', view: this.#view, pageSize: this.props.catalog ? CATALOG_REVEAL_SIZE : PAGE_SIZE,
      prefetchRows: this.props.catalog ? 4 : 0, cachePages: !hasListFilters(query),
      initialIndex: (this.#page - 1) * (this.props.catalog ? 40 : PAGE_SIZE),
      key: item => item.id,
      renderItem: item => 'name' in item ? new SearchPerson({ ...item, href: detailPath('person', item.id, query) }) : new MovieCard({ film: item, href: this.props.catalog ? '/film/' + item.id : detailPath('film', item.id, query) }),
      loadMore: remote ? async (offset, nextSignal) => {
        const data = await filteredSearch(query, tab, offset, nextSignal, this.props.catalog ? CATALOG_PREFETCH_SIZE : PAGE_SIZE, false);
        return { items: people ? data.people : data.films, total: feedTotal(data.counts, tab) };
      } : undefined,
    })));
  }
}
