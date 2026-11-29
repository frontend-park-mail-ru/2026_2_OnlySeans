/** Pixel restoration for routes without a virtual feed, including asynchronous calendar/profile pages. @module */
const positions = new Map<string, number>();
let current = '';
let stop = () => {};
const path = () => location.pathname + location.search;

/** Records the departing route without overwriting the target entry during a popstate event. */
export function rememberRouteScroll() {
  if (!current) return;
  positions.delete(current);
  positions.set(current, window.scrollY);
  if (positions.size > 30) positions.delete(positions.keys().next().value);
  if (current === path()) {
    try { history.replaceState({ ...history.state, routeScroll: window.scrollY }, ''); } catch { /* Memory still supports returns. */ }
  }
}

/** Restores regular pages until user input, deferring card-based positioning to virtual feeds. */
export function restoreRouteScroll(content: HTMLElement, restore: boolean) {
  stop();
  current = path();
  if (!restore) return;
  const top = positions.get(current) ?? history.state?.routeScroll ?? 0;
  const observer = new ResizeObserver(() => apply());
  const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
  const cancel = () => {
    observer.disconnect();
    inputs.forEach(event => window.removeEventListener(event, cancel));
  };
  const apply = () => {
    if (!content.isConnected || content.querySelector('.virtual-list')) { cancel(); return; }
    window.scrollTo({ top, behavior: 'instant' });
  };
  stop = cancel;
  inputs.forEach(event => window.addEventListener(event, cancel, { passive: true }));
  observer.observe(content);
  apply();
}
