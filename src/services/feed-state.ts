/**
 * Bounded virtual-feed snapshots. Private data stays in memory and is cleared on account changes.
 * @module
 */
import { store } from '../core/store.js';

/** A card anchor and the amount of feed content revealed before navigation. */
export interface FeedPosition {
  visit: number;
  index: number;
  key: string;
  offset: number;
  scroll: number;
  revealed: number;
  columns: number;
  width: number;
  heights: number[];
}

/** A previously fetched sequence of remote results, with its raw server offset. */
export interface FeedCache<T> { items: T[]; total: number; offset: number; at: number }

const positions = new Map<string, FeedPosition>();
const responses = new Map<string, FeedCache<unknown>>();
let visit = 0;
let restoring = false;
let lastHistoryWrite = 0;

/** Starts a route visit, distinguishing return navigation from a new filter or catalogue selection. */
export function beginFeedVisit(restore: boolean) { visit++; restoring = restore; }

/** Returns the identifier used to preserve positions across updates within the same page. */
export function feedVisit() { return visit; }

/** Reads legacy page links so existing bookmarks can open at their corresponding film. */
export function currentPageNumber(query: URLSearchParams) {
  const value = Number(query.get('page'));
  return Number.isSafeInteger(value) && value > 0 ? value : 1;
}

/** Builds an account-scoped dataset key while keeping old page links compatible with the new feed. */
export function feedKey(name: string) {
  const query = new URLSearchParams(location.search);
  query.delete('page');
  query.sort();
  return `${store.get('user')?.id || 0}:${location.pathname}?${query}:${name}`;
}

function retain<T>(map: Map<string, T>, key: string, value: T) {
  map.delete(key);
  map.set(key, value);
  if (map.size > 20) map.delete(map.keys().next().value);
}

function owned(key: string) { return key.startsWith(`${store.get('user')?.id || 0}:`); }

/** Reads a position on Back/Forward, a detail return link, or a same-page component update. */
export function readFeedPosition(key: string): FeedPosition | null {
  if (!owned(key)) return null;
  const memory = positions.get(key);
  if (!restoring && memory?.visit !== visit) return null;
  return memory || (!store.get('user') && history.state?.virtualFeeds?.[key]) || null;
}

/** Saves geometry without placing private film lists in browser history or persistent storage. */
export function saveFeedPosition(key: string, position: FeedPosition, force = false) {
  if (!owned(key)) return;
  retain(positions, key, position);
  if (store.get('user')) return;
  if (!force && Date.now() - lastHistoryWrite < 800) return;
  const saved = { ...position, heights: [] };
  try {
    history.replaceState({ ...history.state, virtualFeeds: { ...history.state?.virtualFeeds, [key]: saved } }, '');
    lastHistoryWrite = Date.now();
  } catch { /* In-memory returns still work when browser history writes are restricted. */ }
}

/** Reuses remote result pages for one minute, leaving offline persistence to the existing API cache. */
export function readFeedCache<T>(key: string): FeedCache<T> | null {
  if (!owned(key)) return null;
  const cached = responses.get(key);
  return cached && Date.now() - cached.at < 60_000 ? cached as FeedCache<T> : null;
}

/** Retains fetched remote pages for fast returns without keeping their DOM components alive. */
export function saveFeedCache<T>(key: string, cache: FeedCache<T>) { if (owned(key)) retain(responses, key, cache); }

store.watch('user', () => {
  positions.clear();
  responses.clear();
  if (history.state?.virtualFeeds) {
    const state = { ...history.state };
    delete state.virtualFeeds;
    try { history.replaceState(state, ''); } catch { /* Public geometry contains no private results. */ }
  }
});
