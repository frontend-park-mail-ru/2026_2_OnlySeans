/**
 * Local return destinations used by login and registration links.
 * @module
 */
const isAuthPage = (path) => /^\/(login|register)(\/|$)/.test(path);

/**
 * Validates returnTo from the current URL and rejects foreign or authentication destinations.
 *
 * @returns A local path including its query and hash, or null.
 */
export function getReturnPath() {
  const raw = new URLSearchParams(location.search).get('returnTo');
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return null;
  const url = new URL(raw, location.origin);
  if (url.origin !== location.origin || isAuthPage(url.pathname)) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Builds a login or registration URL with an optional return destination.
 *
 * @param mode - login or register.
 * @param returnTo - Local destination, defaulting to the validated current returnTo.
 * @returns An authentication route with the destination encoded as a query parameter.
 */
export const authPath = (mode, returnTo = getReturnPath()) =>
  returnTo ? `/${mode}?${new URLSearchParams({ returnTo })}` : `/${mode}`;

/**
 * Builds a login URL that returns to the current pathname and search parameters.
 *
 * @returns The local login route.
 */
export const loginPathHere = () => authPath('login', `${location.pathname}${location.search}`);
