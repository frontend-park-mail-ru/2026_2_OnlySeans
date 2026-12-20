import '../../components/button/button.css';
import './discussions.css';
import { SectionHeading } from '../../components/section-heading/SectionHeading.js';
import { loadMessageMedia, renderMedia } from './media.js';
import source from './Discussions.hbs';
import { loadAssets } from '../../core/assets.js';
import { Component } from '../../core/component.js';
import { store } from '../../core/store.js';
import { isPhoto, photoTypes } from '../../services/discussion-media.js';
import { loginPathHere } from '../../services/auth-return.js';
import { filmSearchPage } from '../../api/search.js';
import {
  createThread, DiscussionError, emojis, listThreads, reply, toggleLike, toggleReaction, watchDiscussions,
  type DiscussionFilm, type Message, type Reactor,
} from '../../services/discussions.js';

const template = await loadAssets({ template: source });
const clock = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });
const calendar = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });

function presentMessages(messages: Message[], reactors: Record<string, Reactor> = {}) {
  const user = store.get('user');
  const userId = user?.id;
  const authors = new Map(messages.map(message => [message.userId, message.author]));
  function profile(id: string): Reactor {
    const saved = reactors[id];
    if (user && String(user.id) === id) {
      return { name: user.username, avatar: store.get('avatarUrl') || saved?.avatar };
    }
    return saved ?? { name: authors.get(id) || '?', avatar: '' };
  }
  const currentYear = new Date().getFullYear();
  let previousDay = '';
  return messages.map((message, index) => {
    const date = new Date(message.created);
    const day = date.toDateString();
    const year = date.getFullYear() === currentYear ? '' : ' ' + date.getFullYear();
    const dayLabel = day === previousDay ? '' : calendar.format(date) + year;
    previousDay = day;
    const reactions = emojis.map(emoji => {
      const users = message.reactions?.[emoji] ?? [];
      return {
        emoji, count: users.length, active: userId != null && users.includes(String(userId)),
        people: users.slice(0, 3).map(profile),
        more: Math.max(0, users.length - 3),
      };
    });
    const own = userId != null && message.userId === String(userId);
    return {
      ...message, index, dayLabel, time: clock.format(date), own,
      avatar: own ? store.get('avatarUrl') : message.avatar || reactors[message.userId]?.avatar,
      quote: messages[message.quoteIndex], reactions,
      selected: reactions.filter(reaction => reaction.count > 0),
    };
  });
}

export class Discussions extends Component {
  static template = template;

  #newest = false;
  #creating = false;
  #activeId: string = this.props.threadId || '';
  #scrollOnLoad = Boolean(this.#activeId);
  #selected: DiscussionFilm;
  #saving = false;
  #files: File[] = [];
  #quoteIndex?: number;

