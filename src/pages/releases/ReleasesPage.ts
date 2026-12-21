import '../../components/button/button.css';
import './releases.css';
import source from './ReleasesPage.hbs';
import bodySource from './CalendarBody.hbs';
import heroSource from './Featured.hbs';
import dialogSource from './DialogBody.hbs';
import cardSource from './ReleaseCard.hbs';
import reminderSource from './ReleaseReminder.hbs';
import { Component } from '../../core/component.js';
import { skeletonMarkup } from '../../components/skeleton/Skeleton.js';
import { Handlebars } from '../../core/handlebars.js';
import { loadAssets } from '../../core/assets.js';
import { store } from '../../core/store.js';
import { SectionHeading } from '../../components/section-heading/SectionHeading.js';
import { getFilm, type Film } from '../../api/films.js';
import { monthReleases, featuredReleases, changeReminder, releaseSubscriptions, releaseNotices, type Release, type ReleaseNotice } from '../../api/releases.js';
import { ApiError } from '../../api/http.js';
import { prepareReleasePush } from '../../services/release-push.js';
import { reducedMotion } from '../../services/appearance.js';
import { notify } from '../../services/notice.js';
import { loginPathHere } from '../../services/auth-return.js';
import { calendarState, calendarPath, shiftMonth, validMonth, monthTitle, monthDays, dateLabel, emptyMonthTitle,
  todayInMoscow, releaseFilmPath, type CalendarState } from '../../services/release-calendar.js';

