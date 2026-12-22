import { type DiscussionScope, discussionDraft, discussionView, rememberDiscussion } from '../../services/film-discussion-state.js';
import { DiscussionSocket } from '../../services/discussion-socket.js';
import '../../components/button/button.css';
import './discussions.css';
import { ConfirmDialog } from '../../components/confirm-dialog/ConfirmDialog.js';
import { SectionHeading } from '../../components/section-heading/SectionHeading.js';
import { loadMessageMedia, renderMedia } from './media.js';
import { errorMessage } from '../../api/errors.js';
import rowsSource from './Messages.hbs';
import source from './Discussions.hbs';
import { loadAssets } from '../../core/assets.js';
import { Component } from '../../core/component.js';
import { store } from '../../core/store.js';
import { pastedImages, photoError, photoTypes } from '../../services/discussion-media.js';
import { loginPathHere } from '../../services/auth-return.js';
import { filmSearchPage } from '../../api/search.js';
import {
  createThread, DiscussionError, listThreads, encodeDiscussionImages, toggleLike, listMessages, normalizeMessages, type Thread,
  type DiscussionFilm, type Message, type Reactor,
} from '../../services/discussions.js';

const template = await loadAssets({ template: source });
const renderRows = await loadAssets({ template: rowsSource });
const emojis = '😀 😃 😂 🤣 😊 😍 🥰 😎 🤩 🥹 😅 🙃 🤔 🫡 😱 😭 😢 😡 👍 👎 👏 🙌 ❤️ 🔥 🎬 🍿 🎥 ⭐ 💯 👀'.split(' ');
const clock = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });
const calendar = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });

type Chat = Awaited<ReturnType<typeof listMessages>>;

// Count joined emoji (families, skin tones, flags) as one symbol.
const emojiSequence = /(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)/gu;

function emojiSize(text: string) {
  if (!text) return;
  const symbols = text.replace(/\s+/g, '');
  const matches = symbols.match(emojiSequence);
  if (!matches || matches.join('') !== symbols) return;
  return matches.length === 1 ? 'single' : matches.length <= 3 ? 'few' : 'many';
}

function presentMessages({ messages, reactors, reactions: options }: Chat, changed?: Set<string>) {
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
  return messages.flatMap(message => {
    if (changed && !changed.has(message.id)) {
      previousDay = new Date(message.created).toDateString();
      return [];
    }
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
      emojiSize: message.mediaId ? undefined : emojiSize(message.text),
      profileHref: own ? '/profile' : Number(message.userId) > 0 ? '/users/' + message.userId : undefined,
      avatar: own ? store.get('avatarUrl') : message.avatar || reactors[message.userId]?.avatar,
      quote: byId.get(message.quoteId) ?? message.quote, reactions,
      selected: reactions.filter(reaction => reaction.count > 0),
    };
  });
}

export class Discussions extends Component {
  static template = template;

  #newest = false;
  #scope: DiscussionScope = this.props.film?.id ?? 'all';
  #initial = discussionView(this.#scope);
  #creating = Boolean(this.#initial.creating && store.get('user'));
  #activeId: string = this.props.threadId || this.#initial.thread || '';
  #scrollOnLoad = Boolean(this.#activeId);
  #selected: DiscussionFilm = this.props.film;
  #saving = false;
  #files: File[] = [];
  #picker?: HTMLInputElement;
  #refreshAfterPhoto = false;
  #quoteId = discussionDraft(this.#scope, this.#activeId)?.read()?.quoteId;
  #threads: Thread[] = [];
  #chat: Chat;
  #media = new Map<HTMLElement, () => void>();
  #refreshPreview?: () => void;
  #events = Promise.resolve();
  #ready = Promise.resolve();
  #loading = true;
  #started = false;
  #version = 0;
  #socket: DiscussionSocket;

