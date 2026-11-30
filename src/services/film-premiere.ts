import { ServerError } from '../api/errors.js';
import { ApiError, isUnavailable, request } from '../api/http.js';
import type { Film } from '../api/films.js';
import { readOffline, writeOffline } from './offline-storage.js';
import { todayInMoscow } from './release-calendar.js';

type Premiere = Pick<Film, 'year' | 'releaseDate'>;
type Dates = { world_premiere_date?: string; russia_premiere_date?: string; film: { release_year: number } };
const recent = new Map<number, { at: number; value: Premiere }>();
let upcoming: { day: string; at: number; read: Promise<Map<number, string>> };

/** Uses the first known premiere, falling back to the production year if both dates are missing. */
export function isUpcoming(film: Premiere) {
  const today = todayInMoscow();
  return film.releaseDate ? film.releaseDate > today : film.year > Number(today.slice(0, 4));
}

/** Reads the authoritative dates for one film, sharing the result with subsequent writes. */
export async function filmPremiere(id: number): Promise<Premiere> {
  const cached = recent.get(id);
  if (cached && Date.now() - cached.at < 60000) return cached.value;
  const key = 'frame:offline:premiere:' + id;
  try {
    const { items } = await request<{ items: Dates[] }>(`/films/${id}/releases`);
    const item = items[0];
    if (!item) throw new Error('Не удалось проверить дату премьеры.');
    const dates = [item.world_premiere_date, item.russia_premiere_date].filter(Boolean).sort();
    const value = { year: item.film.release_year, releaseDate: dates[0] || null };
    recent.set(id, { at: Date.now(), value });
    writeOffline(key, value);
    return value;
  } catch (error) {
    const saved = isUnavailable(error) && readOffline<Premiere>(key);
    if (saved) return saved;
    throw error;
  }
}

/** Rejects new writes before the premiere, including edits replayed after working offline. */
export async function requireReleased(id: number) {
  if (isUpcoming(await filmPremiere(id))) throw new ApiError(409, ServerError.FILM_UNRELEASED);
}

/** Shares one bounded upcoming selection between cards whose catalogue response omits dates. */
export function upcomingDates() {
  const day = todayInMoscow();
  if (upcoming?.day === day && Date.now() - upcoming.at < 60000) return upcoming.read;
  const read = async () => {
    const dates = new Map<number, string>();
    for (let offset = 0; ;) {
      const data = await request<{ films: { id: number; release_date: string }[]; counts: { total: number } }>(
        '/search/films', { params: { release_from: day, limit: 100, offset } });
      for (const film of data.films || []) dates.set(film.id, film.release_date);
      offset += data.films?.length || 0;
      if (!data.films?.length || offset >= data.counts.total) return dates;
    }
  };
  upcoming = { day, at: Date.now(), read: read() };
  return upcoming.read;
}