Handlebars.registerPartial('releaseCard', cardSource);
Handlebars.registerPartial('releaseReminder', reminderSource);
const [template, body, hero, dialogBody] = await Promise.all(
  [source, bodySource, heroSource, dialogSource].map((template) => loadAssets({ template })),
);
const dayLabel = (date: string) => dateLabel(date, { day: 'numeric', month: 'long' });
const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export class ReleasesPage extends Component {
  static template = template;
  #owner = store.get('user')?.id;
  #monthRequest: AbortController;
  #featuredRequest: AbortController;
  #heroKey = '';
  #state = calendarState(this.props.query);
  #controller: AbortController;
  #items: Release[] | null = null;
  #featured: Release[] = [];
  #subscriptions: Release[] = [];
  #subscriptionStatus: 'loading' | 'ready' | 'error' = 'loading';
  #featuredLoading = true;
  #pending = new Set<number>();
  #pushSetup: ReturnType<typeof prepareReleasePush>;
  #pushRequested = false;
  #slide = 0;
  #dialog: HTMLDialogElement;
  #openDay = '';
  #inbox = false;
  #inboxLoading = false;
  #inboxRequest = 0;
  #notices: ReleaseNotice[] = [];
  #failed = false;
  #offline = false;
  #details = new Map<number, Promise<Film>>();
  #observer: IntersectionObserver;
  #previewTimer: ReturnType<typeof setTimeout>;
  #previewDay: HTMLElement | null = null;
  #heading: SectionHeading;

  #path(patch: Partial<CalendarState>) { return calendarPath({ ...this.#state, ...patch }); }

  context() {
    const { month, view, region } = this.#state;
    const offsets = month === todayInMoscow().slice(0, 7) ? [0, 1, 2] : [-1, 0, 1];
    const months = offsets.map((offset) => shiftMonth(month, offset)).filter(validMonth);
    return {
      month, view, world: region === 'world', member: !!store.get('user'),
      mobileTitle: view === 'list' ? 'Скоро в кино' : monthTitle(month, true),
      months: months.map((m) => ({ label: monthTitle(m), full: monthTitle(m, true), href: this.#path({ month: m }), active: m === month })),
      views: (['calendar', 'list'] as const).map((v) => ({ label: v === 'calendar' ? 'Календарь' : 'Список', active: v === view, href: this.#path({ view: v }) })),
    };
  }

  reuse(props) {
    if (store.get('user')?.id !== this.#owner) return false;
    const old = this.#state;
    this.props = props;
    this.#state = calendarState(props.query);
    const { month, view, region } = this.#state;
    if (old.month === month && old.view === view && old.region === region) return true;
    this.#dialog.close();
    this.#openDay = ''; this.#inbox = false;
    this.#hidePreview();
    this.element.dataset.view = view;
    const state = this.context();
    document.title = 'Скоро в кино · ' + monthTitle(month, true) + ' | Frame';
    this.find('.releases__mobile-title').textContent = state.mobileTitle;
    this.find<HTMLInputElement>('[data-month]').value = month;
    this.find<HTMLSelectElement>('[data-region]').value = region;
    const monthNav = this.find('.releases__months');
    const links = this.findAll<HTMLAnchorElement>('.releases__months a');
    state.months.forEach((item, index) => {
      const link = links[index] || monthNav.appendChild(document.createElement('a'));
      link.className = 'button release-pill';
      link.dataset.link = '';
      link.href = item.href;
      link.title = item.full;
      link.textContent = item.label;
      link.classList.toggle('button--secondary', !item.active);
      if (item.active) link.setAttribute('aria-current', 'date');
      else link.removeAttribute('aria-current');
    });
    links.slice(state.months.length).forEach(link => link.remove());
    this.findAll<HTMLAnchorElement>('.releases__views a').forEach((link, index) => {
      const { href, active } = state.views[index];
      link.href = href;
      link.classList.toggle('button--secondary', !active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    for (const link of this.findAll<HTMLAnchorElement>('[data-hero] a[href^="/film/"]')) {
      link.href = releaseFilmPath(Number(new URL(link.href).pathname.split('/').pop()), this.#state);
    }
    if (region !== old.region) this.#loadFeatured();
    if (month !== old.month || region !== old.region) this.#requestMonth();
    else this.#drawMonth();
    return true;
  }

  #requestMonth() {
    this.#monthRequest?.abort();
    this.#monthRequest = new AbortController();
    this.#loadMonth(this.#monthRequest.signal);
  }

  #loadFeatured() {
    this.#featuredRequest?.abort(); this.#featuredRequest = new AbortController();
    const { signal } = this.#featuredRequest;
    this.#slide = 0; this.#featuredLoading = true; this.#heroKey = '';
    this.#drawHero();
    featuredReleases(this.#state.region, signal).then(items => {
      if (!signal.aborted) { this.#featuredLoading = false; this.#featured = items; this.#drawHero(); }
    }).catch(() => { if (!signal.aborted) { this.#featuredLoading = false; this.#featured = []; this.#drawHero(); } });
  }

  onRender() {
    document.title = 'Скоро в кино · ' + monthTitle(this.#state.month, true) + ' | Frame';
    this.#controller = new AbortController();
    const { signal } = this.#controller;
    this.watch(() => this.#controller.abort());
    this.#observer = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) {
        this.#observer.unobserve(entry.target);
        this.#describe(entry.target as HTMLElement, signal);
      }
    });
    this.watch(() => this.#observer.disconnect());
    this.#heading = this.insert('heading', new SectionHeading({ level: 1, title: 'Скоро в кино' }));
    this.#dialog = this.find('dialog');
    this.on('change', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.hasAttribute('data-month') && validMonth(el.value)) this.props.navigate(this.#path({ month: el.value }));
      if (el.hasAttribute('data-region')) this.props.navigate(this.#path({ region: el.value === 'world' ? 'world' : 'russia' }));
    });
    this.delegate('click', '[data-pick]', () => {
      const input = this.find<HTMLInputElement>('[data-month]');
      input.focus();
      try { input.showPicker(); } catch { /* The focused control also supports keyboard entry. */ }
    });
    this.delegate('click', '[data-day]', (_, button) => this.#showDay(button));
    this.#bindPreview();
    this.delegate('click', '[data-close]', () => this.#dialog.close());
    this.on('close', () => { this.#inbox = false; this.#openDay = ''; }, this.#dialog);
    this.on('click', (e) => { if (e.target === this.#dialog) {
      const box = this.#dialog.getBoundingClientRect();
      if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) this.#dialog.close();
    } }, this.#dialog);
    this.delegate('click', '[data-remind]', (_, button) => this.#toggle(Number(button.dataset.remind)));
    this.delegate('click', '[data-reminders]', () => this.#showInbox());
    this.delegate('click', '[data-slide], [data-step]', (_, button) => {
      const index = button.hasAttribute('data-slide') ? Number(button.dataset.slide)
        : (this.#slide + Number(button.dataset.step) + this.#featured.length) % this.#featured.length;
      this.#scrollHero(index, !reducedMotion());
    });
    this.on('keydown', event => {
      if (!(event.target as Element).matches('[data-hero-track]')) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      this.#scrollHero(Math.min(this.#featured.length - 1, Math.max(0, this.#slide + (event.key === 'ArrowRight' ? 1 : -1))), !reducedMotion());
    });
    this.delegate('click', '[data-retry]', () => this.#requestMonth());
    this.watch(store.watch('user', () => this.props.navigate(calendarPath(this.#state), { replace: true })));
    this.watch(() => { this.#monthRequest?.abort(); this.#featuredRequest?.abort(); });
    this.#requestMonth();
    this.#loadFeatured();
    if (store.get('user')) {
      this.#pushSetup = prepareReleasePush(signal).catch(() => null);
      this.#loadSubscriptions(signal);
    } else {
      this.#subscriptionStatus = 'ready';
    }
  }

  /** Loads the selected month and region, restoring their saved calendar when offline. */
  async #loadMonth(signal: AbortSignal) {
    this.#failed = false;
    this.#offline = false;
    this.#items = null;
    const host = this.find('[data-content]');
    host.setAttribute('aria-busy', 'true');
    host.innerHTML = skeletonMarkup({ variant: this.#state.view === 'list' ? 'releases' : 'calendar', count: this.#state.view === 'list' ? 3 : monthDays(this.#state.month).length, label: 'Загружаем календарь…' });
    try {
      const { items, offline } = await monthReleases(this.#state, signal);
      if (signal.aborted) return;
      this.#items = items;
      this.#offline = offline;
    } catch { if (signal.aborted) return; this.#failed = true; }
    host.setAttribute('aria-busy', 'false');
    this.#drawMonth();
    this.#drawHero();
  }

  async #loadSubscriptions(signal: AbortSignal) {
    try {
      const subscriptions = await releaseSubscriptions(signal);
      if (signal.aborted) return;
      this.#subscriptions = subscriptions;
      this.#subscriptionStatus = 'ready';
    } catch { if (signal.aborted) return; this.#subscriptionStatus = 'error'; }
    this.#refreshCards();
  }

  #card(r: Release, region = this.#state.region) {
    const film = r.film;
    const subscribed = this.#subscriptions.some((s) => s.id === r.id);
    const dateText = r.date ? (region === 'world' ? 'В мире с ' : 'В кино с ') + dayLabel(r.date) : '';
    return {
      id: r.id, title: film.title, poster: film.poster, description: film.description, dateText,
      href: releaseFilmPath(r.id, this.#state),
      meta: [film.year, film.genres.join(', '), film.duration && film.duration + ' мин', film.ageLimit != null && film.ageLimit + '+'].filter(Boolean).join(' · '),
      canToggle: subscribed || (!!r.russianDate && r.russianDate >= todayInMoscow()),
      subscribed, action: subscribed ? 'Отменить напоминание' : 'Напомнить о премьере',
      pending: this.#pending.has(r.id) || this.#subscriptionStatus === 'loading',
    };
  }

  #drawMonth() {
    if (this.#items === null && !this.#failed) return;
    const { month, view } = this.#state;
    const byDate = new Map<string, Release[]>();
    for (const r of this.#items || []) {
      if (!byDate.has(r.date)) byDate.set(r.date, []);
      byDate.get(r.date).push(r);
    }
    const data = {
      error: this.#failed, offline: this.#offline, empty: !this.#items?.length, emptyTitle: emptyMonthTitle(month), weekdays,
      list: view === 'list', monthTitle: monthTitle(month, true),
      groups: view === 'list' && [...byDate].map(([date, items]) => ({
        label: dayLabel(date), weekday: dateLabel(date, { weekday: 'long' }), items: items.map((r) => this.#card(r)),
      })),
      days: view === 'calendar' && monthDays(month).map((day) => {
        const items = byDate.get(day.iso) || [];
        return { ...day, count: items.length, more: Math.max(0, items.length - 1), id: items[0]?.id,
          poster: items[0]?.film.poster, title: items[0]?.film.title,
          label: dayLabel(day.iso) + ' · ' + items.map((r) => r.film.title).join(', ') };
      }),
    };
    this.element.dataset.populated = String(!!this.#items?.length);
    this.find('[data-content]').innerHTML = body(data);
    this.#observeDescriptions();
  }

  #drawHero() {
    if (this.#featuredLoading) {
      this.find('[data-hero]').innerHTML = skeletonMarkup({ variant: 'hero', label: 'Загружаем ближайшие премьеры…' });
      return;
    }
    const slides = this.#items && (this.#items.length || this.#state.month === todayInMoscow().slice(0, 7)) ? this.#featured : [];
    const title = slides.length || this.#items?.length ? 'Календарь релизов' : 'Скоро в кино';
    if (this.#heading.props.title !== title) this.#heading.update({ title });
    this.element.dataset.featured = String(!!slides.length);
    const key = JSON.stringify(slides.map(slide => slide.id));
    if (key === this.#heroKey) return;
    this.#heroKey = key;
    this.find('[data-hero]').innerHTML = slides.length ? hero({
      multiple: slides.length > 1, position: this.#slide + 1, total: slides.length,
      slides: slides.map((r, index) => ({ ...this.#card(r), index, position: index + 1, active: index === this.#slide })),
    }) : '';
    const track = this.find<HTMLElement>('[data-hero-track]');
    if (track) {
      this.#scrollHero(this.#slide, false);
      track.addEventListener('scroll', () => {
        const cards = Array.from(track.children) as HTMLElement[];
        const nearest = cards.reduce((best, card) =>
          Math.abs(card.offsetLeft - cards[0].offsetLeft - track.scrollLeft) <
          Math.abs(best.offsetLeft - cards[0].offsetLeft - track.scrollLeft) ? card : best);
        this.#slide = Number(nearest.dataset.heroSlide);
        this.findAll<HTMLElement>('[data-slide]').forEach(button =>
          button.setAttribute('aria-pressed', String(Number(button.dataset.slide) === this.#slide)));
        const position = this.find('[data-hero-position]');
        if (position) position.textContent = String(this.#slide + 1);
      }, { passive: true });
    }
    this.#observeDescriptions();
  }

  #scrollHero(index: number, animate: boolean) {
    const track = this.find<HTMLElement>('[data-hero-track]');
    const slide = track?.children[index] as HTMLElement;
    if (!slide) return;
    track.scrollTo({ left: slide.offsetLeft - (track.firstElementChild as HTMLElement).offsetLeft,
      behavior: animate ? 'smooth' : 'instant' });
  }

  #observeDescriptions() {
    this.findAll<HTMLElement>('[data-description]').forEach((node) => {
      if (!node.textContent.trim() && !node.dataset.descriptionPending) {
        node.dataset.descriptionPending = 'true';
        node.setAttribute('aria-busy', 'true');
        node.innerHTML = skeletonMarkup({ variant: 'lines', decorative: true });
        this.#observer.observe(node);
      }
    });
  }

  async #describe(node: HTMLElement, signal: AbortSignal) {
    const id = Number(node.dataset.description);
    if (!this.#details.has(id)) this.#details.set(id, getFilm(id, { signal }).catch(() => null));
    const film = await this.#details.get(id);
    if (!signal.aborted && node.isConnected) {
      node.textContent = film?.description || '';
      node.setAttribute('aria-busy', 'false');
    }
  }

  #showDay(button: HTMLElement) {
    this.#hidePreview();
    this.#inbox = false;
    this.#openDay = button.dataset.day;
    this.find('#release-dialog-title').textContent = dayLabel(this.#openDay);
    this.#dialog.dataset.kind = 'day';
    this.#drawDialog();
    this.#dialog.showModal();
    if (!matchMedia('(max-width:760px)').matches) {
      const box = button.getBoundingClientRect();
      const { width, height } = this.#dialog.getBoundingClientRect();
      this.#dialog.style.setProperty('--day-left', Math.max(12, Math.min(innerWidth - width - 12, box.left + box.width / 2 - width / 2)) + 'px');
      this.#dialog.style.setProperty('--day-top', Math.max(12, Math.min(innerHeight - height - 12, box.top > height + 12 ? box.top - height - 6 : box.bottom + 6)) + 'px');
    }
  }

  #bindPreview() {
    const desktop = matchMedia('(min-width:761px) and (hover:hover)');
    const enter = (event: PointerEvent) => {
      const target = event.target as Element;
      const button = target.closest<HTMLElement>('[data-day]');
      if (!desktop.matches || this.#dialog.open) return;
      if (target.closest('[data-preview]')) { clearTimeout(this.#previewTimer); return; }
      if (!button || this.#previewDay === button) return;
      clearTimeout(this.#previewTimer);
      this.#previewDay = button;
      this.#previewTimer = setTimeout(() => {
        const release = this.#items?.find((r) => r.date === button.dataset.day);
        if (!release || !button.isConnected) return;
        const preview = this.find('[data-preview]');
        preview.innerHTML = dialogBody({ items: [this.#card(release)] });
        preview.hidden = false;
        const box = button.getBoundingClientRect();
        const panel = preview.getBoundingClientRect();
        preview.style.left = Math.max(10, Math.min(innerWidth - panel.width - 10, box.left + (box.width - panel.width) / 2)) + 'px';
        preview.style.top = Math.max(10, Math.min(innerHeight - panel.height - 10, box.top >= panel.height + 12 ? box.top - panel.height - 4 : box.bottom + 4)) + 'px';
        this.#observeDescriptions();
      }, 200);
    };
    this.on('pointerover', enter);
    this.on('pointermove', enter);
    this.on('pointerout', (event) => {
      if (!(event.target as Element).closest('[data-day], [data-preview]')) return;
      if (event.relatedTarget instanceof Element && event.relatedTarget.closest('[data-preview], [data-day]')) return;
      clearTimeout(this.#previewTimer);
      this.#previewDay = null;
      this.#previewTimer = setTimeout(() => this.#hidePreview(), 180);
    });
    this.on('scroll', () => {
      if (!this.#previewDay?.matches(':hover') && !this.find('[data-preview]').matches(':hover')) this.#hidePreview();
    }, window);
    this.on('resize', () => this.#hidePreview(), window);
    this.on('keydown', (event) => { if (event.key === 'Escape') this.#hidePreview(); }, document);
    this.watch(() => clearTimeout(this.#previewTimer));
  }

  #hidePreview() {
    clearTimeout(this.#previewTimer);
    this.#previewDay = null;
    this.find('[data-preview]').hidden = true;
  }

  async #showInbox() {
    this.#inbox = true;
    this.#inboxLoading = true;
    this.#openDay = '';
    this.#dialog.dataset.kind = 'inbox';
    this.find('#release-dialog-title').textContent = 'Мои напоминания';
    this.find('[data-dialog-body]').innerHTML = skeletonMarkup({ variant: 'releases', count: 2, label: 'Загружаем напоминания…' });
    if (!this.#dialog.open) this.#dialog.showModal();
    const { signal } = this.#controller;
    const visit = ++this.#inboxRequest;
    try {
      const [subscriptions, notices] = await Promise.all([releaseSubscriptions(signal), releaseNotices(signal)]);
      if (signal.aborted || !this.#inbox || visit !== this.#inboxRequest) return;
      this.#inboxLoading = false;
      this.#subscriptions = subscriptions;
      this.#subscriptionStatus = 'ready';
      this.#notices = notices;
      this.#refreshCards();
    } catch {
      if (!signal.aborted && this.#inbox && visit === this.#inboxRequest) {
        this.#inboxLoading = false;
        this.find('[data-dialog-body]').innerHTML = dialogBody({ error: true });
      }
    }
  }

  #drawDialog() {
    if (!this.#openDay && !this.#inbox) return;
    if (this.#inbox && this.#inboxLoading) return;
    const rows = this.#inbox ? this.#subscriptions : this.#items.filter((r) => r.date === this.#openDay);
    this.find('[data-dialog-body]').innerHTML = dialogBody({ inbox: this.#inbox, items: rows.map((r) => this.#card(r, this.#inbox ? 'russia' : this.#state.region)),
      notices: this.#notices.map((n) => ({ ...n, href: n.film_id && releaseFilmPath(n.film_id, this.#state) })) });
    this.#observeDescriptions();
  }

  #refreshCards(changedId?: number) {
    const rows = new Map([...this.#subscriptions, ...this.#featured, ...(this.#items || [])].map(item => [item.id, item]));
    const selector = changedId === undefined ? '[data-remind]' : '[data-remind="' + changedId + '"]';
    for (const button of this.findAll<HTMLButtonElement>(selector)) {
      const release = rows.get(Number(button.dataset.remind));
      if (!release) continue;
      const card = this.#card(release);
      button.hidden = !card.canToggle;
      button.disabled = card.pending;
      button.setAttribute('aria-pressed', String(card.subscribed));
      button.title = card.action; button.setAttribute('aria-label', card.action + ' · ' + card.title);
      button.querySelector('.release-reminder__text').textContent = card.action;
    }
    if (this.#inbox) this.#drawDialog();
  }

  async #enablePush(signal: AbortSignal) {
    const enable = await this.#pushSetup;
    if (signal.aborted || this.#pushRequested || !enable || Notification.permission === 'denied') return;

    try {
      this.#pushRequested = true;
      await enable();
    } catch {
      if (signal.aborted || Notification.permission !== 'granted') return;
      this.#pushRequested = false;
      notify('Не удалось включить уведомления в браузере.', { type: 'error' });
    }
  }

  async #toggle(id: number) {
    if (!store.get('user')) { notify('Войдите, чтобы включить напоминание.', { action: { label: 'Войти', href: loginPathHere() } }); return; }
    if (this.#pending.has(id)) return;
    if (this.#subscriptionStatus === 'error') {
      await this.#loadSubscriptions(this.#controller.signal);
      if (this.#controller.signal.aborted) return;
      if (this.#subscriptionStatus === 'error') {
        notify('Не удалось загрузить ваши подписки. Попробуйте ещё раз.', { type: 'error' });
        return;
      }
    }
    if (this.#pending.has(id)) return;
    const rows = [...this.#subscriptions, ...(this.#items || []), ...this.#featured];
    const release = rows.find((r) => r.id === id);
    if (!release) return;
    const subscribe = !this.#subscriptions.some((r) => r.id === id);
    const { signal } = this.#controller;
    this.#pending.add(id);
    this.findAll<HTMLButtonElement>('[data-remind="' + id + '"]').forEach((el) => { el.disabled = true; });
    try {
      if (subscribe) void this.#enablePush(signal);
      await changeReminder(id, subscribe);
      if (signal.aborted) return;
      this.#subscriptions = this.#subscriptions.filter((r) => r.id !== id);
      if (subscribe) this.#subscriptions.push({ ...release, date: release.russianDate });
      notify(subscribe ? 'Напомним на сайте в день российской премьеры, ' + dayLabel(release.russianDate) + '.' : 'Напоминание отменено.', { type: 'success' });
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) notify('Войдите, чтобы управлять напоминаниями.', { action: { label: 'Войти', href: loginPathHere() } });
      else if (error instanceof ApiError && error.status === 409) notify('Дата российской премьеры изменилась. Обновите календарь.', { type: 'error' });
      else notify('Не удалось сохранить напоминание. Попробуйте ещё раз.', { type: 'error' });
    } finally {
      this.#pending.delete(id);
      if (!signal.aborted) this.#refreshCards(id);
    }
  }
}
