/** Captures public API responses fetched before the first service worker takes control. @module */
import policy from '../config/public-cache.json';

declare const __SW_ENABLED__: boolean;
const publicApi = new RegExp(policy.apiPattern);

/** Matches the worker's public, same-origin API allowlist; session and account reads are excluded. */
export function isPublicApi(url: URL) {
  return url.origin === window.location.origin && publicApi.test(url.pathname);
}

/** Takes the decision before fetch, including requests that finish after clients.claim(). */
export function needsFirstVisitCache() {
  return typeof __SW_ENABLED__ !== 'undefined' && __SW_ENABLED__ &&
    'caches' in window && 'serviceWorker' in navigator && !navigator.serviceWorker.controller;
}

/** Persists the original anonymous response before exposing its data, without repeating the request. */
export async function cacheFirstVisitResponse(url: URL, response: Response) {
  if (!isPublicApi(url)) return;
  try {
    if (response.status === 404 || response.status === 410) {
      await (await caches.open(policy.name)).delete(url.href);
    } else if (response.status === 200 && response.headers.get('Content-Type')?.includes('application/json') &&
        !/no-store|private/i.test(response.headers.get('Cache-Control') || '')) {
      const cache = await caches.open(policy.name);
      await cache.put(url.href, response.clone());
      const keys = await cache.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - policy.limit)).map(key => cache.delete(key)));
    }
  } catch { /* Cache restrictions or quota must not prevent an online read. */ }
}
