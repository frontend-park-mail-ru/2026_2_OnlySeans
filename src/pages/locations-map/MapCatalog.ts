import '../../components/button/button.css';
import '../../components/search-filters/search-filters.css';
import './map-catalog.css';
import source from './MapCatalog.hbs';
import type { FilmLocation } from '../../api/film-locations.js';
import { RangeFilter } from '../../components/search-filters/RangeFilter.js';
import { loadAssets } from '../../core/assets.js';
import { Component } from '../../core/component.js';
import { countLabel } from '../../core/format.js';
import { MAX_YEAR, MIN_YEAR } from '../../services/search-filter-state.js';
import { FilmLocations } from '../film/locations/FilmLocations.js';

const template = await loadAssets({ template: source });
const categories = [
  { value: 'building', label: 'Здания' },
  { value: 'nature', label: 'Природа' },
  { value: 'street', label: 'Улицы' },
  { value: 'set', label: 'Декорации' },
];
const groups = [
  { key: 'genres', label: 'Жанры' },
  { key: 'year', label: 'Год выпуска' },
  { key: 'category', label: 'Тип места' },
] as const;
const normalize = (value: string) => value.toLocaleLowerCase('ru').replaceAll('ё', 'е');

export class MapCatalog extends Component<{ locations: FilmLocation[] }> {
  static template = template;

  #genres = [...new Set(this.props.locations.flatMap((location) => location.film_genres ?? []))]
    .sort((left, right) => left.localeCompare(right, 'ru'))
    .map((genre) => ({ value: genre, label: genre }));

