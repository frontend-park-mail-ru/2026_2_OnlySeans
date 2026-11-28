import {
  base,
  installScopeDialog,
  message,
  render,
  report,
  scopes,
  type Resource,
  type View,
} from './ui.js';
import { runtimeKeys, scopeTitles } from './builtins.js';
import { stringifyJson } from './json.js';

import { loadResources, mergeResources, type Entry, type CatalogRow } from './resources.js';
declare const __PRODUCT_CATALOG__: Entry[];
const labels: Record<string, string> = {
  configs: 'Параметр',
  flags: 'Фича-флаг',
  YAML: 'Файл настроек',
  Go: 'Константа Go',
  TypeScript: 'Данные фронтенда',
  SQL: 'Справочник',
};
const names: Record<string, string> = {
  genres: 'Жанры',
  countries: 'Страны',
  films: 'Фильмы и сериалы',
  collections: 'Подборки',
  collection_films: 'Состав подборок',
  people: 'Персоны',
  roles: 'Роли',
  permissions: 'Разрешения',
  role_types: 'Профессии в кино',
  role_permissions: 'Права ролей',
  film_genres: 'Жанры фильмов',
  film_countries: 'Страны производства',
  film_people: 'Съёмочные группы',
  similar_films: 'Похожие фильмы',
  film_releases: 'Даты выхода',
  seasons: 'Сезоны',
  episodes: 'Эпизоды',
};
const relatedSettings: Record<string, string> = {
  collections: 'collection_visibility',
  countries: 'country_visibility',
  film_countries: 'country_visibility',
  collection_films: 'collection_contents',
};
const layout = `<div class="oc-heading"><h1>{{title}}</h1><div class="oc-actions">{{#if areas}}<button class="cat-primary" id="oc-scope-new" type="button">+ Создать область</button>{{else}}<a class="cat-action" href="/OnlyAdmin/flags/new" data-admin-link>Создать флаг</a><a class="cat-primary" href="/OnlyAdmin/configs/new" data-admin-link>+ Создать параметр</a>{{/if}}</div></div>
<form class="cat-tools" role="search"><label>Поиск<input type="search" placeholder="Название, ключ или значение" autocomplete="off"></label>
<label {{#if areas}}hidden{{/if}}>Область<select name="scope"></select></label>
<label>Управление<select name="mode"><option value="">Все записи</option><option value="dynamic">Настраивается онлайн</option><option value="code">Только просмотр</option></select></label>
<label>Тип<select name="kind"><option value="">Все типы</option><option value="configs">Параметры</option><option value="flags">Фича-флаги</option><option>YAML</option><option>Go</option><option>TypeScript</option><option>SQL</option></select></label></form>
<div role="status" class="cat-meta"></div><div data-results></div><div class="cat-pager"><button type="button" data-prev>← Назад</button><button type="button" data-next>Далее →</button></div>`;
const cards = `<div class="cat-areas">{{#each items}}<a class="cat-area" href="{{href}}" data-admin-link><strong>{{title}}</strong><code>{{scope}}</code><small>Записей: {{count}}</small></a>{{/each}}</div>`;
const rows = `<div class="cat-list">{{#each items}}<article><details><summary>
<div class="cat-name"><strong>{{heading}}</strong><small>{{subtitle}}</small></div><span class="cat-tag {{#if kind}}cat-dynamic{{/if}}">{{label}}</span>
<code class="cat-value">{{preview}}</code></summary><div class="cat-detail"><strong>{{valueLabel}}</strong>
{{#if samples}}<ul class="cat-samples">{{#each samples}}<li>{{this}}</li>{{/each}}</ul><details><summary>Все поля · JSON</summary><pre>{{full}}</pre></details>{{else}}<pre>{{full}}</pre>{{/if}}
{{#if builtin}}<p>По умолчанию: <code>{{builtin}}</code></p>{{/if}}<small>{{source}}</small></div></details>
{{#if href}}<a class="cat-action" href="{{href}}" data-admin-link>{{action}} →</a>{{/if}}</article>{{/each}}</div>`;

