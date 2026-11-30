/**
 * Incrementally revealed grid/list with measured row virtualization, bounded DOM and card anchors.
 * @module
 */
import './virtual-list.css';
import source from './VirtualList.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';
import { skeletonMarkup } from '../skeleton/Skeleton.js';
import { feedKey, feedVisit, readFeedPosition, saveFeedPosition, readFeedCache, saveFeedCache, type FeedPosition } from '../../services/feed-state.js';

const template = await loadAssets({ template: source });
type View = 'grid' | 'list';

/** A remote page, retaining the number consumed before duplicate IDs are removed. */
export interface FeedPage<T> { items: T[]; total: number; consumed?: number }

/** Supplies local items or an initial remote page with a cancellable continuation. */
export interface VirtualListProps<T> {
  items: T[];
  key: (item: T) => string | number;
  renderItem: (item: T) => Component;
  name: string;
  label?: string;
  view?: View;
  rowClass?: string;
  pageSize?: number;
  /** Prepare one remote batch when this many rows remain below the viewport. */
  prefetchRows?: number;
  cachePages?: boolean;
  /** Keep the viewport fixed while the first rows of an in-place replacement are measured. */
  keepScrollOnMount?: boolean;
  initialIndex?: number;
  total?: number;
  loadMore?: (offset: number, signal: AbortSignal) => Promise<FeedPage<T>>;
}

interface Row { element: HTMLElement; cards: Component[] }

/** Keeps only viewport rows, overscan and the focused row's neighbours mounted. */
export class VirtualList<T> extends Component<VirtualListProps<T>> {
  static template = template;
  #items: T[] = [];
  #revealed = 0;
  #total = 0;
  #offset = 0;
  #columns = 1;
  #width = 0;
  #estimate = 400;
  #heights: number[] = [];
  #offsets = [0];
  #rows = new Map<number, Row>();
  #refs: ReturnType<Component['refs']>;
  #observer: ResizeObserver;
  #intersection: IntersectionObserver;
  #controller: AbortController;
  #frame = 0;
  #busy = false;
  #pending: Promise<void> | null = null;
  #lastRevealScroll = 0;
  #failed = false;
  #exhausted = false;
  #key = '';
  #visit = 0;
  #snapshot: FeedPosition | null = null;
  #following = false;
  #keepScroll = false;
  #at = Date.now();
  #lastSave = 0;
  #lastAnchor: FeedPosition | null = null;
  #content: Element | null = null;
  #absoluteTop = NaN;

  context() { return { view: this.props.view || 'grid', label: this.props.label || 'Результаты' }; }

