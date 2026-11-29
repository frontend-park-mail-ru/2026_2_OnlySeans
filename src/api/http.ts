/**
 * JSON API transport with anonymous public reads, offset pagination and account-scoped offline reads.
 * @module
 */
import { HttpStatus } from './errors.js';
import { API_URL } from '../config.js';
import { offlineAccount, privateKey, readOffline, removeOffline, writeOffline } from '../services/offline-storage.js';
import { isPublicApi, needsFirstVisitCache, cacheFirstVisitResponse } from '../services/public-api-cache.js';

const PRIVATE_GET = /^(?:\/me\/(?:profile|library|preferences)|\/films\/\d+\/rating\/me)$/;

/**
 * Identifies network failures and temporary gateway failures eligible for offline fallback.
 *
 * @param error - Failure returned by an API call.
 * @returns Whether the failure is a TypeError or HTTP 502, 503 or 504.
 */
export function isUnavailable(error: unknown): boolean {
  return error instanceof TypeError || (error instanceof ApiError && [502, 503, 504].includes(error.status));
}

const PAGE_LIMIT = 100;

/**
 * API failure carrying the HTTP status and the server error message.
 */
export class ApiError extends Error {
  readonly status: number;

  /**
   * Creates an error without discarding the response status.
   *
   * @param status - HTTP status, including synthetic 502 for unexpected response types.
   * @param message - Server error or transport explanation.
   */
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;
/**
 * Transport settings shared by API readers and mutations. Use fresh to bypass offline fallback.
 */
export interface RequestOptions {
  origin?: string;
  method?: string;
  params?: Query;
  body?: unknown;
  signal?: AbortSignal;
  fresh?: boolean;
}

/**
 * Sends JSON or FormData, omits cookies on public reads and restores private snapshots for the same account.
 *
 * @param path - API-relative path, optionally including a query string, without the /api prefix.
 * @param options - Method, origin, query parameters, body, cancellation and fresh-read settings.
 * @param options.method - HTTP method, defaulting to GET.
 * @param options.origin - API origin, defaulting to API_URL.
 * @param options.params - Query entries, omitting null, undefined and empty string values.
 * @param options.body - JSON-serializable payload or FormData. Omit it for a bodyless request.
 * @param options.signal - Optional AbortSignal forwarded to fetch.
 * @param options.fresh - Bypasses private snapshots and asks the service worker for a fresh read.
 * @returns Parsed JSON, or an empty object for an empty response. Eligible snapshots are used on
 *   temporary failures.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 * @throws {DOMException} When the supplied signal aborts the fetch.
 */
export async function request<T = unknown>(path: string, { method = 'GET', params, body, signal, fresh = false, origin = API_URL }: RequestOptions = {}): Promise<T> {
  const url = new URL(`/api${path}`, origin);
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  });

  const accountId = offlineAccount()?.id;
  const key = !fresh && method === 'GET' && accountId !== undefined && PRIVATE_GET.test(path)
    ? privateKey(accountId, url.pathname + url.search)
    : null;

  try {
    const data = await send<T>(url, method, body, signal, fresh);
    if (key && offlineAccount()?.id === accountId) writeOffline(key, data);
    return data;
  } catch (error) {
    if (key && !signal?.aborted && offlineAccount()?.id === accountId) {
      if (isUnavailable(error)) {
        const cached = readOffline<T>(key);
        if (cached !== undefined) return cached;
      } else if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        removeOffline(key);
      }
    }
    throw error;
  }
}

async function send<T>(url: URL, method: string, body: unknown, signal: AbortSignal | undefined, fresh: boolean): Promise<T> {
  const multipart = body instanceof FormData;
  const publicRead = method === 'GET' && isPublicApi(url);
  const captureFirstVisit = publicRead && needsFirstVisitCache();
  const response = await fetch(url, {
    method,
    signal,
    credentials: publicRead ? 'omit' : 'include',
    cache: 'no-store',
    headers: {
      ...(body === undefined || multipart ? {} : { 'Content-Type': 'application/json' }),
      ...(fresh ? { 'X-Frame-Fresh': '1' } : {}),
    },
    body: multipart ? body : JSON.stringify(body),
  });

  if (captureFirstVisit) await cacheFirstVisitResponse(url, response);

  const text = response.status === HttpStatus.NO_CONTENT ? '' : await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  if (!response.ok) throw new ApiError(response.status, data.error || `HTTP ${response.status}`);
  if (response.status !== HttpStatus.NO_CONTENT && !response.headers.get('content-type')?.includes('application/json')) {
    throw new ApiError(502, 'Unexpected API response');
  }
  return data;
}

/**
 * Collects offset-based response pages until the server total is reached or a page is empty.
 *
 * @param path - API-relative collection path.
 * @param options - Request settings and a count callback returning the received record count.
 * @param offset - Initial server offset, defaulting to zero.
 * @returns Response pages in their server order.
 * @throws {ApiError} When the API rejects the request or returns an unexpected content type.
 * @throws {TypeError} When the network request fails.
 */
export async function requestPages<T extends { total: number }>(path: string, { params, signal, count }: RequestOptions & { count: (data: T) => number }, offset = 0): Promise<T[]> {
  const data = await request<T>(path, { params: { ...params, limit: PAGE_LIMIT, offset }, signal });
  const received = count(data);
  const next = offset + received;
  if (received === 0 || next >= data.total) return [data];
  return [data, ...(await requestPages(path, { params, signal, count }, next))];
}

/**
 * Resolves an API asset path against the configured API origin.
 *
 * @param path - Relative or absolute asset URL, or an absent value.
 * @returns An absolute URL, or an empty string for an absent path.
 * @throws {TypeError} When a supplied path cannot be resolved as a URL.
 */
export const assetUrl = (path?: string) => (path ? new URL(path, API_URL).href : '');
