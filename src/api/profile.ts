/**
 * Authenticated profile, password and multipart avatar operations.
 * @module
 */
import { request } from './http.js';
import type { Account } from '../services/offline-storage.js';

/**
 * Film entry used in profile favorites and ratings. The personal score is optional.
 */
export interface ProfileFilm {
  id: number;
  title: string;
  year: number;
  type: string;
  age_limit: number;
  genres: string;
  poster: string | null;
  average: number;
  score?: number;
}

/**
 * Account profile with favorites, personal ratings and the review count.
 */
export interface Profile {
  user: Account & { created_at: string };
  favorites: ProfileFilm[];
  ratings: ProfileFilm[];
  reviews: number;
  latest_review?: { film_id: number; film_title: string; title: string; content: string; score: number };
}

/**
 * Reads the current account profile.
 *
 * @returns Profile data, including favorites and ratings.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export const getProfile = () => request<Profile>('/me/profile');

/**
 * Saves the current account name and email.
 *
 * @param username - New public account name.
 * @param email - New email address.
 * @returns An object containing the updated account.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 * @throws {ApiError} With status 409 when a name or email is already taken.
 */
export const updateProfile = (username: string, email: string) =>
  request<{ user: Account }>('/me/profile', { method: 'PUT', body: { username, email } });

/**
 * Changes the password of the account identified by its session cookie.
 *
 * @param current - Current password as entered by the user.
 * @param next - New password satisfying the server rules.
 * @returns The API acknowledgement after a successful update.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 * @throws {ApiError} With status 400 for a wrong current password or invalid new password, or 409 for a
 *   concurrent update.
 */
export const changePassword = (current, next) =>
  request('/me/password', { method: 'PUT', body: { current_password: current, new_password: next } });

/**
 * Reads the current account avatar URL.
 *
 * @returns The signed URL, or an empty string when no avatar is assigned (HTTP 204).
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function getMyAvatar() {
  const { url } = await request<{ url?: string }>('/me/avatar');
  return url ?? '';
}

/**
 * Uploads the current account avatar using the avatar multipart field.
 *
 * @param file - Image File selected by the user.
 * @returns The decoded upload response.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export function uploadAvatar(file) {
  const body = new FormData();
  body.append('avatar', file);
  return request('/me/avatar', { method: 'PUT', body });
}
