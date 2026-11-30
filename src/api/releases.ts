/**
 * Public release calendar snapshots and authenticated reminder operations.
 * @module
 */
import { isUnavailable, request, requestPages } from './http.js';
import { toFilm, type FilmResponse } from './films.js';
import { shiftMonth, type CalendarState, type ReleaseRegion } from '../services/release-calendar.js';
import { offlineKeys, readOffline, removeOffline, writeOffline } from '../services/offline-storage.js';

interface ReleaseItem { film_id: number; world_premiere_date: string | null; russia_premiere_date: string | null; film: FilmResponse }
interface ReleasePage { items: ReleaseItem[]; total: number }

function toRelease(item: ReleaseItem, region: ReleaseRegion) {
  return {
    id: item.film_id, film: toFilm(item.film), russianDate: item.russia_premiere_date,
    date: region === 'russia' ? item.russia_premiere_date : item.world_premiere_date,
  };
}
/**
 * UI release entry with its film, selected-region date and Russian premiere date.
 */
export type Release = ReturnType<typeof toRelease>;
const calendarPrefix = 'frame:offline:calendar:';

/**
 * Loads a complete month and stores up to twelve month-and-region snapshots.
 *
 * @param state - Calendar state whose month and region define the half-open API date interval.
 * @param signal - Cancellation forwarded to all response pages.
 * @returns Items and an offline flag. Temporary failures restore the same month and region when a
 *   snapshot exists.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 * @throws {DOMException} When the request is cancelled. Aborted requests never restore snapshots.
 */
export async function monthReleases({ month, region }: CalendarState, signal: AbortSignal) {
  const key = calendarPrefix + region + ':' + month;
  try {
    const pages = await requestPages<ReleasePage>('/releases', {
      signal, params: { from: month + '-01', to: shiftMonth(month, 1) + '-01', region },
      count: (data) => data.items.length,
    });
    const items = pages.flatMap((p) => p.items.map((item) => toRelease(item, region)));
    if (!signal.aborted && writeOffline(key, { items, savedAt: Date.now() })) {
      const keys = offlineKeys(calendarPrefix).sort((a, b) =>
        (readOffline<{ savedAt: number }>(b)?.savedAt || 0) - (readOffline<{ savedAt: number }>(a)?.savedAt || 0));
      keys.slice(12).forEach(removeOffline);
    }
    return { items, offline: false };
  } catch (error) {
    if (!signal.aborted && isUnavailable(error)) {
      const saved = readOffline<{ items: Release[] }>(key);
      if (Array.isArray(saved?.items)) return { items: saved.items, offline: true };
    }
    throw error;
  }
}

/**
 * Reads up to three featured releases for the selected region.
 *
 * @param region - Russian or worldwide premiere region.
 * @param signal - Request cancellation.
 * @returns Normalized featured releases.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function featuredReleases(region: ReleaseRegion, signal: AbortSignal) {
  const page = await request<ReleasePage>('/releases/featured', { signal, params: { region, limit: 3 } });
  return page.items.map((item) => toRelease(item, region));
}

/**
 * Reads all reminder subscriptions for the current account.
 *
 * @param signal - Cancellation forwarded to every page.
 * @returns Subscribed releases using their Russian premiere dates.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function releaseSubscriptions(signal: AbortSignal) {
  const pages = await requestPages<ReleasePage>('/me/release-subscriptions', { signal, count: (p) => p.items.length });
  return pages.flatMap((p) => p.items.map((item) => toRelease(item, 'russia')));
}

/**
 * Subscribes to or cancels the current account premiere reminder.
 *
 * @param id - Film identifier.
 * @param subscribe - True to subscribe, false to cancel.
 * @returns The API acknowledgement.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export const changeReminder = (id: number, subscribe: boolean) =>
  request('/me/release-subscriptions/' + id, { method: subscribe ? 'PUT' : 'DELETE' });

/**
 * Notification entry returned by the release notification API.
 */
export interface ReleaseNotice { id: number; film_id: number | null; message: string; created_at: string }
/**
 * Reads the first twenty current-account release notifications.
 *
 * @param signal - Request cancellation.
 * @returns Notification entries returned by the API.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function releaseNotices(signal: AbortSignal) {
  const page = await request<{ items: ReleaseNotice[] }>('/me/notifications', { params: { limit: 20 }, signal });
  return page.items;
}
