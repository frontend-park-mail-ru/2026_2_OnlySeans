import { store } from '../core/store.js';
import { authPath, getReturnPath } from '../services/auth-return.js';
import { beginFeedVisit } from '../services/feed-state.js';
import { rememberRouteScroll, restoreRouteScroll } from '../services/navigation-scroll.js';

/** Resolves internal links and browser history while keeping the shared layout mounted across page changes. */
export class Router {
  readonly notFound;
  #routes;
  #layouts;
  #root;
  #checkSession;
  #layout = null;
  #layoutName = null;
  #visit = 0;

  constructor({ routes, layouts, notFound, root, checkSession }) {
    this.#routes = routes.map((route) => ({ ...route, pattern: toPattern(route.path) }));
    this.#layouts = layouts;
    this.notFound = notFound;
    this.#root = root;
    this.#checkSession = checkSession;
    this.navigate = this.navigate.bind(this);
  }

  start() {
    history.scrollRestoration = 'manual';
    document.addEventListener('click', (event) => this.#onLinkClick(event));
    window.addEventListener('popstate', () => this.#render({ restore: true }));
    window.addEventListener('pagehide', rememberRouteScroll);
    window.addEventListener('beforeunload', rememberRouteScroll);
    this.#render({ restore: !!(history.state?.virtualFeeds || history.state?.routeScroll) });
  }

  navigate(path, { replace = false, restore = false, preserveScroll = false } = {}) {
    rememberRouteScroll();
    const target = new URL(path, location.href);
    const isAuth = (pathname) => pathname === '/login' || pathname === '/register';
    if (isAuth(location.pathname) && isAuth(target.pathname)) replace = true;
    // Keep the source entry across filters and tabs so Back returns to the actual calling page.
    const previous = history.state?.pageReturn;
    const samePage = location.pathname === target.pathname &&
      (target.pathname !== '/profile' || new URLSearchParams(location.search).get('edit') === target.searchParams.get('edit'));
    let pageReturn = null;
    if (replace) pageReturn = previous;
    else if (samePage && previous) pageReturn = { ...previous, steps: previous.steps + 1 };
    else if (!samePage && !isAuth(location.pathname)) {
      pageReturn = { href: location.pathname + location.search + location.hash, steps: 1 };
    }
    if (replace) history.replaceState({ pageReturn }, '', path);
    else history.pushState({ pageReturn }, '', path);

    this.#render({ toTop: !preserveScroll && !restore && !replace && !location.hash, restore });
  }

  refresh() {
    this.#render({ restore: true });
  }

  #onLinkClick(event) {
    const link = event.target.closest('a[data-link]');
    if (!link || event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.target) return;
    const url = new URL(link.href);
    if (url.origin !== location.origin) return;
    event.preventDefault();
    if (link.hasAttribute('data-page-back')) {
      const source = history.state?.pageReturn;
      if (source && source.href === url.pathname + url.search + url.hash && source.steps > 0) {
        history.go(-source.steps);
        return;
      }
      // Direct links to films and people may carry a catalogue, genre or search return context.
      const detail = this.#root.querySelector('.film-page .back-link, .person-page .back-link');
      this.navigate(detail?.getAttribute('href') || link.getAttribute('href'), { replace: true, restore: true });
      return;
    }
    this.navigate(`${url.pathname}${url.search}${url.hash}`, { restore: link.classList.contains('back-link') });
  }

  #match(pathname) {
    const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
    for (const route of this.#routes) {
      const found = path.match(route.pattern.regex);
      if (found) {
        try {
          const params = Object.fromEntries(
            route.pattern.keys.map((key, index) => [key, decodeURIComponent(found[index + 1])]),
          );
          return { route, params };
        } catch (error) {
          if (error instanceof URIError) return { route: this.notFound, params: {} };
          throw error;
        }
      }
    }
    return { route: this.notFound, params: {} };
  }

  async #render({ toTop = false, restore = false } = {}) {
    rememberRouteScroll();
    const visit = ++this.#visit;
    const { route, params } = this.#match(location.pathname);
    if (route.path === '/profile' && location.hash === '#profile-discussions' && !location.search) {
      history.replaceState(history.state, '', '/profile?tab=discussions');
    }
    const here = `${location.pathname}${location.search}`;

    if (route.redirect) {
      this.navigate(`${route.redirect}${location.search}`, { replace: true });
      return;
    }

    if (route.access === 'user' && this.#checkSession) {
      await this.#checkSession();
      if (visit !== this.#visit) return;
    }

    const user = store.get('user');

    if (route.access === 'user' && !user) {
      this.navigate(authPath('login', here), { replace: true });
      return;
    }
    if (route.access === 'guest' && user) {
      this.navigate(getReturnPath() || '/', {
        replace: true,
      });
      return;
    }

    const page = new route.page({
      ...route.props,
      params,
      query: new URLSearchParams(location.search),
      navigate: this.navigate,
    });


    const layoutName = route.layout || 'app';
    if (layoutName !== this.#layoutName) {
      this.#layout?.destroy();
      this.#layout = new this.#layouts[layoutName]({ navigate: this.navigate });
      this.#layoutName = layoutName;
      this.#root.replaceChildren(this.#layout.render());
    }
    beginFeedVisit(restore);
    let mobileBack = route.mobileBack;
    if (mobileBack === '/profile' && !user) mobileBack = '/';
    if (route.path === '/profile' && page.props.query.get('edit') === '1') mobileBack = '/profile';
    this.#layout.show(page, { toTop, restore, mobileBack: mobileBack && (history.state?.pageReturn?.href || mobileBack) });
    restoreRouteScroll(this.#root.querySelector('.app-layout__content'), restore);
  }
}

function toPattern(path) {
  const keys = [];
  const source = path.replace(/:(\w+)/g, (_, key) => {
    keys.push(key);
    return '([^/]+)';
  });
  return { regex: new RegExp(`^${source}$`), keys };
}
