/**
 * Collection directory previews and complete collection pages.
 * @module
 */
import { request, requestPages } from './http.js';
import { getFilm, toFilm, type FilmResponse, type Film } from './films.js';

interface CollectionResponse {
  id: number;
  title: string;
  description?: string;
  films?: FilmResponse[];
}

type CollectionList = { collections: CollectionResponse[]; total: number };
type CollectionDetails = { collection: CollectionResponse; total: number };

const toCollection = (collection: CollectionResponse) => ({
  id: collection.id,
  title: collection.title,
  description: collection.description || '',
});

/**
 * Reads the directory and loads a total and up to three preview films for each selected collection.
 *
 * @param options - Optional cancellation and a limit applied after loading the directory.
 * @returns Collection cards with preview films and the server film total.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function getCollections({ signal, limit }: { signal?: AbortSignal; limit?: number } = {}) {
  const pages = await requestPages<CollectionList>('/collections', {
    signal,
    count: (data) => data.collections.length,
  });
  const collections = pages.flatMap(page => page.collections).slice(0, limit);
  return Promise.all(collections.map(async collection => {
    const preview = await request<CollectionDetails>(`/collections/${collection.id}`, {
      signal, params: { limit: 3, details: true },
    });
    return {
      ...toCollection(collection),
      total: preview.total,
      films: (preview.collection.films || []).map(toFilm),
    };
  }));
}

/**
 * Loads every collection page and fills missing film details in batches of six.
 *
 * @param id - Collection identifier.
 * @param options - Optional request cancellation.
 * @returns Collection metadata and normalized films. Failed supplementary detail reads keep the
 *   original film data.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function getCollection(id: number | string, { signal }: { signal?: AbortSignal } = {}) {
  const pages = await requestPages<CollectionDetails>(`/collections/${encodeURIComponent(id)}`, {
    params: { details: true },
    signal,
    count: (data) => data.collection.films?.length || 0,
  });
  const films = pages.flatMap((page) => (page.collection.films || []).map(toFilm));
  const missing = [...new Set(
    films
      .filter((film) => !film.description || !film.type || film.ageLimit === null)
      .map((film) => film.id)
  )];
  const details = new Map<number, Film>();
  for (let index = 0; index < missing.length; index += 6) {
    const batch = await Promise.all(
      missing.slice(index, index + 6).map(async (filmId) => {
        try {
          return [filmId, await getFilm(filmId, { signal })] as const;
        } catch {
          return [filmId, null] as const;
        }
      })
    );
    batch.forEach(([filmId, film]) => details.set(filmId, film));
  }
  return {
    ...toCollection(pages[0].collection),
    films: films.map((film) => ({ ...film, ...(details.get(film.id) || {}) })),
  };
}