  context() {
    const choices = { genres: this.#genres, category: categories };
    return {
      groups: groups.map((group) => group.key === 'year'
        ? { ...group, range: true }
        : { ...group, choices: choices[group.key] }),
    };
  }

  onRender() {
    const results = this.insert('map-results', new FilmLocations({ locations: this.props.locations, catalog: true }));
    const input = this.find<HTMLInputElement>('[data-map-query]');
    const visit = this.find('[data-map-visitable]');
    const toolbar = this.find('.map-catalog__toolbar');
    const filterControls = this.findAll('[data-map-filter]').map((element) => ({
      element,
      button: element.querySelector<HTMLButtonElement>('[data-map-group]'),
      panel: element.querySelector<HTMLElement>('[data-map-panel]'),
    }));
    const count = this.find('[data-map-count]');
    const maxYear = this.props.locations.reduce((max, location) => Math.max(max, location.film_year || 0), MAX_YEAR);
    const filters = {
      yearFrom: MIN_YEAR,
      yearTo: maxYear,
      category: new Set<string>(),
      visitable: false,
      genres: new Set<string>(),
    };
    let openFilter: (typeof filterControls)[number] | undefined;

    const positionPanel = () => {
      if (!openFilter) return;
      const { panel, button } = openFilter;
      const panelRight = button.getBoundingClientRect().left + panel.offsetWidth;
      const overflow = panelRight - toolbar.getBoundingClientRect().right;
      panel.style.setProperty('--panel-offset', `${-Math.max(0, overflow)}px`);
    };

    const showPanel = (filter?: (typeof filterControls)[number]) => {
      if (openFilter) {
        openFilter.button.setAttribute('aria-expanded', 'false');
        openFilter.panel.hidden = true;
      }
      openFilter = filter;
      if (openFilter) {
        openFilter.button.setAttribute('aria-expanded', 'true');
        openFilter.panel.hidden = false;
        positionPanel();
      }
    };

    const refresh = () => {
      const words = normalize(input.value).trim().split(/\s+/).filter(Boolean);
      const yearFiltered = filters.yearFrom !== MIN_YEAR || filters.yearTo !== maxYear;
      const visible = this.props.locations.filter((location) => {
        const genres = location.film_genres ?? [];
        const searchable = normalize([location.name, location.film_title, location.address, location.country].join(' '));
        return words.every((word) => searchable.includes(word))
          && (!yearFiltered || (location.film_year >= filters.yearFrom && location.film_year <= filters.yearTo))
          && (!filters.category.size || filters.category.has(location.category))
          && (!filters.visitable || location.visitable)
          && (!filters.genres.size || genres.some((genre) => filters.genres.has(genre)));
      });
      const films = new Set(visible.map((location) => location.film_id).filter(Boolean));
      const countries = new Set(visible.map((location) => location.country).filter(Boolean));
      count.textContent = [
        countLabel(visible.length, ['место', 'места', 'мест']),
        countLabel(films.size, ['фильм', 'фильма', 'фильмов']),
        ...(countries.size ? [countLabel(countries.size, ['страна', 'страны', 'стран'])] : []),
      ].join(' · ');
      visit.setAttribute('aria-pressed', String(filters.visitable));
      const labels: Record<string, string> = {
        genres: filters.genres.size ? `(${filters.genres.size})` : '',
        year: yearFiltered ? `${filters.yearFrom}–${filters.yearTo}` : '',
        category: filters.category.size ? `(${filters.category.size})` : '',
      };
      for (const { button: toggle } of filterControls) {
        const key = toggle.dataset.mapGroup;
        const label = groups.find((group) => group.key === key).label;
        toggle.querySelector('[data-map-group-label]').textContent = key === 'year'
          ? labels[key] || label
          : [label, labels[key]].filter(Boolean).join(' ');
        toggle.classList.toggle('is-active', Boolean(labels[key]));
      }
      for (const option of this.findAll('[data-map-option]')) {
        const key = option.closest<HTMLElement>('[data-map-panel]').dataset.mapPanel as 'genres' | 'category';
        const value = option.dataset.mapOption;
        option.setAttribute('aria-pressed', String(filters[key].has(value)));
      }
      const filtered = Boolean(words.length || yearFiltered || filters.category.size || filters.visitable || filters.genres.size);
      results.setMapFilter(new Set(visible.map(({ id }) => id)), filtered);
      positionPanel();
    };

    const yearRange = this.insert('map-year-range', new RangeFilter({
      label: 'Год выпуска',
      min: MIN_YEAR,
      max: maxYear,
      step: 1,
      low: filters.yearFrom,
      high: filters.yearTo,
      presets: [],
      onChange: (low, high) => {
        filters.yearFrom = low;
        filters.yearTo = high;
        refresh();
      },
    }));

    this.on('input', refresh, input);
    this.on('click', () => {
      filters.visitable = !filters.visitable;
      refresh();
    }, visit);
    for (const filter of filterControls) {
      this.on('click', () => showPanel(openFilter === filter ? undefined : filter), filter.button);
    }
    const resizeObserver = new ResizeObserver(positionPanel);
    resizeObserver.observe(toolbar);
    this.watch(() => resizeObserver.disconnect());
    this.delegate('click', '[data-map-option]', (_, button) => {
      const key = button.closest<HTMLElement>('[data-map-panel]').dataset.mapPanel;
      const value = button.dataset.mapOption;
      if (key === 'genres' || key === 'category') {
        if (!filters[key].delete(value)) filters[key].add(value);
      }
      refresh();
    });
    this.delegate('click', '[data-map-reset]', () => {
      input.value = '';
      Object.assign(filters, { yearFrom: MIN_YEAR, yearTo: maxYear, visitable: false });
      yearRange.setValues(filters.yearFrom, filters.yearTo);
      filters.category.clear();
      filters.genres.clear();
      refresh();
    });
    this.on('click', (event) => {
      if (openFilter && event.target instanceof Node && !openFilter.element.contains(event.target)) {
        showPanel();
      }
    }, document);
    this.on('keydown', (event) => {
      if (!openFilter || event.key !== 'Escape') return;
      const { button } = openFilter;
      event.preventDefault();
      showPanel();
      button.focus();
    });
    refresh();
  }
}
