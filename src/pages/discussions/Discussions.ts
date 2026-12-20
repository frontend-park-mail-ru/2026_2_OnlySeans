import { DiscussionSocket } from '../../services/discussion-socket.js';
import '../../components/button/button.css';
import './discussions.css';
import { ConfirmDialog } from '../../components/confirm-dialog/ConfirmDialog.js';
import { SectionHeading } from '../../components/section-heading/SectionHeading.js';
import { loadMessageMedia, renderMedia } from './media.js';
import { errorMessage } from '../../api/errors.js';
import source from './Discussions.hbs';
import { loadAssets } from '../../core/assets.js';
import { Component } from '../../core/component.js';
import { store } from '../../core/store.js';
import { isPhoto, photoTypes } from '../../services/discussion-media.js';
import { loginPathHere } from '../../services/auth-return.js';
import { filmSearchPage } from '../../api/search.js';
import {
  createThread, DiscussionError, listThreads, encodeDiscussionImages, toggleLike, listMessages, type Thread,
  type DiscussionFilm, type Message, type Reactor,
} from '../../services/discussions.js';

const template = await loadAssets({ template: source });
const clock = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });
const calendar = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });

function presentMessages({ messages, reactors, reactions: options }: Awaited<ReturnType<typeof listMessages>>) {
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
  const byId = new Map(messages.map(m => [m.id, m]));
  return messages.map(message => {
    const date = new Date(message.created);
    const day = date.toDateString();
    const year = date.getFullYear() === currentYear ? '' : ' ' + date.getFullYear();
    const dayLabel = day === previousDay ? '' : calendar.format(date) + year;
    previousDay = day;
    const emojis = options.emojis.length ? options.emojis : Object.keys(message.reactions);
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
      ...message, index: message.id, dayLabel, time: clock.format(date), own,
      avatar: own ? store.get('avatarUrl') : message.avatar || reactors[message.userId]?.avatar,
      quote: byId.get(message.quoteId), reactions,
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
  #quoteId?: string;
  #threads: Thread[] = [];
  #chat: Awaited<ReturnType<typeof listMessages>>;
  #loading = true;
  #started = false;
  #version = 0;
  #socket: DiscussionSocket;

  #connect() {
    this.#socket?.close();
    this.#socket = new DiscussionSocket((messageId, threadId) => {
      if (!this.element || this.#creating) return;
      if (threadId && this.#activeId && threadId !== this.#activeId) return;
      if (messageId && this.#activeId && this.#chat && !this.#chat.messages.some(m => m.id === messageId)) return;
      void this.#load();
    });
  }

  destroy() {
    this.#socket?.close();
    super.destroy();
  }

  async #load() {
    const version = ++this.#version;
    const id = this.#activeId;
    try {
      const threads = await listThreads(this.props.film?.id);
      const chat = threads.some(t => t.id === id) ? await listMessages(id) : undefined;
      if (!this.element || version !== this.#version) return;
      this.#threads = threads;
      this.#chat = chat;
      if (!chat) this.#activeId = '';
      if (!chat?.messages.some(m => m.id === this.#quoteId)) this.#quoteId = undefined;
      this.#loading = false;
      this.#refresh();
    } catch {
      if (!this.element || version !== this.#version) return;
      this.#loading = false;
      this.#refresh();
      this.#error('Не удалось загрузить обсуждения. Нажмите «Обновить».');
    }
  }

  context() {
    const film: DiscussionFilm = this.props.film;
    const base = {
      film, photoTypes: photoTypes.join(','), newest: this.#newest, creating: this.#creating,
      member: Boolean(store.get('user')), loginHref: loginPathHere(),
    };
    if (this.#creating) return base;
    if (this.#loading) return { ...base, loading: true };
    const threads = [...this.#threads].sort((a, b) => this.#newest
      ? b.created - a.created
      : b.rating - a.rating || b.count - a.count || b.last.created - a.last.created);
    const active = threads.find(thread => thread.id === this.#activeId);
    if (!active || !this.#chat) return { ...base, threads };
    const messages = presentMessages(this.#chat);
    return { ...base, chat: { ...active, messages }, quote: messages.find(m => m.id === this.#quoteId) };
  }

  onRender() {
    this.insert('heading', new SectionHeading({
      title: this.props.film ? 'Обсуждения фильма' : 'Обсуждения',
      level: this.props.film ? 2 : 1,
    }));
    if (!this.#started) {
      this.#started = true;
      this.#connect();
      void this.#load();
    }
    const reload = () => {
      if (!this.#creating && !this.#saving && !this.#loading && !this.find('dialog[open]')) void this.#load();
    };
    this.delegate('click', '[data-refresh]', reload);
    this.on('focus', reload, window);
    const user = store.get('user');
    this.watch(store.watch('user', next => {
      if (next?.id === user?.id) return;
      this.#connect();
      this.#creating = false;
      this.#files = [];
      this.#quoteId = undefined;
      this.#loading = true;
      this.update();
      void this.#load();
    }));
    for (const container of this.findAll('[data-media]')) this.watch(loadMessageMedia(container));
    if (this.find('[data-files]')) this.#setupFiles();
    const log = this.find('[role="log"]');
    if (log) this.#setupActions();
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
      this.#version++;
      this.#loading = false;
      this.#files = [];
      this.#quoteId = undefined;
      this.update();
      this.find('[data-create], [data-open], select')?.focus();
    });
    this.delegate('click', '[data-open]', (_, button) => this.#open(button.dataset.open));
    this.delegate('click', '[data-like]', (_, button) => {
      void this.#save(async () => {
        await toggleLike(button.dataset.like);
        if (!this.element) return;
        await this.#load();
        if (!this.element) return;
        const likes = this.findAll('[data-like]');
        const updated = likes.find(item => item.dataset.like === button.dataset.like);
        updated?.focus({ preventScroll: true });
      });
    });
    this.delegate('click', '[data-quote]', (_, button) => {
      this.#quote(button.dataset.quote === '' ? undefined : button.dataset.quote);
    });
    this.delegate('click', '[data-reaction]', (_, button) => {
      const index = button.closest<HTMLElement>('[data-index]').dataset.index;
      const id = this.#activeId;
      void this.#save(async () => {
        const userId = String(store.get('user')?.id);
        const { limit } = this.#chat.reactions;
        const message = this.#chat.messages.find(item => item.id === index);
        const active = Object.values(message.reactions).filter(users => users.includes(userId)).length;
        if (limit && active >= limit && !message.reactions[button.dataset.reaction]?.includes(userId)) {
          throw new DiscussionError(`Лимит реакций на сообщение — ${limit}. Сначала снимите одну из них.`);
        }
        await this.#socket.send({ type: 'reaction', messageId: index, emoji: button.dataset.reaction });
        if (this.element && this.#activeId === id) await this.#load();
      });
    });
    this.delegate('submit', '[data-new], [data-reply]', (event, form) => {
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

  #quote(index?: string) {
    this.#quoteId = index;
    this.#refresh();
    this.find('textarea').focus();
  }

  #setupActions() {
    const menu = this.find<HTMLDialogElement>('[data-actions]');
    const editor = this.find<HTMLDialogElement>('[data-editor]');
    this.on('close', () => { if (!this.#saving) void this.#load(); }, editor);
    const input = editor.querySelector('textarea');
    const error = editor.querySelector<HTMLElement>('[data-edit-error]');
    let selected: Message;
    const show = (row: HTMLElement, x: number, y: number) => {
      const message = this.#chat.messages.find(m => m.id === row.dataset.index);
      if (!message || this.#saving || editor.open) return;
      selected = message;
      const member = store.get('user');
      const own = member && String(member.id) === message.userId;
      for (const button of menu.querySelectorAll<HTMLButtonElement>('[data-action]')) {
        const action = button.dataset.action;
        button.hidden = action === 'copy' ? !message.text : action === 'reply' ? !member : !own;
      }
      if (!menu.querySelector('button:not([hidden])')) return;
      row.removeAttribute('data-picker');
      menu.showModal();
      menu.style.left = Math.max(12, Math.min(x, innerWidth - menu.offsetWidth - 12)) + 'px';
      menu.style.top = Math.max(12, Math.min(y, innerHeight - menu.offsetHeight - 12)) + 'px';
    };
    this.delegate('contextmenu', '[data-index]', (event, row) => {
      event.preventDefault();
      const { clientX, clientY } = event as MouseEvent;
      show(row, clientX, clientY);
    });
    this.delegate('keydown', '[data-index]', (event, row) => {
      const key = event as KeyboardEvent;
      if (event.target !== row || !(key.key === 'Enter' || (key.shiftKey && key.key === 'F10'))) return;
      event.preventDefault();
      const rect = row.getBoundingClientRect();
      show(row, rect.left + 36, rect.top + 24);
    });

    const fingers = new Map<number, { row: HTMLElement; x: number; y: number }>();
    let pair = false;
    const cancel = () => {
      fingers.clear();
      pair = false;
    };
    this.on('pointerdown', event => {
      if (event.pointerType !== 'touch' || !(event.target instanceof Element)) return;
      const row = event.target.closest<HTMLElement>('[data-index]');
      if (!row || pair) return cancel();
      fingers.set(event.pointerId, { row, x: event.clientX, y: event.clientY });
      if (fingers.size === 2) {
        pair = Array.from(fingers.values()).every(point => point.row === row);
        if (!pair) cancel();
      }
    });
    this.on('pointermove', event => {
      const start = fingers.get(event.pointerId);
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12) cancel();
    });
    this.on('pointercancel', cancel);
    this.on('pointerup', event => {
      const point = fingers.get(event.pointerId);
      fingers.delete(event.pointerId);
      if (!point || !pair || fingers.size) return;
      cancel();
      show(point.row, point.x, point.y);
    });
    this.on('click', event => {
      if (event.target === menu) menu.close();
    }, menu);
    this.delegate('click', '[data-action]', (_, button) => {
      menu.close();
      const { id, text } = selected;
      switch (button.dataset.action) {
        case 'reply':
          this.#quote(id);
          break;
        case 'copy':
          void this.#save(async () => {
            try {
              await navigator.clipboard.writeText(text);
            } catch {
              throw new DiscussionError('Не удалось скопировать текст. Проверьте доступ к буферу обмена.');
            }
          });
          break;
        case 'edit':
          input.value = text;
          input.required = !selected.mediaId;
          error.textContent = '';
          editor.showModal();
          input.focus();
          input.setSelectionRange(text.length, text.length);
          break;
        case 'delete':
          void this.#save(async () => {
            const preview = Array.from(text);
            const confirmed = await ConfirmDialog.ask({
              title: 'Удалить сообщение?',
              text: text ? '«' + preview.slice(0, 140).join('') + (preview.length > 140 ? '…»' : '»')
                : 'Прикреплённые фотографии тоже будут удалены.',
              confirmText: 'Удалить',
              danger: true,
            });
            if (!confirmed || !this.element || String(store.get('user')?.id) !== selected.userId) return;
            await this.#socket.send({ type: 'delete', messageId: id });
            await this.#load();
          });
          break;
      }
    });
    this.delegate('click', '[data-cancel]', () => editor.close());
    this.delegate('submit', '[data-edit]', event => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text && !selected.mediaId) {
        error.textContent = 'Введите текст сообщения.';
        return;
      }
      if (text === selected.text) return editor.close();
      void this.#save(async () => {
        await this.#socket.send({ type: 'edit', messageId: selected.id, text });
        editor.close();
        await this.#load();
      });
    });
  }

  #setupGestures() {
    const controls = 'button, a, [data-media], .discussions__picker, .discussions__reactions';
    this.delegate('dblclick', '[data-row]', (event, row) => {
      if (!(event.target instanceof Element) || event.target.closest(controls)) return;
      this.#quote(row.dataset.row);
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
      if (event.pointerType === 'touch' && !event.isPrimary) {
        previousTap = undefined;
        return reset();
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
      if (distance >= 48 && distance > vertical * 1.5) return this.#quote(row.dataset.index);
      if (Math.abs(distance) >= 8 || vertical >= 8) return;
      if (previousTap?.row === row && event.timeStamp - previousTap.time < 400 &&
          Math.hypot(x - previousTap.x, y - previousTap.y) < 32) {
        this.#quote(row.dataset.index);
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
      const socket = this.#socket;
      const quoteId = this.#quoteId;
      const images = await encodeDiscussionImages(this.#files);
      if (!this.element || this.#activeId !== id || this.#socket !== socket) return;
      await socket.send({ type: 'reply', threadId: id, text: message, quoteId, images });
      if (this.#activeId === id) this.#open(id);
    });
  }

  #error(message: string) {
    const alert = this.find('[data-editor][open] [data-edit-error]') ?? this.find('[role="alert"]');
    alert.textContent = message;
  }

  async #save(action: () => Promise<void>) {
    if (this.#saving) return;
    this.#saving = true;
    try {
      await action();
    } catch (error) {
      if (!this.element) return;
      this.#error(error instanceof DiscussionError ? error.message : errorMessage(error));
    } finally {
      this.#saving = false;
    }
  }

  #open(id: string) {
    if (!this.element) return;
    this.#creating = false;
    this.#activeId = id;
    this.#files = [];
    this.#quoteId = undefined;
    this.#loading = true;
    this.#scrollOnLoad = true;
    this.update();
    void this.#load().then(() => {
      if (this.element && this.#activeId === id) this.find('[data-reply] textarea')?.focus();
    });
  }

  #refresh() {
    if (this.#creating || this.find('[data-editor][open]')) return;
    const draft = this.find<HTMLTextAreaElement>('[data-reply] textarea');
    const focused = draft && draft === document.activeElement;
    const log = this.find('[role="log"]');
    const atBottom = log && log.scrollHeight - log.clientHeight - log.scrollTop < 10;
    this.update();
    const next = this.find<HTMLTextAreaElement>('[data-reply] textarea');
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