export async function catalog(view: View, areas: boolean) {
  render(view.root, layout, { title: areas ? 'Области проекта' : 'Каталог настроек', areas });
  const status = view.root.querySelector<HTMLElement>('[role=status]');
  const results = view.root.querySelector<HTMLElement>('[data-results]');
  const search = view.root.querySelector<HTMLInputElement>('input');
  const scope = view.root.querySelector<HTMLSelectElement>('[name=scope]');
  const mode = view.root.querySelector<HTMLSelectElement>('[name=mode]');
  const kind = view.root.querySelector<HTMLSelectElement>('[name=kind]');
  const prev = view.root.querySelector<HTMLButtonElement>('[data-prev]');
  const next = view.root.querySelector<HTMLButtonElement>('[data-next]');
  prev.disabled = next.disabled = true;
  message(status, 'Загружаем каталог…');
  try {
    const [statics, dbScopes, configs, flags] = await Promise.all([
      view.api<Entry[]>('/catalog', { signal: view.signal }),
      scopes(view),
      loadResources(view, 'configs'),
      loadResources(view, 'flags'),
    ]);
    if (view.signal.aborted) return;
    const titles = new Map(dbScopes.map((s) => [s.name, s.title]));
    const scopeTitle = (s: string) => titles.get(s) || scopeTitles[s] || s;
    const dynamic = mergeResources(configs, flags, runtimeKeys);
    const ordering = ['SQL', 'YAML', 'TypeScript', 'Go'];
    const entries: CatalogRow[] = [
      ...dynamic.values(),
      ...[...statics, ...__PRODUCT_CATALOG__].sort(
        (a, b) =>
          ordering.indexOf(a.group) - ordering.indexOf(b.group) || a.key.localeCompare(b.key),
      ),
    ];
    const allScopes = [...new Set([...titles.keys(), ...entries.map((r) => r.scope)])].sort(
      (a, b) => scopeTitle(a).localeCompare(scopeTitle(b), 'ru'),
    );
    scope.replaceChildren(
      new Option('Все области', ''),
      ...allScopes.map((s) => new Option(scopeTitle(s) + ' · ' + s, s)),
    );
    const formatted = entries.map((r) => {
      const full = stringifyJson(r.value, 2) ?? 'null';
      const key = r.scope + '.' + r.key;
      const heading = r.title || (r.group === 'SQL' ? names[r.key] : undefined) || r.key;
      const related = r.group === 'SQL' && dynamic.get('configs/frontend.' + relatedSettings[r.key]);
      const preview =
        r.kind === 'flags' && r.saved
          ? (r.value as Resource).enabled
            ? `Включён · ${(r.value as Resource).rollout_percent}%`
            : 'Выключен'
          : Array.isArray(r.value) && r.value.length
            ? `Элементов: ${r.value.length}`
            : (stringifyJson(r.value) ?? 'null');
      const valueLabel = r.kind
        ? r.saved
          ? 'Сохранённое значение'
          : 'Значение по умолчанию'
        : 'Значение в исходниках';
      const samples =
        r.group === 'SQL' && Array.isArray(r.value)
          ? r.value
              .map(
                (x) =>
                  x?.title ||
                  x?.name ||
                  x?.original_name ||
                  [x?.first_name, x?.last_name].filter(Boolean).join(' ') ||
                  x?.code,
              )
              .filter(Boolean)
          : [];
      return {
        ...r,
        ...(related ? { href: related.href, action: 'Настроить витрину' } : {}),
        heading,
        samples,
        subtitle: r.group === 'TypeScript' ? r.source : key,
        full,
        preview,
        label: (labels[r.group] || r.group) + (r.kind && !r.saved ? ' · по умолчанию' : ''),
        valueLabel,
        match: [key, heading, scopeTitle(r.scope), r.source, r.group, full]
          .join(' ')
          .toLocaleLowerCase('ru'),
      };
    });
    const params = view.url.searchParams;
    search.value = params.get('q') || '';
    scope.value = params.get('scope') || '';
    mode.value = params.get('mode') || '';
    kind.value = params.get('kind') || '';
    let page = Math.max(0, Math.floor(Number(params.get('page')) || 0));
    function paint() {
      const q = search.value.trim().toLocaleLowerCase('ru');
      const filtered = formatted.filter(
        (r) =>
          (!mode.value || (mode.value === 'dynamic') === !!r.kind) &&
          (!kind.value || kind.value === r.group) &&
          (areas || !scope.value || r.scope === scope.value) &&
          (!q || r.match.includes(q)),
      );
      const counts = new Map<string, number>();
      for (const r of filtered) counts.set(r.scope, (counts.get(r.scope) || 0) + 1);
      const groups = allScopes.filter(
        (s) =>
          counts.has(s) ||
          (!mode.value &&
            !kind.value &&
            (!q || (s + ' ' + scopeTitle(s)).toLowerCase().includes(q))),
      );
      const total = areas ? groups.length : filtered.length;
      const size = 15;
      page = Math.max(0, Math.min(page, Math.ceil(total / size) - 1));
      const start = page * size;
      if (areas)
        render(results, cards, {
          items: groups
            .slice(start, start + size)
            .map((s) => ({
              scope: s,
              title: scopeTitle(s),
              count: counts.get(s) || 0,
              href:
                base +
                '/catalog?' +
                new URLSearchParams({
                  scope: s,
                  ...(mode.value ? { mode: mode.value } : {}),
                  ...(kind.value ? { kind: kind.value } : {}),
                }),
            })),
        });
      else render(results, rows, { items: filtered.slice(start, start + size) });
      message(
        status,
        total
          ? `${areas ? 'Области' : 'Записи'} ${start + 1}–${Math.min(start + size, total)} из ${total}`
          : 'Совпадений нет. Измените поиск или фильтры.',
      );
      prev.disabled = page === 0;
      next.disabled = start + size >= total;
      view.url.search = '';
      for (const [k, v] of [
        ['q', search.value],
        ['scope', areas ? '' : scope.value],
        ['mode', mode.value],
        ['kind', kind.value],
        ['page', page ? String(page) : ''],
      ])
        if (v) view.url.searchParams.set(k, v);
      view.replaceUrl(view.url);
    }
    const reset = () => {
      page = 0;
      paint();
    };
    search.oninput = reset;
    scope.onchange = reset;
    mode.onchange = reset;
    kind.onchange = reset;
    if (areas)
      installScopeDialog(view, (created) =>
        view.go(base + '/catalog?scope=' + encodeURIComponent(created.name)),
      );
    view.root.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      reset();
    };
    prev.onclick = () => {
      page--;
      paint();
    };
    next.onclick = () => {
      page++;
      paint();
    };
    paint();
  } catch (error) {
    report(status, error, view.signal);
  }
}
