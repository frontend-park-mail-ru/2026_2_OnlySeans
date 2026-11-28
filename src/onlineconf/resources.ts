import { base, type Page, type Resource, type Resources, type View } from './ui.js';
import { runtimeKeys, scopeTitles } from './builtins.js';
import { stringifyJson } from './json.js';

export type Entry = { scope: string; key: string; value: unknown; source: string; group: string };
export type CatalogRow = Entry & {
  title?: string;
  href?: string;
  action?: string;
  builtin?: string;
  kind?: Resources;
  saved?: boolean;
  version?: number;
};
export async function catalogScopeNames(view: View, fullAccess: boolean) {
  if (!fullAccess) return new Map<string, string>();
  const entries = await view.api<Entry[]>('/catalog', {signal:view.signal});
  const names = [...entries.map(entry=>entry.scope), ...runtimeKeys.map(key=>key.name.split('.')[0])];
  return new Map(names.map(name=>[name, scopeTitles[name] || name]));
}

export async function loadResources(view: View, kind: Resources) {
  const result: Resource[] = [];
  for (;;) {
    const page = await view.api<Page<Resource>>('/' + kind, {
      params: { limit: 100, offset: result.length },
      signal: view.signal,
    });
    result.push(...page.items);
    if (result.length >= page.total || !page.items.length) return result;
  }
}

export function mergeResources(configs: Resource[], flags: Resource[], presets: typeof runtimeKeys) {
  const dynamic = new Map<string, CatalogRow>();
  for (const k of presets) {
    const [s, key] = k.name.split('.');
    dynamic.set(k.kind + '/' + k.name, {
      scope: s,
      key,
      title: k.title,
      value: k.value,
      group: k.kind,
      kind: k.kind,
      source: k.source,
      action: 'Настроить',
      href: `${base}/${k.kind}/new?preset=${encodeURIComponent(k.name)}`,
    });
  }
  for (const [kind, records] of [
    ['configs', configs],
    ['flags', flags],
  ] as const) {
    for (const r of records) {
      const id = kind + '/' + r.scope + '.' + r.key;
      const fallback = dynamic.get(id);
      const value =
        kind === 'configs'
          ? r.value
          : {
              enabled: r.enabled,
              rollout_percent: r.rollout_percent,
              force_on_user_ids: r.force_on_user_ids,
              force_off_user_ids: r.force_off_user_ids,
            };
      dynamic.set(id, {
        scope: r.scope,
        key: r.key,
        title: r.title,
        value,
        source: `OnlineConf · версия ${r.version}`,
        group: kind,
        kind,
        saved: true,
        version: r.version,
        builtin: fallback ? stringifyJson(fallback.value) : undefined,
        href: `${base}/${kind}/${r.id}`,
        action: 'Изменить',
      });
    }
  }
  return dynamic;
}
