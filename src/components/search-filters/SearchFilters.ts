import { reducedMotion } from '../../services/appearance.js';
/** Shared Figma filter menu and modal mobile draft, with cancellable API previews. @module */
import './search-filters.css';
import source from './SearchFilters.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';
import { store } from '../../core/store.js';
import { loginPathHere } from '../../services/auth-return.js';
import { readJson, StorageKey, watchPreferences } from '../../services/storage.js';
import { activeFilterCount, AGES, canonicalFilters, COUNTRIES, LIST_FILTERS, MAX_YEAR, MIN_YEAR, resetFilters, SORTS, type FilterGroup } from '../../services/search-filter-state.js';
import { filterGroups } from './filter-groups.js';
import type { Genre } from '../../api/search.js';
import { FilterChoices } from './FilterChoices.js';
import { RangeFilter } from './RangeFilter.js';

const template = await loadAssets({ template: source });
const closeIcon = new URL('../../assets/filters/close.svg', import.meta.url).href;
const lockIcon = new URL('../../assets/filters/lock.svg', import.meta.url).href;
const checkIcon = new URL('../../assets/filters/check.svg', import.meta.url).href;
interface Props {
  query: URLSearchParams; people: boolean; initialOpen?: boolean;
  onApply: (query: URLSearchParams) => void;
  onPreview: (query: URLSearchParams, signal: AbortSignal) => Promise<number>;
  onToggle: (open: boolean, count: number) => void;
}

/** Keeps the applied URL separate from a mobile draft and preserves active input nodes. */
export class SearchFilters extends Component<Props> {
  static template = template;
  #query = canonicalFilters(this.props.query);
  #draft = new URLSearchParams(this.#query);
  #mobile = matchMedia('(max-width: 760px)');
  #open = false;
  #active: FilterGroup | null = null;
  #editAnchorOffset: number | null = null;
  #dialog: HTMLDialogElement;
  #resetDrag = () => {};
  #sheetAnimation: Animation | null = null;
  #facets = new Map<string, FilterChoices>();
  #ranges = new Map<string, RangeFilter>();
  #timer: ReturnType<typeof setTimeout>;
  #preview: AbortController;
  #count: number | null = null;
  #pending = true;
  #error = '';
  #appliedResult = { count: null as number | null, pending: true, error: '' };
  #overflow: string | null = null;
  #opener: HTMLElement;

