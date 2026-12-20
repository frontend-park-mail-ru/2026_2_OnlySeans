import { encodePhoto } from './discussion-media.js';
import { assetUrl, request } from '../api/http.js';
import { store } from '../core/store.js';

export interface DiscussionFilm {
  id: number;
  title: string;
  year?: number;
}

const deletedAuthor = 'Удалённый аккаунт';

interface ReactionOptions {
  emojis: string[];
  limit: number;
}

let options: Promise<ReactionOptions>;

function reactionOptions() {
  options ??= request<ReactionOptions>('/discussions/reactions').catch((error: unknown) => {
    console.warn('discussions.reactions_unavailable', error);
    options = undefined;
    return { emojis: [], limit: 0 };
  });
  return options;
}

export interface Message {
  edited?: boolean;
  avatar?: string;
  mediaId?: string;
  id: string;
  quoteId?: string;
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

export interface Thread {
  id: string;
  film: DiscussionFilm;
  topic: string;
  created: number;
  last: Pick<Message, 'created' | 'author' | 'text'>;
  count: number;
  liked: boolean;
  participated: boolean;
  rating: number;
}

export class DiscussionError extends Error {}

async function pages<T extends { id: string }>(path: string, filmId?: number) {
  const items: T[] = [];
  for (;;) {
    const batch = await request<T[]>(path, { params: { filmId, after: items.at(-1)?.id } });
    items.push(...batch);
    if (batch.length < 100) return items;
  }
}

export async function listThreads(filmId?: number) {
  const threads = await pages<Thread>('/discussions', filmId);
  for (const thread of threads) thread.last.author ??= deletedAuthor;
  return threads;
}

export async function myThreads() {
  if (!store.get('user')) return [];
  return (await listThreads()).filter(t => t.liked || t.participated)
    .sort((a, b) => b.last.created - a.last.created);
}

type Vote = { userId: string; name: string; avatar?: string; emoji: string };
export async function listMessages(id: string) {
  const [messages, reactions] = await Promise.all([
    pages<Message & { votes?: Vote[] }>(`/discussions/${id}/messages`),
    reactionOptions(),
  ]);
  const reactors: Record<string, Reactor> = {};
  for (const message of messages) {
    message.author ??= deletedAuthor;
    message.avatar = assetUrl(message.avatar);
    message.reactions = {};
    for (const vote of message.votes ?? []) {
      (message.reactions[vote.emoji] ??= []).push(vote.userId);
      reactors[vote.userId] = { name: vote.name, avatar: assetUrl(vote.avatar) };
    }
  }
  return { messages, reactors, reactions };
}

export async function encodeDiscussionImages(files: File[]) {
  const user = store.get('user')?.id;
  if (files.length > 10 || files.reduce((sum, file) => sum + file.size, 0) > 3 * 1024 * 1024) {
    throw new DiscussionError('Можно отправить до 10 фотографий общим размером до 3 МБ.');
  }
  const images = await Promise.all(files.map(encodePhoto));
  if (!user || store.get('user')?.id !== user) throw new DiscussionError('Войдите в аккаунт и повторите действие.');
  return images;
}

export async function createThread(film: DiscussionFilm, topic: string, text: string, files: File[] = []) {
  const images = await encodeDiscussionImages(files);
  const result = await request<{ id: string }>('/discussions', {
    method: 'POST', body: { filmId: film.id, topic, text, images },
  });
  return result.id;
}

export function toggleLike(id: string) {
  return request(`/discussions/${id}/like`, { method: 'POST' });
}