  onRender() {
    this.#refs = this.refs();
    this.#key = feedKey(this.props.name);
    this.#visit = feedVisit();
    this.#snapshot = readFeedPosition(this.#key);
    this.#following = !!this.#snapshot || !!this.props.initialIndex;
    this.#keepScroll = !!this.props.keepScrollOnMount && !this.#following;
    this.#controller = new AbortController();
    this.#items = this.#unique(this.props.items);
    this.#offset = this.props.items.length;
    this.#total = this.props.total ?? this.#items.length;
    this.#lastRevealScroll = window.scrollY;
    const cached = this.props.cachePages !== false && this.props.loadMore && readFeedCache<T>(this.#key);
    if (cached && cached.total === this.#total && cached.items.length >= this.#items.length && this.#items.every((v, i) => this.props.key(v) === this.props.key(cached.items[i]))) {
      this.#items = cached.items;
      this.#offset = cached.offset;
      this.#at = cached.at;
    }
    this.#revealed = Math.min(this.#items.length, Math.max(this.props.prefetchRows ? this.props.items.length : this.props.pageSize || 40, this.#snapshot?.revealed || 0, (this.props.initialIndex || 0) + 1));
    this.#observer = new ResizeObserver((entries) => this.#measure(entries));
    this.#observer.observe(this.element);
    if (!this.props.prefetchRows) {
      this.#intersection = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting) && !this.#failed) this.#more();
      }, { rootMargin: '700px 0px' });
      this.#intersection.observe(this.#refs.footer);
    }
    this.on('scroll', () => { this.#schedule(); this.#save(false); }, window, { passive: true });
    const saveBeforeLeave = () => this.#save();
    window.addEventListener('beforeunload', saveBeforeLeave);
    window.addEventListener('pagehide', saveBeforeLeave);
    this.watch(() => {
      window.removeEventListener('beforeunload', saveBeforeLeave);
      window.removeEventListener('pagehide', saveBeforeLeave);
    });
    this.on('visibilitychange', () => { if (document.visibilityState === 'hidden') saveBeforeLeave(); }, document);
    this.on('focusin', () => { this.#following = false; this.#schedule(); });
    this.on('click', event => {
      const link = event.target instanceof Element && event.target.closest('a[data-link]');
      this.#save(true, link ? link.closest<HTMLElement>('[data-feed-key]') : null);
    }, this.element, true);
    this.on('click', () => this.#more(true), this.#refs.more);
    const stopFollowing = () => { this.#following = false; this.#keepScroll = false; };
    this.on('wheel', stopFollowing, window, { passive: true });
    this.on('touchstart', stopFollowing, window, { passive: true });
    this.on('pointerdown', stopFollowing, document, { passive: true });
    this.on('keydown', stopFollowing, document);
    this.watch(() => {
      this.#save();
      this.#controller.abort();
      this.#observer.disconnect();
      this.#intersection?.disconnect();
      cancelAnimationFrame(this.#frame);
      this.#rows.clear();
    });
    this.#schedule();
    this.#paintFooter();
  }

  #unique(items: T[]) {
    const seen = new Set<string | number>();
    return items.filter(item => {
      const key = this.props.key(item);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  #schedule() {
    if (this.#frame || !this.element) return;
    this.#frame = requestAnimationFrame(() => { this.#frame = 0; if (this.element?.isConnected) this.#draw(); });
  }

  #rowClass() { return this.props.rowClass || 'movie-grid'; }

  #makeRow(index: number): Row {
    const element = document.createElement('div');
    element.className = this.#rowClass() + ' virtual-list__row';
    element.dataset.view = this.props.view || 'grid';
    element.dataset.row = String(index);
    element.setAttribute('role', 'presentation');
    const row = { element, cards: [] };
    this.#fillRow(index, row);
    this.#rows.set(index, row);
    this.#observer.observe(element);
    return row;
  }

  #fillRow(index: number, row: Row, reuse?: Map<string, Component>) {
    row.element.querySelectorAll('[data-pending-card]').forEach(card => card.remove());
    const end = Math.min((index + 1) * this.#columns, this.#revealed);
    for (let at = index * this.#columns + row.cards.length; at < end; at++) {
      const item = this.#items[at];
      const key = String(this.props.key(item));
      const existing = reuse?.get(key);
      const wrapper = existing?.element.parentElement || document.createElement('div');
      wrapper.className = 'virtual-list__item';
      wrapper.dataset.feedIndex = String(at);
      wrapper.dataset.feedKey = key;
      wrapper.setAttribute('role', 'listitem');
      wrapper.setAttribute('aria-posinset', String(at + 1));
      wrapper.setAttribute('aria-setsize', String(this.#total));
      const position = row.element.children[row.cards.length];
      if (position !== wrapper) row.element.insertBefore(wrapper, position || null);
      const card = existing || this.insert(wrapper, this.props.renderItem(item));
      reuse?.delete(key);
      row.cards.push(card);
    }
    const missing = Math.min((index + 1) * this.#columns, this.#total) - end;
    if (this.props.prefetchRows && missing > 0 && !this.#done() && !this.#failed) {
      // Reserve only the empty slots of the trailing row while the next page is in flight.
      const template = document.createElement('template');
      template.innerHTML = skeletonMarkup({ variant: 'films', count: missing, decorative: true });
      for (const placeholder of template.content.querySelectorAll('.movie-card')) {
        placeholder.setAttribute('data-pending-card', '');
        placeholder.setAttribute('aria-hidden', 'true');
        row.element.append(placeholder);
      }
    }
  }

  #removeRow(index: number) {
    const row = this.#rows.get(index);
    this.#observer.unobserve(row.element);
    row.cards.forEach(card => this.remove(card));
    row.element.remove();
    this.#rows.delete(index);
  }

  #reindex() {
    this.#offsets = [0];
    const count = Math.ceil(this.#revealed / this.#columns);
    for (let i = 0; i < count; i++) this.#offsets.push(this.#offsets[i] + (this.#heights[i] || this.#estimate));
  }

  #rowAt(y: number) {
    let low = 0, high = Math.max(0, this.#offsets.length - 2);
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (this.#offsets[mid] <= y) low = mid;
      else high = mid - 1;
    }
    return low;
  }

  #top() { return this.#refs.rows.getBoundingClientRect().top + window.scrollY; }

  #anchor(): FeedPosition {
    const local = window.scrollY - this.#top();
    let row = this.#rowAt(local);
    // A row's bottom padding can cross the viewport after its cards have left it.
    const card = this.#rows.get(row)?.element.firstElementChild;
    if (local >= 0 && card && card.getBoundingClientRect().bottom <= 0 && (row + 1) * this.#columns < this.#revealed) row++;
    const index = Math.min(row * this.#columns, Math.max(0, this.#revealed - 1));
    return { visit: this.#visit, index, key: local >= 0 ? String(this.props.key(this.#items[index])) : '', offset: local - this.#offsets[row],
      scroll: window.scrollY, revealed: this.#revealed, columns: this.#columns, width: this.#width, heights: this.#heights.slice() };
  }

  #save(force = true, selected?: HTMLElement) {
    if (!this.element?.isConnected || !this.#revealed || !this.#offsets.length || (this.#following && !selected)) return;
    if (!force && Date.now() - this.#lastSave < 200) return;
    this.#lastSave = Date.now();
    const anchor = this.#anchor();
    if (selected) {
      anchor.key = selected.dataset.feedKey;
      anchor.index = Number(selected.dataset.feedIndex);
      anchor.offset = -selected.getBoundingClientRect().top;
    }
    saveFeedPosition(this.#key, anchor, force);
    if (this.props.cachePages !== false && this.props.loadMore) saveFeedCache(this.#key, { items: this.#items.slice(), total: this.#total, offset: this.#offset, at: this.#at });
  }

  #targetIndex() {
    const found = this.#snapshot?.key ? this.#items.findIndex(item => String(this.props.key(item)) === this.#snapshot.key) : -1;
    return Math.min(Math.max(0, this.#total - 1), found >= 0 ? found : this.#snapshot?.index || this.props.initialIndex || 0);
  }

  #restore() {
    if (!this.#following) return;
    const index = this.#targetIndex();
    if (index >= this.#revealed) { this.#more(); return; }
    if (this.#snapshot && !this.#snapshot.key) {
      window.scrollTo({ top: this.#snapshot.scroll, behavior: 'instant' });
    } else {
      const row = Math.floor(index / this.#columns);
      window.scrollTo({ top: this.#top() + this.#offsets[row] + (this.#snapshot?.offset || 0), behavior: 'instant' });
    }
  }

  #draw() {
    if (!this.#revealed) return;
    if (!this.#content) {
      this.#content = this.element.closest('.app-layout__content');
      if (this.#content) this.#observer.observe(this.#content);
    }
    if (!this.#rows.size) this.#makeRow(0);
    const probe = this.#rows.values().next().value.element;
    if (!probe.isConnected) this.#refs.rows.append(probe);
    const width = this.element.getBoundingClientRect().width;
    const columns = getComputedStyle(probe).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
    if (Math.abs(width - this.#width) > 1 || columns !== this.#columns) {
      const hadWidth = this.#width > 0;
      const anchor = hadWidth ? this.#lastAnchor || this.#anchor() : this.#snapshot;
      if (hadWidth && this.#following) this.#snapshot = anchor;
      const active = this.#focusedCard();
      const action = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.list : '';
      this.#width = width;
      this.#columns = columns;
      this.#heights = anchor?.columns === columns && Math.abs(anchor.width - width) < 1 ? anchor.heights.slice() : [];
      this.#estimate = (this.props.view === 'list' || this.#rowClass().includes('people')) ? 170 : (width / columns) * 1.5 + 145;
      this.#reindex();
      this.#refs.rows.style.minHeight = `${this.#offsets.at(-1)}px`;
      for (const index of [...this.#rows.keys()]) this.#removeRow(index);
      if (!this.#keepScroll && anchor && window.scrollY >= this.#top()) {
        const target = Math.floor(Math.min(anchor.index, this.#revealed - 1) / columns);
        window.scrollTo({ top: this.#top() + this.#offsets[target] + anchor.offset, behavior: 'instant' });
      }
      this.#renderRows();
      this.#refs.rows.style.minHeight = '';
      if (active) {
        const card = this.findAll('[data-feed-key]').find(el => el.dataset.feedKey === active.dataset.feedKey);
        (action ? card?.querySelector<HTMLElement>(`[data-list="${action}"]`) : card?.querySelector<HTMLElement>('a,button'))?.focus({ preventScroll: true });
      }
    } else if (!this.#keepScroll && !this.#following && Number.isFinite(this.#absoluteTop) && window.scrollY >= this.#absoluteTop) {
      const shift = this.#top() - this.#absoluteTop;
      if (Math.abs(shift) > .5) window.scrollBy({ top: shift, behavior: 'instant' });
    }
    this.#restore();
    this.#renderRows();
    this.#paintFooter();
    this.#lastAnchor = this.#anchor();
    this.#absoluteTop = this.#top();
    if (this.#following && this.#targetIndex() >= this.#revealed) this.#more();
    else if (this.props.prefetchRows) this.#checkNextRows();
  }

  #focusedCard() {
    return this.element.contains(document.activeElement) ? document.activeElement?.closest<HTMLElement>('[data-feed-index]') : null;
  }

  #renderRows() {
    const y = window.scrollY - this.#top();
    const overscan = Math.max(600, window.innerHeight);
    const start = this.#rowAt(Math.max(0, y - overscan));
    const end = this.#rowAt(y + window.innerHeight + overscan);
    const needed = new Set<number>();
    for (let i = start; i <= end; i++) needed.add(i);
    const focused = this.#focusedCard();
    if (focused) {
      const row = Math.floor(Number(focused.dataset.feedIndex) / this.#columns);
      for (let i = Math.max(0, row - 1); i <= Math.min(this.#offsets.length - 2, row + 1); i++) needed.add(i);
    }
    for (const index of [...this.#rows.keys()]) if (!needed.has(index)) this.#removeRow(index);
    this.findAll('.virtual-list__spacer').forEach(el => el.remove());
    const parent = this.#refs.rows;
    let cursor = parent.firstChild;
    let previous = 0;
    const gap = (height: number) => {
      if (height < 1) return;
      const spacer = document.createElement('div');
      spacer.className = 'virtual-list__spacer';
      spacer.style.height = `${height}px`;
      spacer.setAttribute('aria-hidden', 'true');
      parent.insertBefore(spacer, cursor);
    };
    for (const index of [...needed].sort((a, b) => a - b)) {
      gap(this.#offsets[index] - previous);
      const row = this.#rows.get(index) || this.#makeRow(index);
      if (cursor !== row.element) parent.insertBefore(row.element, cursor);
      cursor = row.element.nextSibling;
      previous = this.#offsets[index + 1];
    }
    gap(this.#offsets.at(-1) - previous);
  }

  #measure(entries: ResizeObserverEntry[]) {
    if (!this.element?.isConnected) return;
    if (Math.abs(this.element.getBoundingClientRect().width - this.#width) > 1) { this.#schedule(); return; }
    const anchor = this.#revealed && this.#offsets.length > 1 ? this.#anchor() : null;
    let changed = false;
    for (const entry of entries) {
      const row = (entry.target as HTMLElement).dataset.row;
      if (row === undefined || !entry.target.isConnected) continue;
      const height = entry.target.getBoundingClientRect().height;
      if (height > 0 && Math.abs(height - (this.#heights[Number(row)] || 0)) > .5) {
        this.#heights[Number(row)] = height;
        changed = true;
      }
    }
    if (changed) {
      const values = this.#heights.filter(Boolean);
      this.#estimate = values.reduce((sum, h) => sum + h, 0) / values.length;
      this.#reindex();
      if (!this.#keepScroll && !this.#following && anchor?.key) {
        const row = Math.floor(anchor.index / this.#columns);
        window.scrollTo({ top: this.#top() + this.#offsets[row] + anchor.offset, behavior: 'instant' });
      }
    }
    this.#schedule();
  }

  #paintFooter() {
    const pending = this.#busy && !!this.props.loadMore && (this.#pending !== null || this.#revealed >= this.#items.length);
    if (this.#refs.loading.hidden === pending) {
      this.#refs.loading.hidden = !pending;
      this.#refs.loading.innerHTML = pending ? skeletonMarkup({
        variant: this.#rowClass().includes('people') ? 'people' : 'films',
        view: this.props.view, count: this.#columns, decorative: true,
        rowClass: this.#rowClass(),
      }) : '';
    }
    const more = this.#refs.more as HTMLButtonElement;
    const done = this.#done();
    if (more.hidden !== done) more.hidden = done;
    if (more.disabled !== this.#busy) more.disabled = this.#busy;
    const label = this.#failed ? 'Повторить загрузку' : this.#busy ? 'Загружаем…' : 'Показать ещё';
    const status = this.#failed ? 'Не удалось загрузить следующую часть. Уже загруженные результаты доступны.' : this.#busy ? 'Загружаем результаты…' : done ? 'Все результаты загружены' : `Показано ${this.#revealed} из ${this.#total}`;
    if (more.textContent !== label) more.textContent = label;
    if (this.#refs.status.textContent !== status) this.#refs.status.textContent = status;
    if (this.element.getAttribute('aria-busy') !== String(this.#busy)) this.element.setAttribute('aria-busy', String(this.#busy));
  }

  #done() {
    return this.#revealed >= this.#total || (this.#exhausted && this.#revealed >= this.#items.length);
  }

  #checkNextRows() {
    if (this.#busy || this.#failed || this.#done()) return;
    const bottom = window.innerHeight - this.#refs.rows.getBoundingClientRect().top;
    const rows = this.#offsets.length - 1;
    const prefetchStart = this.#offsets[Math.max(0, rows - this.props.prefetchRows)];
    if (bottom < prefetchStart) return;
    // Extend the grid while the last two rows are still offscreen.
    const revealStart = this.#offsets[Math.max(0, rows - 2)];
    const tailVisible = bottom > this.#offsets[rows - 1];
    if (bottom >= revealStart && (window.scrollY > this.#lastRevealScroll || tailVisible)) {
      this.#more();
    } else if (this.#items.length - this.#revealed < (this.props.pageSize || 40) &&
               this.#offset < this.#total && !this.#exhausted && !this.#pending) {
      this.#prepare().catch(() => {
        if (!this.#controller.signal.aborted) { this.#failed = true; this.#paintFooter(); }
      });
    }
  }

  /** Shares a single pending read between speculative prefetch and an immediate reveal. */
  #prepare() {
    if (!this.#pending) this.#pending = this.#fetchPage().finally(() => { this.#pending = null; });
    return this.#pending;
  }

  async #fetchPage() {
    const page = await this.props.loadMore(this.#offset, this.#controller.signal);
    this.#controller.signal.throwIfAborted();
    const consumed = page.consumed ?? page.items.length;
    this.#offset += consumed;
    this.#items = this.#unique([...this.#items, ...page.items]);
    this.#total = Math.max(this.#items.length, page.total);
    this.#exhausted = consumed === 0 || this.#offset >= page.total;
    this.#at = Date.now();
  }

  async #more(manual = false) {
    if (this.#busy || this.#done() || !this.element?.isConnected) return;
    this.#busy = true;
    this.#failed = false;
    const firstNew = this.#revealed;
    this.#paintFooter();
    try {
      const batch = this.props.pageSize || 40;
      const columns = this.props.prefetchRows ? this.#columns : 1;
      const nextRowEnd = (Math.floor(this.#revealed / columns) + 1) * columns;
      if (this.#items.length < nextRowEnd && this.props.loadMore && !this.#exhausted && this.#offset < this.#total) {
        await this.#prepare();
        if (this.#controller.signal.aborted) return;
      }
      this.#lastRevealScroll = window.scrollY;
      const target = Math.ceil((this.#revealed + batch) / columns) * columns;
      const completeRows = Math.floor(this.#items.length / columns) * columns;
      const available = this.#exhausted || this.#offset >= this.#total ? this.#items.length : completeRows;
      this.#revealed = Math.max(firstNew, Math.min(available, target));
      for (const [index, row] of this.#rows) this.#fillRow(index, row);
      this.#reindex();
      this.#draw();
      if (manual && this.#revealed > firstNew) {
        this.#following = false;
        const row = Math.floor(firstNew / this.#columns);
        window.scrollTo({ top: this.#top() + this.#offsets[row], behavior: 'instant' });
        this.#renderRows();
        this.find(`[data-feed-index="${firstNew}"] a`)?.focus({ preventScroll: true });
      }
      this.#save();
    } catch {
      if (!this.#controller.signal.aborted) this.#failed = true;
    } finally {
      this.#busy = false;
      if (this.element && !this.#controller.signal.aborted) {
        this.#paintFooter();
        if (this.props.prefetchRows && !this.#failed && !this.#done()) this.#schedule();
        const footer = this.#refs.footer.getBoundingClientRect();
        if (!this.#failed && !this.#done() && (this.#following && this.#targetIndex() >= this.#revealed || !this.props.prefetchRows && footer.top < window.innerHeight + 700 && footer.bottom > 0)) this.#more();
      }
    }
  }

  /** Reconciles mounted rows by key after removing items from a local feed. */
  setLocalItems(items: T[]) {
    const focused = this.#focusedCard();
    const action = document.activeElement instanceof HTMLElement && document.activeElement.dataset.list;
    const mounted = new Map<string, Component>();
    for (const row of this.#rows.values()) {
      for (const card of row.cards) mounted.set(card.element.parentElement.dataset.feedKey, card);
      row.cards = [];
    }
    this.props.items = this.#items = items;
    this.#total = this.#offset = items.length;
    this.#revealed = Math.min(this.#revealed, items.length);
    this.#following = false;
    this.#reindex();
    for (const [index, row] of this.#rows) this.#fillRow(index, row, mounted);
    for (const card of mounted.values()) {
      card.element.parentElement.remove();
      this.remove(card);
    }
    this.#draw();
    if (focused && !this.element.contains(document.activeElement)) {
      const index = Math.min(Number(focused.dataset.feedIndex), items.length - 1);
      const target = this.find(`[data-feed-index="${index}"]`);
      target?.querySelector<HTMLElement>(action ? `[data-list="${action}"]` : 'a')?.focus({ preventScroll: true });
    }
  }

  /** Changes the layout while preserving the leading card rather than a brittle pixel offset. */
  setView(view: View) {
    if (view === this.props.view) return;
    const anchor = this.#anchor();
    this.props.view = view;
    this.element.dataset.view = view;
    for (const row of this.#rows.values()) row.element.dataset.view = view;
    this.#width = -1;
    this.#snapshot = anchor;
    this.#following = !!anchor.key;
    this.#schedule();
    if (document.documentElement.dataset.reduceMotion !== 'true' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.#refs.rows.animate(
        [{ opacity: 0.35, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
        { duration: 220, easing: 'ease-out' },
      );
    }
  }
}
