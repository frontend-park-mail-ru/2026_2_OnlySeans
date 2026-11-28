import templateSource from './UpcomingPage.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';
import { EmptyState } from '../../components/empty-state/EmptyState.js';
import './upcoming-page.css';
import { SectionHeading } from '../../components/section-heading/SectionHeading.js';
import { getReleases, type ReleaseRegion } from '../../api/releases.js';
import { calendarMonth } from '../../services/release-calendar.js';
import type { PageProps } from '../../app/router.js';

const template = await loadAssets({ template: templateSource });
const dayLabel = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });

export class UpcomingPage extends Component<PageProps> {
  static template = template;

  #phase: 'loading' | 'ready' | 'error' = 'loading';
  #releases: Awaited<ReturnType<typeof getReleases>> = [];

  get #view() {
    return this.props.query.get('view') === 'list' ? 'list' : 'calendar';
  }

  get #region(): ReleaseRegion {
    return this.props.query.get('region') === 'russia' ? 'russia' : 'world';
  }

  #href(month: string, view = this.#view, region = this.#region, date?: string) {
    const query = new URLSearchParams({ month, view, region });
    if (date) query.set('date', date);
    return `/upcoming?${query}`;
  }

  context() {
    const month = calendarMonth(this.props.query.get('month'));
    const date = this.props.query.get('date');
    const selected = month.days.find((day) => day.current && day.date === date)?.date;
    const days = month.days.map((day) => ({
      ...day,
      label: dayLabel.format(new Date(`${day.date}T12:00:00`)),
      selectable: day.date >= '1900-01-01' && day.date <= '2099-12-31',
      selected: day.date === selected,
      releases: this.#releases.filter((release) => release.date === day.date),
    }));
    return {
      ...month,
      loading: this.#phase === 'loading',
      weeks: Array.from({ length: days.length / 7 }, (_, week) => days.slice(week * 7, week * 7 + 7)),
      groups: days.filter((day) => day.current && day.releases.length),
      list: this.#view === 'list',
      regionLabel: this.#region === 'russia' ? 'в России' : 'в мире',
      regions: [
        {
          label: 'В мире',
          href: this.#href(month.key, this.#view, 'world', selected),
          current: this.#region === 'world' ? 'page' : 'false',
        },
        {
          label: 'В России',
          href: this.#href(month.key, this.#view, 'russia', selected),
          current: this.#region === 'russia' ? 'page' : 'false',
        },
      ],
      previousHref: this.#href(month.previous),
      nextHref: this.#href(month.next),
      previous: month.key > '1900-01',
      next: month.key < '2099-12',
      views: (['calendar', 'list'] as const).map((view) => ({
        label: view === 'calendar' ? 'Календарь' : 'Список',
        href: this.#href(month.key, view, this.#region, selected),
        current: view === this.#view ? 'page' : 'false',
      })),
      weekdays: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'],
    };
  }

  onRender() {
    document.title = 'Скоро в кино | Frame';
    this.insert('heading', new SectionHeading({ title: 'Календарь релизов', level: 1 }));
    const input = this.find<HTMLInputElement>('[name=month]');
    input.value = calendarMonth(this.props.query.get('month')).key;
    this.on(
      'change',
      () => {
        const valid = /^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(input.value);
        this.find('[data-month-error]').textContent = valid
          ? ''
          : 'Выберите месяц с января 1900 по декабрь 2099';
        input.setAttribute('aria-invalid', String(!valid));
        if (valid) this.props.navigate(this.#href(input.value));
      },
      input,
    );
    this.delegate('click', '[data-release-date]', (event, target) => {
      if (!(event instanceof MouseEvent) || event.button !== 0 ||
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      this.#selectDate(target.dataset.releaseDate!, input.value);
    });
    if (this.#phase === 'loading') {
      const controller = new AbortController();
      this.watch(() => controller.abort());
      void this.#load(controller.signal);
      return;
    }
    if (this.#phase === 'error') {
      this.insert('state', new EmptyState({
        variant: 'error',
        level: 2,
        title: 'Не удалось загрузить премьеры',
        text: 'Проверьте соединение и повторите попытку.',
        button: 'Повторить',
        onRetry: () => {
          this.#phase = 'loading';
          this.update();
        },
      }));
      return;
    }
    if (!this.#releases.length) {
      this.insert('state', new EmptyState({
        variant: 'upcoming',
        level: 2,
        title: 'В этом месяце премьер нет',
        text: 'Выберите другой месяц или регион.',
        href: '/films',
        linkText: 'Перейти к фильмам',
      }));
    }
  }

  /** Запоминает день до перехода по ссылке на фильм, не загружая тот же месяц повторно. */
  #selectDate(date: string, currentMonth: string) {
    const month = date.slice(0, 7);
    const href = this.#href(month, this.#view, this.#region, date);
    if (month !== currentMonth) {
      this.props.navigate(href);
      return;
    }
    if (location.pathname + location.search === href) return;
    history.replaceState(history.state, '', href);
    this.props.query = new URLSearchParams(location.search);
    for (const button of this.findAll<HTMLButtonElement>('button[data-release-date]')) {
      button.setAttribute('aria-pressed', String(button.dataset.releaseDate === date));
    }
    for (const link of this.findAll<HTMLAnchorElement>('[data-keep-date]')) {
      const url = new URL(link.href);
      url.searchParams.set('date', date);
      link.href = url.href;
    }
  }

  async #load(signal: AbortSignal) {
    const month = calendarMonth(this.props.query.get('month'));
    try {
      const releases = await getReleases(`${month.key}-01`, `${month.next}-01`, this.#region, {
        signal,
      });
      if (signal.aborted) return;
      this.#releases = releases;
      this.#phase = 'ready';
    } catch {
      if (signal.aborted) return;
      this.#releases = [];
      this.#phase = 'error';
    }
    if (!signal.aborted) this.update();
  }
}
