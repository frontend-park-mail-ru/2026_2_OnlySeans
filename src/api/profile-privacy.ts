import { request } from './http.js';
import type { ProfileFilm } from './profile.js';

export interface ProfileIdentity {
  id: number;
  username: string;
  avatar_filename?: string;
  is_private: boolean;
}

export interface ProfileSectionPage {
  entries: {
    film: ProfileFilm;
    review?: { id: number; title: string; content: string; contains_spoilers: boolean; version: number; created_at: string };
  }[];
  total: number;
}

export const profileSections = [
  { id: 'ratings', title: 'Оценки' },
  { id: 'watched', title: 'Просмотрено' },
  { id: 'watch-later', title: 'Смотреть позже' },
  { id: 'favorites', title: 'Избранное' },
  { id: 'reviews', title: 'Отзывы' },
] as const;

export const getProfileIdentity = (id: number, signal: AbortSignal) =>
  request<ProfileIdentity>(`/users/${id}/profile`, { signal, fresh: true });

export const getProfileSection = (id: number, section: string, offset: number, signal: AbortSignal, limit = 20) =>
  request<ProfileSectionPage>(`/users/${id}/profile/${section}`, { params: { limit, offset }, signal, fresh: true });

export const getProfilePrivacy = (signal: AbortSignal) =>
  request<{ is_private: boolean }>('/me/profile/privacy', { signal, fresh: true });

export const getProfileAvatar = (filename: string, signal: AbortSignal) =>
  request<{ url: string }>(`/avatars/${encodeURIComponent(filename)}`, { signal, fresh: true });

export const setProfilePrivacy = (isPrivate: boolean, signal: AbortSignal) =>
  request<{ is_private: boolean }>('/me/profile/privacy', { method: 'PUT', body: { is_private: isPrivate }, signal });
