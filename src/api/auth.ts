/**
 * Session gateway calls. Requests include cookies and use SESSION_API_URL.
 * @module
 */
import { ApiError, request } from './http.js';
import { SESSION_API_URL } from '../config.js';
import { HttpStatus } from './errors.js';
import type { Account } from '../services/offline-storage.js';

/**
 * Reads the account associated with the session cookie.
 *
 * @returns The account, or null for a guest or an HTTP 401 response.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function fetchCurrentUser() {
  try {
    const data = await request<{ user?: Account }>('/authorised', { origin: SESSION_API_URL });
    return data.user || null;
  } catch (error) {
    if (error instanceof ApiError && error.status === HttpStatus.UNAUTHORIZED) return null;
    throw error;
  }
}

interface Credentials {
  email: string;
  password: string;
}

/**
 * Authenticates credentials and lets the browser receive the session cookie.
 *
 * @param credentials - Email and password to verify.
 * @returns The authenticated account.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export const login = async ({ email, password }: Credentials) =>
  (await request<{ user: Account }>('/login', { origin: SESSION_API_URL, method: 'POST', body: { email, password } })).user;

/**
 * Creates an account and receives its initial session cookie.
 *
 * @param credentials - Email, username and password accepted by the registration API.
 * @returns The registered account.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export const register = async ({ email, username, password }: Credentials & { username: string }) =>
  (await request<{ user: Account }>('/register', { origin: SESSION_API_URL, method: 'POST', body: { email, username, password } })).user;

/**
 * Ends the current server session.
 *
 * @returns The decoded API acknowledgement.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export const logout = () => request('/logout', { origin: SESSION_API_URL, method: 'POST' });

/**
 * Updates identity through the legacy /me endpoint.
 *
 * @param profile - New email and username.
 * @returns The updated account.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export const updateProfile = async ({ email, username }: Pick<Account, 'email' | 'username'>) =>
  (await request<{ user: Account }>('/me', { method: 'PUT', body: { email, username } })).user;
