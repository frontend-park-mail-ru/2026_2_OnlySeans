import { isPhoto, saveMedia } from './discussion-media.js';
import { store } from '../core/store.js';

export interface DiscussionFilm {
  id: number;
  title: string;
  year?: number;
}

export const emojis = [
  '👍', '❤️', '😂', '😮', '😢', '🔥',
  '👎', '😍', '🤔', '😱', '👏', '🍿',
];

export interface Message {
  avatar?: string;
  mediaId?: string;
  quoteIndex?: number;
  reactions?: Record<string, string[]>;
  author: string;
  userId: string;
  text: string;
  created: number;
}

export interface Reactor {
  name: string;
  avatar: string;
}

interface Thread {
  reactors?: Record<string, Reactor>;
  id: string;
  film: DiscussionFilm;
  topic: string;
  messages: Message[];
  likes: string[];
}

const key = 'frame.discussions.v1';

export class DiscussionError extends Error {}

const REACTION_LIMIT = 5;

function currentAuthor() {
  const user = store.get('user');
  if (!user) throw new DiscussionError('Войдите в аккаунт для участия в обсуждении.');
  return { author: user.username, userId: String(user.id), avatar: store.get('avatarUrl') };
}

function read(): Thread[] {
  return JSON.parse(localStorage.getItem(key) ?? '[]');
}

// Serialize read-modify-write across tabs where Web Locks are available.
async function save(change: (threads: Thread[]) => void, files: File[] = [], mediaId?: string) {
  const { userId } = currentAuthor();
  const commit = () => {
    if (currentAuthor().userId !== userId) throw new DiscussionError('Аккаунт изменился. Повторите действие.');
    const threads = read();
    change(threads);
    localStorage.setItem(key, JSON.stringify(threads));
  };
  const write = () => navigator.locks ? navigator.locks.request(key, commit) : commit();
  if (!files.every(isPhoto)) throw new DiscussionError('Можно прикреплять только фотографии.');
  if (mediaId) await saveMedia(mediaId, files, write);
  else await write();
}

export function watchDiscussions(refresh: () => void) {
  const listener = (event: StorageEvent) => {
    if (event.key === key || event.key === null) refresh();
  };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}

export function listThreads(filmId: number | undefined, newest: boolean) {
  const userId = store.get('user')?.id;
  return read()
    .filter(thread => filmId == null || thread.film.id === filmId)
    .map(thread => ({
      ...thread,
      first: thread.messages[0],
      last: thread.messages.at(-1),
      liked: userId != null && thread.likes.includes(String(userId)),
      rating: thread.likes.length,
    }))
    .sort((a, b) => {
      if (newest) return b.first.created - a.first.created;
      return b.rating - a.rating || b.messages.length - a.messages.length || b.last.created - a.last.created;
    });
}

export function myThreads() {
  const user = store.get('user');
  if (!user) return [];
  const userId = String(user.id);
  return listThreads(undefined, false)
    .filter(thread => thread.liked || thread.messages.some(message => message.userId === userId))
    .sort((a, b) => b.last.created - a.last.created);
}

export async function createThread({ id, title, year }: DiscussionFilm, topic: string, text: string, files: File[] = []) {
  const threadId = crypto.randomUUID();
  const mediaId = files.length ? crypto.randomUUID() : undefined;
  const first = { ...currentAuthor(), text, mediaId, created: Date.now() };
  await save(threads => {
    threads.push({ id: threadId, film: { id, title, year }, topic, messages: [first], likes: [] });
  }, files, mediaId);
  return threadId;
}

export function reply(id: string, text: string, quoteIndex?: number, files: File[] = []) {
  const mediaId = files.length ? crypto.randomUUID() : undefined;
  const message = { ...currentAuthor(), text, mediaId, quoteIndex, created: Date.now() };
  return save(threads => {
    threads.find(thread => thread.id === id).messages.push(message);
  }, files, mediaId);
}

export function toggleLike(id: string) {
  const { userId } = currentAuthor();
  return save(threads => {
    const thread = threads.find(item => item.id === id);
    if (thread.likes.includes(userId)) thread.likes = thread.likes.filter(value => value !== userId);
    else thread.likes.push(userId);
  });
}

export function toggleReaction(id: string, index: number, emoji: string) {
  const { userId } = currentAuthor();
  return save(threads => {
    const thread = threads.find(item => item.id === id);
    const message = thread.messages[index];
    message.reactions ??= {};
    const users = message.reactions[emoji] ?? [];
    if (users.includes(userId)) {
      message.reactions[emoji] = users.filter(user => user !== userId);
      return;
    }

    const count = Object.values(message.reactions).filter(voters => voters.includes(userId)).length;
    if (count >= REACTION_LIMIT) {
      throw new DiscussionError(`Вы уже поставили ${REACTION_LIMIT} реакций на это сообщение. Снимите одну, чтобы добавить новую.`);
    }
    thread.reactors ??= {};
    thread.reactors[userId] = { name: currentAuthor().author, avatar: store.get('avatarUrl') };
    message.reactions[emoji] = [...users, userId];
  });
}
