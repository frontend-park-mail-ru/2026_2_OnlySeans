import '../styles/tokens.css';
import '../styles/base.css';
import './admin.css';
import { ApiError, request } from '../api/http.js';
import { authPath } from '../services/auth-return.js';
import { rollouts } from './rollouts.js';
import { permissions } from './permissions.js';
import { audit } from './audit.js';
import { editor } from './editor.js';
import { adminJson } from './json.js';
import { resourceList } from './list.js';
import { base, render, permits, type Grant, type View } from './ui.js';
import shell from './shell.hbs';
import { permittedAreas } from './permitted-areas.js';
import { catalog } from './catalog.js';
import { administrators } from './administrators.js';

if (
  /^\/(?:onlineconf|onlyadmin)(?:\/|$)/i.test(location.pathname) &&
  !location.pathname.startsWith('/OnlyAdmin/')
) {
  history.replaceState(
    null,
    '',
    '/OnlyAdmin' +
      (location.pathname.replace(/^\/[^/]+/, '') || '/') +
      location.search +
      location.hash,
  );
}
const root = document.getElementById('onlineconf');
let controller = new AbortController();
type AdminIdentity = { id: number; username: string; role: string };
let hasChanges = () => false;
let current = location.pathname + location.search;

const accessTemplate = `<main class="oc-access oc-panel">
  <h1 class="logo">{{> brand}}</h1>
  {{> status text=message canRetry=retry}}
  {{#if login}}{{> button variant="primary" href=login text="Войти в Frame"}}{{/if}}
  <a href="/">В кинотеатр</a>
</main>`;

function access(message: string, options = {}) {
  render(root, accessTemplate, { message, ...options });
  root.querySelector('.status-message__retry')?.addEventListener('click', () => void show());
}

function deny(status: number) {
  controller.abort();
  hasChanges = () => false;
  if (status === 401) {
    access('Войдите в Frame, чтобы открыть OnlyAdmin.', { login: authPath('login', current) });
  } else {
    access('У вашей учётной записи нет доступа к OnlyAdmin.');
  }
}

const api: typeof request = async (path, options) => {
  try {
    return await request(`/onlineconf/admin${path}`, { ...options, json: adminJson });
  } catch (error) {
    if (
      !options?.signal?.aborted &&
      error instanceof ApiError &&
      (error.status === 401 || (error.status === 403 && path === '/me'))
    ) {
      deny(error.status);
    }
    throw error;
  }
};

function go(path: string, replace = false) {
  if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
  void show();
}

async function show() {
  controller.abort();
  controller = new AbortController();
  hasChanges = () => false;
  current = location.pathname + location.search;
  const { signal } = controller;
  access('Проверяем доступ…');
  let user: AdminIdentity;
  try {
    const identity = await api<AdminIdentity>('/me', { signal });
    if (signal.aborted) return;
    if (!identity?.id || !['admin', 'superadmin', 'scoped'].includes(identity.role))
      return deny(403);
    user = identity;
  } catch {
    if (!signal.aborted)
      access('Не удалось проверить доступ. Попробуйте ещё раз.', { retry: true });
    return;
  }
  const scoped = user.role === 'scoped';
  const url = new URL(location.href);
  if (url.pathname === base || url.pathname === `${base}/`)
    return go(scoped ? base + '/configs' : base + '/catalog', true);
  const path = url.pathname.replace(/\/$/, '');
  const route = path.match(/^\/OnlyAdmin\/(configs|flags)(?:\/(new|[1-9]\d*))?$/);
  const kind = route?.[1] === 'flags' ? 'flags' : 'configs';
  const auditRoute = path === `${base}/audit`;
  const catalogue = path === `${base}/catalog`;
  const areas = path === `${base}/areas`;
  const manage = path === `${base}/administrators`;
  const superadmin = user.role === 'superadmin';
  render(root, shell, {
    scoped,
    rollouts: path === base + '/rollouts',
    rights: path === base + '/access',
    user,
    catalogue,
    areas,
    manage,
    superadmin,
    configs: !!route && kind === 'configs',
    flags: !!route && kind === 'flags',
    audit: auditRoute,
  });
  const view: View = {
    root: root.querySelector('main'),
    url,
    signal: controller.signal,
    api,
    go,
    replaceUrl: (next) => {
      current = next.pathname + next.search;
      history.replaceState(null, '', current);
    },
    guard: (handler) => {
      hasChanges = handler;
    },
  };
  if (scoped) {
    if (catalogue || manage || auditRoute || path === base + '/access') {
      view.root.textContent = 'Нет доступа к этому разделу.';
      return;
    }
    try {
      view.grants = await api<Grant[]>('/governance/my-grants', { signal: view.signal });
    } catch {
      if (!view.signal.aborted) view.root.textContent = 'Не удалось получить права доступа.';
      return;
    }
    if (view.signal.aborted) return;
    const hasAreas = permits(view, 'scope', 'read') || permits(view, 'scope', 'create');
    const areaLink = root.querySelector<HTMLAnchorElement>('[data-scoped-areas]');
    if (areaLink) areaLink.hidden = !hasAreas;
    if (areas) {
      if (hasAreas) return permittedAreas(view);
      view.root.textContent = 'Нет доступа к этому разделу.';
      return;
    }
    if (route?.[2] === 'new' && !permits(view, kind === 'flags' ? 'flag' : 'config', 'create')) {
      view.root.textContent = 'Нет права на создание в этом разделе.';
      return;
    }
  }
  if (path === base + '/rollouts') return rollouts(view, superadmin, !scoped);
  if (path === base + '/access' && superadmin) return permissions(view);
  if (manage) {
    if (superadmin) return administrators(view, user.id);
    view.root.textContent = 'Назначать администраторов может только суперадмин.';
    return;
  }
  if (catalogue || areas) return catalog(view, areas);
  if (auditRoute) return audit(view);
  if (route?.[2]) return editor(view, kind, route[2], !scoped);
  if (route) return resourceList(view, kind, !scoped);
  view.root.textContent = 'Страница OnlyAdmin не найдена.';
}

document.addEventListener('click', (event) => {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  const link = (event.target as Element).closest<HTMLAnchorElement>(
    'a[data-admin-link], a[data-link]',
  );
  if (!link || link.origin !== location.origin || !link.pathname.startsWith(`${base}/`)) return;
  event.preventDefault();
  if (canLeave()) go(link.pathname + link.search);
});

const canLeave = () => !hasChanges() || window.confirm('Уйти без сохранения изменений?');

window.addEventListener('popstate', () => {
  if (canLeave()) void show();
  else history.pushState(null, '', current);
});

window.addEventListener('beforeunload', (event) => {
  if (hasChanges()) event.preventDefault();
});

void show();
