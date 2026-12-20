import { request } from './http.js';

export interface FilmLocation {
  id: number;
  film_id?: number;
  film_title?: string;
  film_year?: number;
  film_genres?: string[];
  category?: 'building' | 'nature' | 'street' | 'set';
  visitable?: boolean;
  country?: string;
  name: string;
  kind: 'filming' | 'story' | 'both';
  description: string;
  address?: string;
  photo_url?: string;
  photos?: string[];
  coordinates?: {
    latitude: number;
    longitude: number;
  };
}

export async function getFilmLocations(filmId: number, signal?: AbortSignal) {
  return getLocations(`/films/${encodeURIComponent(filmId)}/locations`, signal);
}

export async function getMapAllLocations(signal?: AbortSignal) {
  const locations: FilmLocation[] = [];
  const limit = 50;

  for (let offset = 0; ; offset += limit) {
    const path = `/film-locations?limit=${limit}&offset=${offset}`;
    const page = await request<{ locations: FilmLocation[]; has_more: boolean }>(path, { signal });
    if (!Array.isArray(page.locations) || typeof page.has_more !== 'boolean') {
      throw new Error('Некорректный ответ о местах фильма');
    }
    locations.push(...page.locations);
    if (!page.has_more) return locations;
    if (page.locations.length !== limit) {
      throw new Error('Некорректная порция мест на карте');
    }
  }
}

async function getLocations(path: string, signal?: AbortSignal) {
  const data = await request<{ locations: FilmLocation[] }>(
    path,
    { signal },
  );
  if (!Array.isArray(data.locations)) throw new Error('Некорректный ответ о местах фильма');
  return data.locations;
}
