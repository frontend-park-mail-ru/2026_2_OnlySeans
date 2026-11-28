import { permits, base, installScopeDialog, message, render, report, scopeOptions, scopes, type Resource, type Resources, type View } from './ui.js';
import { runtimeKeys, scopeTitles } from './builtins.js';
import { loadResources, mergeResources, type CatalogRow, catalogScopeNames } from './resources.js';
import { stringifyJson } from './json.js';
import template from './list.hbs';

const limit = 50;
const rowsTemplate = `<table>
  <thead><tr><th>Ключ</th><th>Название</th>{{#if flags}}<th>Тип</th>{{/if}}<th>Значение</th><th>Источник</th></tr></thead>
  <tbody>{{#each items}}<tr>
    <td><a href="{{href}}" data-admin-link>{{scope}}.{{key}}</a></td>
    <td>{{title}}</td>{{#if ../flags}}<td>{{type}}</td>{{/if}}
    <td><code>{{summary}}</code></td><td>{{#if saved}}Сохранено · v{{version}}{{else}}По умолчанию{{/if}}</td>
  </tr>{{/each}}</tbody>
</table>`;

function summary(row: CatalogRow) {
  if (row.kind === 'flags' && row.saved) {
    const flag = row.value as Resource;
    return flag.enabled ? `Включён · ${flag.rollout_percent}%` : 'Выключен';
  }
  if (typeof row.value === 'boolean') return row.value ? 'Включён' : 'Выключен';
  return stringifyJson(row.value);
}

export async function resourceList(view: View, kind: Resources, includeDefaults: boolean) {
  const flags = kind === 'flags';
  render(view.root, template, { flags, canCreate:permits(view,flags?'flag':'config','create'),canCreateScope:permits(view,'scope','create'), newPath: `${base}/${kind}/new`, newLabel: flags ? 'Создать флаг' : 'Создать параметр' });
  const search = view.root.querySelector<HTMLInputElement>('[type="search"]');
  const select = view.root.querySelector('select');
  const status = view.root.querySelector('#oc-list-status');
  const scopeStatus = view.root.querySelector('#oc-scope-status');
  const rows = view.root.querySelector<HTMLElement>('[data-rows]');
  const prev = view.root.querySelector<HTMLButtonElement>('#oc-prev');
  const next = view.root.querySelector<HTMLButtonElement>('#oc-next');
  let offset = Number(view.url.searchParams.get('offset'));
  if (!Number.isSafeInteger(offset) || offset < 0) offset = 0;
  let selected = view.url.searchParams.get('scope') || '';
  search.value = view.url.searchParams.get('q') || '';
  if (view.url.searchParams.has('created')) message(scopeStatus, 'Запись создана.');
  if (view.url.searchParams.has('deleted')) message(scopeStatus, 'Сохранённая запись удалена.');
  const scopeNames = new Map<string, string>();
  const setScopes = () => scopeOptions(select, [...scopeNames].map(([name, title]) => ({name, title})), 'Все области', selected);
  let records: CatalogRow[] = [];
  let ready = false;

  function paint() {
    if (!ready) return;
    const q = search.value.trim();
    const term = q.toLocaleLowerCase('ru');
    const filtered = records.filter(row => (!selected || row.scope === selected) &&
      (!term || [row.scope + '.' + row.key, row.title].some(text => text?.toLocaleLowerCase('ru').includes(term))));
    if (offset >= filtered.length) offset = 0;
    view.url.search = '';
    if (q) view.url.searchParams.set('q', q);
    if (selected) view.url.searchParams.set('scope', selected);
    if (offset) view.url.searchParams.set('offset', String(offset));
    view.replaceUrl(view.url);
    const page = filtered.slice(offset, offset + limit);
    if (page.length) render(rows, rowsTemplate, { flags, items: page.map(row => ({
      ...row, summary: summary(row), type: row.kind === 'flags' ? 'Фича-флаг' : 'Логический параметр',
    })) });
    else rows.replaceChildren();
    message(status, page.length ? `${offset+1}–${offset+page.length} из ${filtered.length}` : selected && !term ? 'В этой области пока нет ' + (flags ? 'флагов или переключателей.' : 'параметров.') : 'Записей не найдено.');
    prev.disabled = offset === 0;
    next.disabled = offset + page.length >= filtered.length;
  }
  const reset = () => { offset = 0; paint(); };
  search.oninput = reset;
  select.onchange = () => { selected = select.value; reset(); };
  view.root.querySelector('form').onsubmit = e => { e.preventDefault(); reset(); };
  prev.onclick = () => { offset = Math.max(0, offset-limit); paint(); };
  next.onclick = () => { offset += limit; paint(); };
  installScopeDialog(view, created => {
    scopeNames.set(created.name, created.title);
    selected = created.name;
    setScopes(); reset();
    message(scopeStatus, 'Область создана.');
  });
  prev.disabled = next.disabled = true;
  message(status, 'Загрузка…');
  try {
    const [configs, toggles, areas, catalog] = await Promise.all([
      loadResources(view, 'configs'), flags ? loadResources(view, 'flags') : [], scopes(view),
      catalogScopeNames(view, includeDefaults),
    ]);
    if (view.signal.aborted) return;
    const merged = mergeResources(configs, toggles, includeDefaults ? runtimeKeys : []);
    records = [...merged.values()].filter(row => row.kind === kind ||
      (flags && row.kind === 'configs' && typeof row.value === 'boolean'));
    records.sort((a,b) => a.scope.localeCompare(b.scope) || a.key.localeCompare(b.key));
    for (const [name,title] of catalog) scopeNames.set(name,title);
    for (const area of areas) scopeNames.set(area.name, area.title);
    for (const row of records) if (!scopeNames.has(row.scope)) scopeNames.set(row.scope,(includeDefaults && scopeTitles[row.scope]) || row.scope);
    if (selected && !scopeNames.has(selected)) scopeNames.set(selected, selected);
    setScopes();
    ready = true;
    paint();
  } catch (error) {
    report(status, error, view.signal);
  }
}