  context() {
    const film: DiscussionFilm = this.props.film;
    const base = {
      film, photoTypes: photoTypes.join(','), newest: this.#newest, creating: this.#creating,
      member: Boolean(store.get('user')), loginHref: loginPathHere(),
    };
    if (this.#creating) return base;
    try {
      const threads = listThreads(film?.id, this.#newest);
      const active = threads.find(thread => thread.id === this.#activeId);
      if (!active) return { ...base, threads };
      const messages = presentMessages(active.messages, active.reactors);
      return { ...base, chat: { ...active, messages }, quote: messages[this.#quoteIndex] };
    } catch {
      return { ...base, threads: [], error: 'Не удалось прочитать обсуждения в этом браузере.' };
    }
  }

  onRender() {
    this.insert('heading', new SectionHeading({
      title: this.props.film ? 'Обсуждения фильма' : 'Обсуждения',
      level: this.props.film ? 2 : 1,
    }));
    this.watch(watchDiscussions(() => this.#refresh()));
    const user = store.get('user');
    this.watch(store.watch('user', next => {
      if (next?.id === user?.id) return;
      this.#creating = false;
      this.#files = [];
      this.#quoteIndex = undefined;
      this.update();
    }));
    for (const container of this.findAll('[data-media]')) this.watch(loadMessageMedia(container));
    if (this.find('[data-files]')) this.#setupFiles();
    const log = this.find('[role="log"]');
    if (user && log) {
      this.watch(store.watch('avatarUrl', () => this.#refresh()));
      this.#setupGestures();
    }
    if (log && this.#scrollOnLoad) {
      this.#scrollOnLoad = false;
      const frame = requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
      this.watch(() => cancelAnimationFrame(frame));
    }
    this.delegate('change', 'select', (_, select) => {
      this.#newest = (select as HTMLSelectElement).value === 'new';
      this.update();
      this.find('select').focus();
    });
    this.delegate('click', '[data-create]', () => {
      this.#creating = true;
      this.#selected = this.props.film;
      this.update();
      this.find('input:not([type=file])').focus();
    });
    this.delegate('click', '[data-back]', () => {
      if (this.props.threadId) return this.props.navigate('/discussions', { replace: true });
      this.#creating = false;
      this.#activeId = '';
      this.#files = [];
      this.#quoteIndex = undefined;
      this.update();
      this.find('[data-create], [data-open], select')?.focus();
    });
    this.delegate('click', '[data-open]', (_, button) => this.#open(button.dataset.open));
    this.delegate('click', '[data-like]', (_, button) => {
      void this.#save(async () => {
        await toggleLike(button.dataset.like);
        if (!this.element) return;
        this.#refresh();
        const likes = this.findAll('[data-like]');
        const updated = likes.find(item => item.dataset.like === button.dataset.like);
        updated?.focus({ preventScroll: true });
      });
    });
    this.delegate('click', '[data-quote]', (_, button) => {
      this.#quote(button.dataset.quote === '' ? undefined : Number(button.dataset.quote));
    });
    this.delegate('click', '[data-reaction]', (_, button) => {
      const index = Number(button.closest<HTMLElement>('[data-index]').dataset.index);
      const id = this.#activeId;
      void this.#save(async () => {
        await toggleReaction(id, index, button.dataset.reaction);
        if (this.element && this.#activeId === id) this.#refresh();
      });
    });
    this.delegate('submit', 'form', (event, form) => {
      event.preventDefault();
      this.#submit(form as HTMLFormElement);
    });
    this.delegate('keydown', '[data-reply] textarea', event => {
      const key = event as KeyboardEvent;
      if (key.key !== 'Enter' || key.shiftKey || key.isComposing) return;
      key.preventDefault();
      this.find<HTMLFormElement>('[data-reply]').requestSubmit();
    });
    if (this.#creating && !this.props.film) this.#setupSearch();
  }

  #setupFiles() {
    const input = this.find<HTMLInputElement>('[data-files]');
    const preview = this.find('[data-preview]');
    let clear = renderMedia(preview, this.#files, true);
    this.watch(() => clear());
    const refresh = () => {
      clear();
      clear = renderMedia(preview, this.#files, true);
      this.#error('');
    };
    this.delegate('click', '[data-attach]', () => input.click());
    this.on('change', () => {
      const files = Array.from(input.files);
      input.value = '';
      if (!files.every(isPhoto)) return this.#error('Можно прикреплять только фотографии.');
      this.#files = [...this.#files, ...files];
      refresh();
    }, input);
    this.delegate('click', '[data-remove-file]', (_, button) => {
      this.#files = this.#files.filter((_, index) => index !== Number(button.dataset.removeFile));
      refresh();
    });
  }

  #quote(index?: number) {
    this.#quoteIndex = index;
    this.#refresh();
    this.find('textarea').focus();
  }

  #setupGestures() {
    const controls = 'button, a, [data-media], .discussions__picker, .discussions__reactions';
    this.delegate('dblclick', '[data-row]', (event, row) => {
      if (!(event.target instanceof Element) || event.target.closest(controls)) return;
      this.#quote(Number(row.dataset.row));
    });

    let hoverTimer: number;
    for (const message of this.findAll('[data-index]')) {
      this.on('pointerenter', event => {
        if (event.pointerType !== 'mouse') return;
        clearTimeout(hoverTimer);
        hoverTimer = window.setTimeout(() => message.setAttribute('data-picker', ''), 1000);
      }, message);
      this.on('pointerleave', event => {
        if (event.pointerType !== 'mouse') return;
        clearTimeout(hoverTimer);
        message.removeAttribute('data-picker');
      }, message);
    }
    this.watch(() => clearTimeout(hoverTimer));

    let previousTap: { time: number; x: number; y: number; row: HTMLElement };
    let drag: { id: number; x: number; y: number; row: HTMLElement; bubble: boolean };
    const reset = () => {
      drag?.row.style.removeProperty('transform');
      drag = undefined;
    };
    this.on('pointerdown', event => {
      if (!(event.target instanceof Element)) return;
      const area = event.target.closest<HTMLElement>('[data-row]');
      const row = area?.querySelector<HTMLElement>('[data-index]');
      for (const opened of this.findAll('[data-picker]')) {
        if (opened !== row && !opened.contains(event.target)) opened.removeAttribute('data-picker');
      }
      if (!row || event.pointerType === 'mouse' || !event.isPrimary || event.target.closest(controls)) return;
      area.setPointerCapture(event.pointerId);
      drag = {
        id: event.pointerId, x: event.clientX, y: event.clientY, row,
        bubble: Boolean(event.target.closest('.discussions__bubble')),
      };
    });
    this.on('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      const distance = drag.x - event.clientX;
      if (Math.abs(drag.y - event.clientY) > Math.abs(distance) + 10) return reset();
      if (distance > 0) drag.row.style.transform = 'translateX(-' + Math.min(distance, 64) + 'px)';
    });
    this.on('pointercancel', reset);
    this.on('pointerup', event => {
      if (drag?.id !== event.pointerId) return;
      const { x, y, row, bubble } = drag;
      reset();
      const distance = x - event.clientX;
      const vertical = Math.abs(y - event.clientY);
      if (distance >= 48 && distance > vertical * 1.5) return this.#quote(Number(row.dataset.index));
      if (Math.abs(distance) >= 8 || vertical >= 8) return;
      if (previousTap?.row === row && event.timeStamp - previousTap.time < 400 &&
          Math.hypot(x - previousTap.x, y - previousTap.y) < 32) {
        this.#quote(Number(row.dataset.index));
        return;
      }
      previousTap = { time: event.timeStamp, x, y, row };
      if (bubble) row.toggleAttribute('data-picker');
    });
  }

  #submit(form: HTMLFormElement) {
    const data = new FormData(form);
    const message = String(data.get('message')).trim();
    const topic = String(data.get('topic') || '').trim();
    if (this.#creating && !this.#selected) return this.#error('Выберите фильм из списка.');
    if (this.#creating && !topic) return this.#error('Введите тему обсуждения.');
    if (!message && !this.#files.length) return this.#error('Напишите сообщение или прикрепите фото.');
    if (this.find('[data-preview] [data-invalid]')) return this.#error('Уберите фотографии, которые не удалось открыть.');

    void this.#save(async () => {
      if (this.#creating) {
        const id = await createThread(this.#selected, topic, message, this.#files);
        if (form.isConnected) this.#open(id);
        return;
      }

      const id = this.#activeId;
      await reply(id, message, this.#quoteIndex, this.#files);
      if (this.#activeId === id) this.#open(id);
    });
  }

  #error(message: string) {
    this.find('[role="alert"]').textContent = message;
  }

  async #save(action: () => Promise<void>) {
    if (this.#saving) return;
    this.#saving = true;
    try {
      await action();
    } catch (error) {
      if (!this.element) return;
      this.#error(error instanceof DiscussionError
        ? error.message
        : 'Не удалось сохранить изменения. Проверьте доступ к хранилищу браузера.');
    } finally {
      this.#saving = false;
    }
  }

  #open(id: string) {
    if (!this.element) return;
    this.#creating = false;
    this.#activeId = id;
    this.#files = [];
    this.#quoteIndex = undefined;
    this.update();
    const log = this.find('[role="log"]');
    if (log) log.scrollTop = log.scrollHeight;
    this.find('textarea')?.focus();
  }

  #refresh() {
    if (this.#creating) return;
    const draft = this.find<HTMLTextAreaElement>('textarea');
    const focused = draft && draft === document.activeElement;
    const log = this.find('[role="log"]');
    const atBottom = log && log.scrollHeight - log.clientHeight - log.scrollTop < 10;
    this.update();
    const next = this.find<HTMLTextAreaElement>('textarea');
    const updated = this.find('[role="log"]');
    if (updated && log) updated.scrollTop = atBottom ? updated.scrollHeight : log.scrollTop;
    if (!draft || !next) return;
    next.value = draft.value;
    if (focused) {
      next.focus({ preventScroll: true });
      next.setSelectionRange(draft.selectionStart, draft.selectionEnd);
    }
  }

  #setupSearch() {
    const input = this.find<HTMLInputElement>('[data-search]');
    const results = this.find('[data-results]');
    let timer: number;
    let request: AbortController;
    const cancel = () => {
      clearTimeout(timer);
      request?.abort();
    };
    this.watch(cancel);
    this.on('input', () => {
      cancel();
      this.#selected = undefined;
      const q = input.value.trim();
      results.textContent = q.length < 2 ? 'Введите хотя бы два символа' : 'Ищем…';
      if (q.length < 2) return;
      request = new AbortController();
      const { signal } = request;
      timer = window.setTimeout(async () => {
        try {
          const { items } = await filmSearchPage(new URLSearchParams({ q }), 0, 20, signal);
          if (signal.aborted) return;
          results.textContent = items.length ? '' : 'Ничего не найдено';
          for (const film of items) {
            const option = document.createElement('button');
            option.type = 'button';
            option.textContent = film.year ? film.title + ' (' + film.year + ')' : film.title;
            option.onclick = () => {
              this.#selected = film;
              input.value = option.textContent;
              results.replaceChildren();
              this.#error('');
              this.find('[name="topic"]').focus();
            };
            results.append(option);
          }
        } catch {
          if (!signal.aborted) results.textContent = 'Поиск недоступен. Попробуйте ещё раз.';
        }
      }, 250);
    }, input);
  }
}