  context() {
    return { people: this.props.people, groups: filterGroups(this.#query, this.props.people), ages: AGES, lists: LIST_FILTERS,
      closeIcon, lockIcon, checkIcon, loginHref: loginPathHere(),
      sorts: Object.entries(SORTS).filter(([value]) => !this.props.people || ['relevance', 'added_at'].includes(value)).map(([value, label]) => ({ value, label })) };
  }

  onRender() {
    this.#dialog = this.find<HTMLDialogElement>('.search-filters__sheet');
    this.#bindSheetDrag();
    if (this.props.people) this.#addFacet('roles', [{ value: 'actor', label: 'Актёр' }, { value: 'director', label: 'Режиссёр' }]);
    else {
      this.#addFacet('countries', Object.entries(COUNTRIES).map(([value, label]) => ({ value, label })));
      this.find('[data-genres-status]').textContent = 'Загружаем жанры…';
      this.#addRange('year', 'Год выпуска', MIN_YEAR, Math.max(MAX_YEAR, Number(this.#draft.get('year_from')) || 0, Number(this.#draft.get('year_to')) || 0), 1,
        [{ label: 'до 50-х', low: MIN_YEAR, high: 1949 }, ...[1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020].map(year => ({
          label: year < 2000 ? String(year % 100) + '-е' : year + '-е', low: year, high: Math.min(year + 9, MAX_YEAR),
        }))]);
      this.#addRange('rating', 'Рейтинг', 1, 10, 0.1, [{ label: 'Любой', low: 1, high: 10 },
        ...[6, 7, 8, 9].map(low => ({ label: low + '+', low, high: 10 }))]);
    }
    this.delegate('click', '[data-group]', (_, button) => this.#showGroup(button.dataset.group as FilterGroup, button));
    this.delegate('click', '[data-filter-close]', () => this.#dismissSheet());
    this.delegate('click', '[data-group-reset]', (_, button) => { this.#draft = resetFilters(this.#draft, button.dataset.groupReset as FilterGroup); this.#changed(true); });
    this.delegate('click', '[data-reset-all]', () => { this.#draft = resetFilters(this.#draft); this.#changed(true); });
    this.delegate('click', '[data-age]', (_, button) => {
      const ages = new Set(this.#draft.getAll('age_rating')); const value = button.dataset.age;
      if (ages.has(value)) ages.delete(value); else ages.add(value);
      this.#draft.delete('age_rating'); [...ages].forEach(age => this.#draft.append('age_rating', age)); this.#changed();
    });
    this.delegate('click', '[data-order]', (_, button) => { this.#draft.set('sort', button.dataset.order); this.#changed(); });
    this.on('change', event => {
      const input = event.target as HTMLInputElement;
      if (input.dataset.mode) this.#draft.set(input.dataset.mode, input.dataset.mode === 'genre_mode' ? (input.checked ? 'any' : 'all') : (input.checked ? 'all' : 'any'));
      else if (input.dataset.library) this.#draft.set(input.dataset.library, input.value);
      else if (input.hasAttribute('data-title-only')) { if (input.checked) this.#draft.set('match', 'title'); else this.#draft.delete('match'); }
      else return;
      this.#changed();
    });
    this.delegate('click', '[data-preview-retry]', () => this.#requestPreview());
    this.delegate('click', '[data-filter-apply]', () => this.#dismissSheet(true));
    this.on('cancel', event => { event.preventDefault(); this.#dismissSheet(); }, this.#dialog);
    this.on('keydown', event => {
      if (event.key !== 'Escape' || !this.#open) return;
      if (this.#mobile.matches) return;
      if (this.#active) this.#closeGroup(); else this.setOpen(false);
    }, document);
    const resize = () => {
      if (this.#dialog.inert && this.#sheetAnimation) { this.#sheetAnimation.finish(); return; }
      this.#draft = new URLSearchParams(this.#query);
      this.setOpen(false);
    };
    this.#mobile.addEventListener('change', resize); this.watch(() => this.#mobile.removeEventListener('change', resize));
    this.on('resize', () => this.#position(), window);
    this.on('scroll', () => this.#position(), window, { passive: true });
    this.on('scroll', () => this.#position(), this.find('.search-filters__menu'), { passive: true });
    const layoutObserver = new ResizeObserver(() => this.#position());
    const observeFrame = requestAnimationFrame(() => {
      const page = this.element?.closest('.search-page');
      if (page) layoutObserver.observe(page);
    });
    this.watch(() => { cancelAnimationFrame(observeFrame); layoutObserver.disconnect(); });
    this.watch(store.watch('user', () => this.#paint()));
    this.watch(watchPreferences(() => this.#paint()));
    this.watch(() => { this.#cancelPreview(); this.#restoreOverflow(); this.#dialog.close(); });
    this.#syncControls();
    this.#open = !!this.props.initialOpen && !this.#mobile.matches;
    this.element.dataset.open = String(this.#open);
    this.element.inert = !this.#open;
    this.#paint();
  }

  /** Installs real API genre options; only their list is replaced, preserving the rest of the draft. */
  setGenres(genres: Genre[], failed = false) {
    if (this.props.people) return;
    const old = this.#facets.get('genres');
    if (old) this.remove(old);
    const common = ['драма', 'комедия', 'боевик', 'триллер', 'фантастика', 'фэнтези', 'приключения', 'ужасы', 'мелодрама', 'криминал', 'детектив', 'мультфильм', 'аниме', 'семейный', 'биография', 'история', 'военный', 'документальный'];
    const rank = (name: string) => common.includes(name.toLowerCase()) ? common.indexOf(name.toLowerCase()) : common.length;
    this.#addFacet('genres', [...genres].sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name, 'ru')).map(genre => ({ value: genre.slug, label: genre.name })));
    this.find('[data-genres-status]').textContent = failed ? 'Не удалось загрузить жанры. Повторите загрузку страницы.' : '';
    this.#position();
  }

  /** Synchronizes applied Back/Forward state without interrupting a current matching drag or selection. */
  setQuery(query: URLSearchParams) {
    const next = canonicalFilters(query);
    const changed = next.toString() !== this.#draft.toString();
    this.#query = next;
    if (changed) { this.#draft = new URLSearchParams(next); this.#syncControls(); }
    this.#paint();
  }

  /** Updates counts from the applied search while leaving a distinct mobile preview alone. */
  setResult(count: number | null, pending = false, error = '') {
    this.#appliedResult = { count, pending, error };
    if (!(this.#mobile.matches && this.#open && this.#draft.toString() !== this.#query.toString())) {
      this.#count = count; this.#pending = pending; this.#error = error; this.#paint();
    }
  }

  /** Tracks a downward drag from the mobile sheet header; cancellation returns it to rest. */
  #bindSheetDrag() {
    const grip = this.find('.search-filters__grip');
    const sheet = this.#dialog;
    let pointer: number | null = null;
    let start = 0;
    let startedAt = 0;
    this.#resetDrag = () => {
      const id = pointer;
      pointer = null;
      if (id !== null && grip.hasPointerCapture(id)) grip.releasePointerCapture(id);
      this.#sheetAnimation?.cancel();
      this.#sheetAnimation = null;
      sheet.style.removeProperty('transform');
    };
    this.watch(this.#resetDrag);
    this.on('pointerdown', event => {
      if (!this.#mobile.matches || !event.isPrimary || event.button !== 0 || this.#sheetAnimation?.playState === 'running' ||
          (event.target as Element).closest('button')) return;
      event.preventDefault();
      pointer = event.pointerId;
      start = event.clientY;
      startedAt = event.timeStamp;
      grip.setPointerCapture(pointer);
    }, grip);
    this.on('pointermove', event => {
      if (event.pointerId === pointer) sheet.style.transform = `translateY(${Math.max(0, event.clientY - start)}px)`;
    }, grip);
    const finish = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      pointer = null;
      const distance = Math.max(0, event.clientY - start);
      const speed = distance / Math.max(1, event.timeStamp - startedAt);
      const dismiss = event.type === 'pointerup' && (distance >= Math.min(120, sheet.offsetHeight / 4) ||
        (distance >= 36 && speed > 0.6));
      if (dismiss) this.#dismissSheet();
      else if (sheet.style.transform) this.#moveSheet(sheet.style.transform, 'translateY(0)', 170, this.#resetDrag);
    };
    this.on('pointerup', finish, grip);
    this.on('pointercancel', finish, grip);
    this.on('lostpointercapture', finish, grip);
  }

  /** Animates the native modal while it is still in the top layer. */
  #moveSheet(from: string, to: string, duration: number, done?: () => void) {
    this.#sheetAnimation?.cancel();
    this.#sheetAnimation = null;
    if (reducedMotion()) { done?.(); return; }
    const animation = this.#dialog.animate([{ transform: from }, { transform: to }], {
      duration, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'both',
    });
    this.#sheetAnimation = animation;
    animation.onfinish = () => {
      if (this.#sheetAnimation !== animation) return;
      this.#sheetAnimation = null;
      animation.cancel();
      done?.();
    };
  }

  #dismissSheet(apply = false) {
    const sheet = this.#dialog;
    if (!this.#mobile.matches) { this.setOpen(false); return; }
    if (!sheet.open || sheet.inert) return;
    const query = apply ? new URLSearchParams(this.#draft) : null;
    const from = getComputedStyle(sheet).transform;
    sheet.inert = true;
    this.#moveSheet(from, 'translateY(100%)', 200, () => {
      this.setOpen(false);
      if (query) this.props.onApply(query);
    });
  }

  /** Opens the desktop menu or mobile modal; closing the modal discards unconfirmed changes. */
  setOpen(open: boolean, opener?: HTMLElement, group?: FilterGroup) {
    const flush = !this.#mobile.matches && !open && this.#draft.toString() !== this.#query.toString() ? new URLSearchParams(this.#draft) : null;
    this.#resetDrag();
    this.#dialog.inert = false;
    if (opener) this.#opener = opener;
    this.#open = open; this.element.dataset.open = String(open);
    this.element.inert = !open;
    if (this.#mobile.matches && open) {
      this.#dialog.removeAttribute('style'); this.element.removeAttribute('style');
      this.#draft = new URLSearchParams(this.#query); this.#syncControls();
      if (this.#overflow === null) { this.#overflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; }
      this.findAll('[data-section]').forEach(section => { section.hidden = false; });
      this.#dialog.setAttribute('aria-labelledby', 'search-filters-title');
      if (!this.#dialog.open) {
        this.#dialog.showModal();
        this.#moveSheet('translateY(100%)', 'translateY(0)', 240);
      }
      this.find('[data-filter-close]').focus({ preventScroll: true });
      if (group) this.find('[data-section="' + group + '"]')?.scrollIntoView({ block: 'start' });
    } else {
      this.#cancelPreview(); this.#restoreOverflow();
      this.#draft = new URLSearchParams(this.#query); this.#syncControls();
      this.#count = this.#appliedResult.count; this.#pending = this.#appliedResult.pending; this.#error = this.#appliedResult.error;
      this.#closeGroup();
      if (!open) this.#opener?.focus({ preventScroll: true });
      if (open && group) this.#showGroup(group);
      if (open) {
        const anchor = this.#resultsAnchor();
        if (anchor && anchor.getBoundingClientRect().top > innerHeight - 160) anchor.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'instant' : 'smooth' });
        this.#position(); this.find('[data-group]')?.focus({ preventScroll: true });
      }
    }
    this.#paint();
    if (flush) this.props.onApply(flush);
  }

  #addFacet(group: string, options: { value: string; label: string }[]) {
    const prefix = { genres: 'genre', countries: 'country', roles: 'role' }[group];
    const component = this.insert(this.find('[data-facet-slot="' + group + '"]'), new FilterChoices({
      label: { genres: 'Жанры', countries: 'Страны', roles: 'Профессия' }[group], options,
      included: this.#draft.getAll(prefix + '_include'), excluded: this.#draft.getAll(prefix + '_exclude'),
      onChange: (included, excluded) => {
        if (included.length > 50 || excluded.length > 50) { this.#error = 'Можно выбрать до 50 значений каждого типа.'; this.#syncControls(); this.#paint(); return; }
        for (const [suffix, values] of [['include', included], ['exclude', excluded]] as const) {
          this.#draft.delete(prefix + '_' + suffix); values.forEach(value => this.#draft.append(prefix + '_' + suffix, value));
        }
        this.#changed();
      },
    }));
    this.#facets.set(group, component);
  }

  #addRange(group: string, label: string, min: number, max: number, step: number, presets) {
    const prefix = group === 'year' ? 'year' : 'rating';
    this.#ranges.set(group, this.insert(this.find('[data-range-slot="' + group + '"]'), new RangeFilter({
      label, min, max, step, presets, low: Number(this.#draft.get(prefix + '_from')) || min, high: Number(this.#draft.get(prefix + '_to')) || max,
      onChange: (low, high) => {
        if (low === min) this.#draft.delete(prefix + '_from'); else this.#draft.set(prefix + '_from', String(low));
        if (high === max) this.#draft.delete(prefix + '_to'); else this.#draft.set(prefix + '_to', String(high));
        this.#changed();
      },
    })));
  }

  #syncControls() {
    for (const [group, facet] of this.#facets) {
      const prefix = { genres: 'genre', countries: 'country', roles: 'role' }[group];
      facet.setSelection(this.#draft.getAll(prefix + '_include'), this.#draft.getAll(prefix + '_exclude'));
    }
    for (const [group, range] of this.#ranges) range.setValues(Number(this.#draft.get(group + '_from')) || range.props.min, Number(this.#draft.get(group + '_to')) || range.props.max);
    this.#paint();
  }

  #changed(reset = false) {
    this.#draft.delete('page'); this.#draft = canonicalFilters(this.#draft); this.#error = '';
    if (reset) this.#syncControls(); else this.#paint();
    if (this.#draft.toString() === this.#query.toString()) {
      this.#cancelPreview();
      const { count, pending, error } = this.#appliedResult;
      this.setResult(count, pending, error);
      return;
    }
    if (this.#mobile.matches) this.#requestPreview();
    else {
      clearTimeout(this.#timer); this.#pending = true; this.#paint();
    this.#timer = setTimeout(() => this.props.onApply(new URLSearchParams(this.#draft)), 250);
    }
  }

  #cancelPreview() { clearTimeout(this.#timer); this.#preview?.abort(); }
  #requestPreview() {
    this.#cancelPreview(); this.#preview = new AbortController(); const { signal } = this.#preview;
    this.#pending = true; this.#error = ''; this.#paint();
    this.#timer = setTimeout(async () => {
      try { const count = await this.props.onPreview(new URLSearchParams(this.#draft), signal); if (!signal.aborted) this.#count = count; }
      catch { if (!signal.aborted) this.#error = 'Не удалось посчитать результаты. Попробуйте ещё раз.'; }
      if (!signal.aborted) { this.#pending = false; this.#paint(); }
    }, 300);
  }

  #paint() {
    const count = activeFilterCount(this.#draft, this.props.people);
    this.find('[data-active-count]').textContent = count ? ' · ' + count : '';
    for (const group of filterGroups(this.#draft, this.props.people)) this.find('[data-summary="' + group.key + '"]').textContent = group.summary;
    this.findAll('[data-result-count]').forEach(label => { label.textContent = this.#pending ? 'Найдено: …' : this.#error ? 'Нет данных' : 'Найдено: ' + (this.#count ?? '…'); });
    this.find('[data-preview-count]').textContent = this.#pending ? ' …' : this.#count === null ? '' : ' ' + this.#count;
    const apply = this.find<HTMLButtonElement>('[data-filter-apply]'); apply.disabled = this.#pending || !!this.#error;
    const error = this.find('[data-filter-error]'); error.hidden = !this.#error; error.textContent = this.#error;
    this.find('[data-preview-retry]').hidden = !this.#error || !this.#mobile.matches;
    for (const input of this.findAll<HTMLInputElement>('[data-mode]')) input.checked = input.dataset.mode === 'genre_mode' ? this.#draft.get('genre_mode') === 'any' : this.#draft.get('country_mode') === 'all';
    this.findAll('[data-age]').forEach(button => {
      button.setAttribute('aria-pressed', String(this.#draft.getAll('age_rating').includes(button.dataset.age)));
      (button as HTMLButtonElement).disabled = button.dataset.age === '18' && readJson(StorageKey.HIDE_ADULT_SEARCH, false) === true;
    });
    const policy = this.find('[data-age-policy]'); if (policy) policy.hidden = readJson(StorageKey.HIDE_ADULT_SEARCH, false) !== true;
    this.findAll('[data-order]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.order === (this.#draft.get('sort') || 'relevance'))));
    for (const input of this.findAll<HTMLInputElement>('[data-library]')) input.checked = input.value === (this.#draft.get(input.dataset.library) || 'all');
    this.findAll<HTMLFieldSetElement>('[data-library-group]').forEach(fieldset => { fieldset.disabled = !store.get('user'); });
    const guest = this.find('[data-library-guest]'); if (guest) guest.hidden = !!store.get('user');
    const title = this.find<HTMLInputElement>('[data-title-only]'); if (title) { title.checked = this.#draft.get('match') === 'title'; title.closest('label').hidden = !this.#draft.get('q'); }
    this.element.setAttribute('aria-busy', String(this.#pending));
    this.props.onToggle(this.#open, activeFilterCount(this.#query, this.props.people));
  }

  #showGroup(group: FilterGroup, button?: HTMLElement) {
    if (this.#mobile.matches) { this.setOpen(true, button, group); return; }
    if (this.#active === group) { this.#closeGroup(); return; }
    this.#active = group; this.#open = true; this.element.dataset.open = 'true';
    this.findAll('[data-group]').forEach(item => item.setAttribute('aria-expanded', String(item.dataset.group === group)));
    this.findAll('[data-section]').forEach(section => { section.hidden = section.dataset.section !== group; });
    this.#dialog.setAttribute('aria-labelledby', 'filter-title-' + group);
    if (!this.#dialog.open) this.#dialog.show();
    this.#position(); this.#paint();
  }
  #closeGroup() {
    const group = this.#active; this.#active = null;
    this.#editAnchorOffset = null;
    this.#dialog.close(); this.findAll('[data-group]').forEach(button => button.setAttribute('aria-expanded', 'false'));
    if (group) this.find('[data-group="' + group + '"]')?.focus({ preventScroll: true });
  }
  #resultsAnchor() {
    const results = this.element.closest('.search-page')?.querySelector<HTMLElement>('[data-results]');
    return results?.querySelector<HTMLElement>('.virtual-list, .skeleton__grid') || results;
  }
  #position() {
    if (this.#mobile.matches || !this.#open) return;
    const header = this.#opener?.closest('header')?.getBoundingClientRect();
    let postersTop = this.#resultsAnchor()?.getBoundingClientRect().top ?? 0;
    const frame = this.element.closest('.search-page')?.querySelector('[data-results-frame]');
    if (this.#active && frame) {
      // Keep the open controls anchored while the result sections underneath are replaced.
      const frameTop = frame.getBoundingClientRect().top;
      this.#editAnchorOffset ??= postersTop - frameTop;
      postersTop = frameTop + this.#editAnchorOffset;
    }
    const top = Math.max(16, header ? header.bottom + 12 : 100, postersTop);
    const availableHeight = Math.max(0, innerHeight - top - 16);
    this.element.style.top = top + 'px';
    this.find('.search-filters__menu').style.maxHeight = availableHeight + 'px';
    const right = header?.right || innerWidth - 16;
    this.element.style.left = Math.max(16, Math.min(right - 213, innerWidth - 229)) + 'px';
    if (!this.#active || !this.#dialog.open) return;
    const anchor = this.find('[data-group="' + this.#active + '"]').getBoundingClientRect();
    const width = Math.min(innerWidth - 32, Math.max(280, anchor.left - 30), { genres: 600, countries: 796, year: 520, rating: 440, age: 528, advanced: 440, sort: 260, roles: 340 }[this.#active]);
    this.#dialog.dataset.compact = String(width < 600);
    this.#dialog.style.width = width + 'px';
    this.#dialog.style.maxHeight = availableHeight + 'px';
    this.#dialog.style.left = Math.max(16, Math.min(anchor.left - width - 14, innerWidth - width - 16)) + 'px';
    this.#dialog.style.top = Math.max(top, Math.min(anchor.top, innerHeight - this.#dialog.offsetHeight - 16)) + 'px';
  }
  #restoreOverflow() { if (this.#overflow !== null) { document.body.style.overflow = this.#overflow; this.#overflow = null; } }
}
