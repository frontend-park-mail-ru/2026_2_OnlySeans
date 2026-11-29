import { ApiError } from '../api/http.js';
/**
 * Shared complete catalogue cache used by pages and film-list resolution.
 * @module
 */
import { getFilm, getFilms, type Film } from '../api/films.js';

const FRESH_MS = 60_000;
let cache = null;

/**
 * Shares a catalogue request for up to one minute and clears the cache if that request rejects.
 *
 * @returns All normalized catalogue films.
 * @throws {ApiError} When a catalogue page request fails.
 */
export function loadCatalog() {
  if (!cache || Date.now() - cache.at > FRESH_MS) {
    const promise = getFilms().catch((error) => {
      cache = null;
      throw error;
    });
    cache = { at: Date.now(), promise };
  }
  return cache.promise;
}

/** Resolves only the requested films in input order, with up to four requests at once. */
export async function filmsByIds(ids: number[], signal?: AbortSignal): Promise<Film[]> {
  const unique = [...new Set(ids)];
  const films = new Map<number, Film>();
  for (let start = 0; start < unique.length; start += 4) {
    await Promise.all(unique.slice(start, start + 4).map(async id => {
      try {
        films.set(id, await getFilm(id, { signal }));
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    }));
  }
  return ids.map(id => films.get(id)).filter(Boolean);
}