  #connect() {
    this.#socket?.close();
    if (!this.#activeId) return;
    this.#socket = new DiscussionSocket(this.#activeId, (messageId, threadId, type) => {
      if (!this.element || this.#creating) return;
      if (!this.#activeId || !messageId) {
        this.#ready = this.#load();
        return;
      }
      if (threadId && threadId !== this.#activeId) return;
      void this.#sync(messageId, type);
    });
  }

  #sync(id: string, type: string) {
    const version = this.#version;
    const ready = this.#ready;
    this.#events = this.#events.then(async () => {
      await ready;
      if (!this.element || version !== this.#version || !this.#chat) return;
      const { messages, reactors } = this.#chat;
      const index = messages.findIndex(m => m.id === id);
      const quotes = messages.filter(m => m.quoteId === id);
      if (type !== 'reply' && index < 0 && !quotes.length) return;
      const result = type === 'delete' ? undefined :
        await this.#socket.send({ type: 'message', threadId: this.#activeId, messageId: id });
      if (!this.element || version !== this.#version) return;
      const data = normalizeMessages(result?.message ? [result.message] : []);
      const message = data.messages[0];
      const changed = new Set([id]);
      Object.assign(reactors, data.reactors);
      if (type !== 'reaction') {
        for (const quote of quotes) {
          quote.quote = message && { author: message.author, text: message.text };
          changed.add(quote.id);
        }
      }
      const current = messages.findIndex(m => m.id === id);
      if (!message) {
        if (current >= 0) {
          messages.splice(current, 1);
          if (messages[current]) changed.add(messages[current].id);
        }
        if (this.#quoteId === id) this.#quoteId = undefined;
      } else if (current >= 0) messages[current] = message;
      else if (type === 'reply') {
        const next = messages.findIndex(m => BigInt(m.id) > BigInt(id));
        if (next < 0) messages.push(message);
        else {
          changed.add(messages[next].id);
          messages.splice(next, 0, message);
        }
      }
      this.#patch(changed);
      this.#showQuote();
    }).catch(() => {
      if (this.element && version === this.#version) this.#error('Не удалось получить сообщение. Попробуйте перезагрузить страницу.');
    });
    return this.#events;
  }

  #patch(changed?: Set<string>, prepend = false) {
    const log = this.find('[role="log"]');
    if (!log) return;
    const top = log.scrollTop;
    const height = log.scrollHeight;
    const bottom = height - top - log.clientHeight < 16;
    const messages = presentMessages(this.#chat, changed);
    const fragment = document.createElement('template');
    fragment.innerHTML = renderRows({ messages, member: Boolean(store.get('user')) });
    const old = new Map(this.findAll('[data-row]').map(row => [row.dataset.row, row]));
    const days = new Map(this.findAll('[data-day]').map(day => [day.dataset.day, day]));
    const rows = new Map(Array.from(fragment.content.querySelectorAll<HTMLElement>('[data-row]'), row => [row.dataset.row, row]));
    const labels = new Map(Array.from(fragment.content.querySelectorAll<HTMLElement>('[data-day]'), day => [day.dataset.day, day]));
    for (const id of changed ?? []) {
      const row = old.get(id);
      const media = row?.querySelector<HTMLElement>('[data-media]');
      const slot = rows.get(id)?.querySelector('[data-media]');
      if (media && slot) slot.replaceWith(media);
      else if (media) {
        this.#media.get(media)?.();
        this.#media.delete(media);
      }
      row?.remove();
      days.get(id)?.remove();
    }
    let anchor: HTMLElement = null;
    for (let i = this.#chat.messages.length - 1; i >= 0; i--) {
      const id = this.#chat.messages[i].id;
      const row = rows.get(id);
      if (row) {
        log.insertBefore(row, anchor);
        const label = labels.get(id);
        if (label) log.insertBefore(label, row);
        anchor = label ?? row;
        const media = row.querySelector<HTMLElement>('[data-media]');
        if (media && !this.#media.has(media)) this.#media.set(media, loadMessageMedia(media));
      } else anchor = days.get(id) ?? old.get(id);
    }
    if (prepend) log.scrollTop = top + log.scrollHeight - height;
    else if (bottom) log.scrollTop = log.scrollHeight;
  }

  #setupHistory(log: HTMLElement) {
    this.#patch();
    this.#showQuote();
    this.watch(() => {
      for (const clear of this.#media.values()) clear();
      this.#media.clear();
    });
    let busy = false;
    const chat = this.#chat;
    this.on('scroll', async () => {
      if (busy || !chat.more || log.scrollTop > 80 || this.#scrollOnLoad) return;
      busy = true;
      try {
        const first = chat.messages[0]?.id;
        const page = await listMessages(this.#activeId, first);
        if (!log.isConnected || chat !== this.#chat) return;
        chat.more = page.more;
        const older = page.messages.filter(m => BigInt(m.id) < BigInt(first));
        if (!older.length) {
          chat.more = false;
          return;
        }
        Object.assign(chat.reactors, page.reactors);
        chat.messages.unshift(...older);
        this.#patch(new Set([first, ...older.map(m => m.id)]), true);
      } catch {
        if (log.isConnected) this.#error('Не удалось загрузить историю. Прокрутите вверх ещё раз.');
      } finally {
        busy = false;
      }
    }, log);
  }

  destroy() {
    this.#socket?.close();
    super.destroy();
  }

  async #load(reuseThreads = false) {
    const version = ++this.#version;
    const id = this.#activeId;
    try {
      const threads = reuseThreads ? this.#threads : await listThreads(this.props.film?.id);
      const chat = threads.some(t => t.id === id) ? await listMessages(id) : undefined;
      if (!this.element || version !== this.#version) return;
      this.#threads = threads;
      this.#chat = chat;
      if (!chat && id) {
        this.#initial = {};
        this.#activeId = '';
        this.#socket?.close();
        rememberDiscussion(this.#scope, { thread: '', scroll: undefined });
      }
      if (!chat?.messages.some(m => m.id === this.#quoteId)) this.#quoteId = undefined;
      this.#loading = false;
      this.#refresh();
    } catch {
      if (!this.element || version !== this.#version) return;
      this.#loading = false;
      this.#refresh();
      this.#error('Не удалось загрузить обсуждения. Попробуйте перезагрузить страницу.');
    }
  }

  context() {
    const film: DiscussionFilm = this.props.film;
    const base = {
      film, emojis, photoTypes: photoTypes.join(','), newest: this.#newest, creating: this.#creating,
      member: Boolean(store.get('user')), loginHref: loginPathHere(),
    };
    if (this.#creating) return base;
    if (this.#loading) return { ...base, loading: true };
    const threads = [...this.#threads].sort((a, b) => this.#newest
      ? b.created - a.created
      : b.rating - a.rating || b.count - a.count || b.last.created - a.last.created);
    const active = threads.find(thread => thread.id === this.#activeId);
    if (!active || !this.#chat) return { ...base, threads };
    return { ...base, chat: active };
  }

  onRender() {
    this.insert('heading', new SectionHeading({
      title: this.props.film ? 'Обсуждения фильма' : 'Обсуждения',
      level: this.props.film ? 2 : 1,
    }));
    if (!this.#started) {
      this.#started = true;
      this.#connect();
      if (!this.#creating) this.#ready = this.#load();
    }
    const reload = () => {
      if (!this.#creating && !this.#saving && !this.#loading && !this.find('dialog[open]')) this.#ready = this.#load();
    };
    this.on('focus', () => { if (!this.#activeId && !this.#picker) reload(); }, window);
    const user = store.get('user');
    this.watch(store.watch('user', next => {
      if (next?.id === user?.id) return;
      this.#connect();
      this.#creating = false;
      this.#picker = undefined;
      this.#files = [];
      this.#quoteId = undefined;
      this.#loading = true;
      this.update();
      this.#ready = this.#load();
    }));
    if (this.find('[data-smile]')) this.#setupEmojis();
    const viewer = this.find<HTMLDialogElement>('[data-viewer]');
    if (viewer) this.#setupViewer(viewer);
    if (this.find('[data-files]')) this.#setupFiles();
    const log = this.find('[role="log"]');
    if (user) this.#setupDraft(log);
    if (log) {
      this.#setupHistory(log);
      this.#setupActions();
    }
    if (user && log) {
      this.watch(store.watch('avatarUrl', () => this.#refresh()));
      this.#setupGestures();
    }
    if (log && this.#scrollOnLoad) {
      const frame = requestAnimationFrame(() => {
        log.scrollTop = this.#initial.scroll ?? log.scrollHeight;
        if (document.activeElement === document.body) {
          this.find('[data-reply] textarea')?.focus({ preventScroll: true });
        }
        this.#initial = {};
        this.#scrollOnLoad = false;
      });
      this.watch(() => cancelAnimationFrame(frame));
    }
    this.delegate('change', 'select', (_, select) => {
      this.#newest = (select as HTMLSelectElement).value === 'new';
      this.update();
      this.find('select').focus();
    });
    this.delegate('click', '[data-create]', () => {
      this.#creating = true;
      rememberDiscussion(this.#scope, { creating: true, thread: '', scroll: undefined });
      this.#selected = this.props.film;
      this.update();
      this.find('input:not([type=file])').focus();
    });
    this.delegate('click', '[data-back]', () => {
      if (this.props.threadId) return this.props.navigate('/discussions', { replace: true });
      this.#creating = false;
      this.#activeId = '';
      this.#socket?.close();
      rememberDiscussion(this.#scope, { creating: false, thread: '', scroll: undefined });
      this.#version++;
      this.#loading = false;
      this.#picker = undefined;
      this.#files = [];
      this.#quoteId = undefined;
      this.update();
      this.find('[data-create], [data-open], select')?.focus();
      this.#ready = this.#load();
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
        if (this.element && this.#activeId === id) await this.#sync(index, 'reaction');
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

  #setupDraft(log: HTMLElement) {
    const input = this.find<HTMLTextAreaElement>('[data-reply] textarea, [data-new] textarea');
    if (!input) return;
    const topic = this.find<HTMLInputElement>('[data-new] [name="topic"]');
    const storage = discussionDraft(this.#scope, this.#activeId);
    if (!storage) return;
    const saved = storage.read();
    if (saved) {
      input.value = saved.text;
      if (topic) topic.value = saved.topic ?? '';
      const field = saved.field === 'topic' && topic ? topic : input;
      field.setSelectionRange(saved.start ?? field.value.length, saved.end ?? field.value.length);
      if (saved.field && this.#creating) {
        const frame = requestAnimationFrame(() => {
          if (document.activeElement === document.body) field.focus({ preventScroll: true });
        });
        this.watch(() => cancelAnimationFrame(frame));
      }
    }
    const save = () => {
      const field = topic && document.activeElement === topic ? topic : input;
      storage.save({
        text: input.value, topic: topic?.value, quoteId: this.#quoteId,
        field: document.activeElement === field ? field.name : undefined,
        start: field.selectionStart, end: field.selectionEnd,
      });
    };
    this.on('input', save, input);
    if (topic) this.on('input', save, topic);
    const leave = () => {
      if (this.element.closest('[hidden]')) return;
      save();
      if (log) rememberDiscussion(this.#scope, { scroll: log.scrollTop });
    };
    window.addEventListener('pagehide', leave);
    this.watch(() => window.removeEventListener('pagehide', leave));
  }

  #setupViewer(viewer: HTMLDialogElement) {
    const image = viewer.querySelector('img');
    const previous = viewer.querySelector<HTMLButtonElement>('[data-prev-photo]');
    const next = viewer.querySelector<HTMLButtonElement>('[data-next-photo]');
    const count = viewer.querySelector('[data-photo-count]');
    let photos: HTMLImageElement[] = [];
    let index = 0;
    const show = (position: number) => {
      index = (position + photos.length) % photos.length;
      image.src = photos[index].src;
      image.alt = photos[index].alt;
      previous.hidden = next.hidden = photos.length < 2;
      count.textContent = photos.length > 1 ? (index + 1) + ' / ' + photos.length : '';
    };
    this.delegate('click', '[data-photo]', (_, button) => {
      const group = button.closest('.discussions__media');
      photos = Array.from(group.querySelectorAll<HTMLImageElement>('[data-photo] img'));
      const position = photos.indexOf(button.querySelector('img'));
      if (position < 0) return;
      show(position);
      viewer.showModal();
    });
    this.on('click', event => {
      if (event.target === viewer) viewer.close();
    }, viewer);
    this.on('click', () => viewer.close(), viewer.querySelector('[data-close-photo]'));
    this.on('click', () => show(index - 1), previous);
    this.on('click', () => show(index + 1), next);
    this.on('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      show(index + (event.key === 'ArrowLeft' ? -1 : 1));
    }, viewer);
    this.on('close', () => {
      image.removeAttribute('src');
      photos = [];
      if (this.#refreshAfterPhoto) this.#refresh();
    }, viewer);
  }

  #setupFiles() {
    // Window focus or a socket event can redraw the chat before the picker fires change.
    const slot = this.find<HTMLInputElement>('[data-files]');
    const input = this.#picker ?? slot;
    if (input !== slot) slot.replaceWith(input);
    const preview = this.find('[data-preview]');
    let clear = renderMedia(preview, this.#files, true);
    this.watch(() => clear());
    const refresh = () => {
      clear();
      clear = renderMedia(preview, this.#files, true);
      this.#error('');
    };
    this.#refreshPreview = refresh;
    const attach = (files: File[]) => {
      const next = [...this.#files, ...files];
      const error = photoError(next);
      if (error) return this.#error(error);
      this.#files = next;
      refresh();
    };
    this.delegate('click', '[data-attach]', () => {
      this.#picker = input;
      input.click();
    });
    this.on('cancel', () => { this.#picker = undefined; }, input);
    this.on('change', () => {
      this.#picker = undefined;
      attach(Array.from(input.files));
      input.value = '';
    }, input);
    this.on('paste', event => {
      const images = pastedImages(event.clipboardData);
      if (!images.length) return;
      event.preventDefault();
      attach(images);
    }, this.find('[data-reply] textarea, [data-new] textarea'));
    this.delegate('click', '[data-remove-file]', (_, button) => {
      this.#files = this.#files.filter((_, index) => index !== Number(button.dataset.removeFile));
      refresh();
    });
  }

  #quote(index?: string) {
    this.#quoteId = index;
    const storage = discussionDraft(this.#scope, this.#activeId);
    storage?.save({ text: '', ...storage.read(), quoteId: index });
    this.#showQuote();
    this.find('textarea').focus();
  }

  #showQuote() {
    const element = this.find('[data-citation]');
    if (!element) return;
    const quote = this.#chat.messages.find(m => m.id === this.#quoteId);
    element.hidden = !quote;
    element.querySelector('strong').textContent = quote ? 'В ответ ' + quote.author : '';
    element.querySelector('span').textContent = quote ? quote.text || 'Вложение' : '';
  }

  #setupEmojis() {
    const toggle = this.find('[data-smile]');
    const panel = this.find('.discussions__emojis');
    const input = this.find<HTMLTextAreaElement>('[data-reply] textarea, [data-new] textarea');
    const show = (visible: boolean) => {
      panel.hidden = !visible;
      toggle.setAttribute('aria-expanded', String(visible));
    };
    this.on('click', () => show(panel.hidden), toggle);
    this.on('click', event => {
      if (event.target instanceof Element && !toggle.parentElement.contains(event.target)) show(false);
    }, document);
    this.on('keydown', event => {
      if (event.key === 'Escape' && !panel.hidden) {
        show(false);
        toggle.focus();
      }
    }, document);
    this.delegate('click', '[data-emoji]', (_, button) => {
      const emoji = button.dataset.emoji;
      if (input.value.length + emoji.length - (input.selectionEnd - input.selectionStart) > input.maxLength) {
        return this.#error('Достигнут лимит символов.');
      }
      input.setRangeText(emoji, input.selectionStart, input.selectionEnd, 'end');
      input.focus({ preventScroll: true });
      input.dispatchEvent(new Event('input', { bubbles: true }));
      show(false);
    });
  }

  #setupActions() {
    const menu = this.find<HTMLDialogElement>('[data-actions]');
    const editor = this.find<HTMLDialogElement>('[data-editor]');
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
      if (event.target instanceof Element && event.target.closest('a')) return;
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
            await this.#sync(id, 'delete');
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
        await this.#sync(selected.id, 'edit');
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
    this.delegate('pointerover', '[data-index]', (event, message) => {
      const pointer = event as PointerEvent;
      if (pointer.pointerType !== 'mouse' || message.contains(pointer.relatedTarget as Node)) return;
      clearTimeout(hoverTimer);
      hoverTimer = window.setTimeout(() => message.setAttribute('data-picker', ''), 1000);
    });
    this.delegate('pointerout', '[data-index]', (event, message) => {
      const pointer = event as PointerEvent;
      if (pointer.pointerType !== 'mouse' || message.contains(pointer.relatedTarget as Node)) return;
      clearTimeout(hoverTimer);
      message.removeAttribute('data-picker');
    });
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
      const draft = discussionDraft(this.#scope, this.#activeId);
      const submitted = draft?.read();
      if (this.#creating) {
        const id = await createThread(this.#selected, topic, message, this.#files);
        draft?.clearSubmitted(submitted);
        if (form.isConnected) this.#open(id);
        return;
      }

      const id = this.#activeId;
      const socket = this.#socket;
      const quoteId = this.#quoteId;
      const files = this.#files;
      const images = await encodeDiscussionImages(files);
      if (!this.element || this.#activeId !== id || this.#socket !== socket) return;
      const result = await socket.send({ type: 'reply', threadId: id, text: message, quoteId, images });
      draft?.clearSubmitted(submitted);
      if (!this.element || this.#activeId !== id || this.#socket !== socket) return;
      const input = this.find<HTMLTextAreaElement>('[data-reply] textarea');
      if (input.value === data.get('message')) input.value = '';
      if (this.#quoteId === quoteId) this.#quoteId = undefined;
      this.#files = this.#files.filter(file => !files.includes(file));
      this.#refreshPreview();
      this.#showQuote();
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await this.#sync(result.messageId, 'reply');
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
    this.#connect();
    rememberDiscussion(this.#scope, { creating: false, thread: id, scroll: undefined });
    this.#picker = undefined;
    this.#files = [];
    this.#quoteId = discussionDraft(this.#scope, id)?.read()?.quoteId;
    this.#loading = true;
    this.#scrollOnLoad = true;
    this.update();
    this.#ready = this.#load(this.#threads.some(thread => thread.id === id));
  }

  #refresh() {
    this.#refreshAfterPhoto = Boolean(this.find('[data-viewer][open]'));
    if (this.#refreshAfterPhoto) return;
    if (this.#creating || this.find('[data-editor][open]')) return;
    const draft = this.find<HTMLTextAreaElement>('[data-reply] textarea');
    const focused = draft && draft === document.activeElement;
    const log = this.find('[role="log"]');
    const top = log?.scrollTop;
    const atBottom = log && log.scrollHeight - log.clientHeight - top < 10;
    this.update();
    const next = this.find<HTMLTextAreaElement>('[data-reply] textarea');
    const updated = this.find('[role="log"]');
    if (updated && log) updated.scrollTop = atBottom ? updated.scrollHeight : top;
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
