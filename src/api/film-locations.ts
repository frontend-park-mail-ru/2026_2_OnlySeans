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

export function getPublishedLocations(signal?: AbortSignal) {
  return getLocations('/film-locations', signal);
}

async function getLocations(path: string, signal?: AbortSignal) {
  const data = await request<{ locations: FilmLocation[] }>(
    path,
    { signal },
  );
  if (!Array.isArray(data.locations)) throw new Error('Некорректный ответ о местах фильма');
  return data.locations;
}
