import { getCollections } from '../api/collections.js';
import { getFilms } from '../api/films.js';
import { defaults, descriptions, isShowcaseKey, validateSetting } from '../configured-ui/showcase.js';
import { message, render, type View } from './ui.js';

type Options = {
  collections: Awaited<ReturnType<typeof getCollections>>;
  films: Awaited<ReturnType<typeof getFilms>>;
  countries: Map<string, string>;
};
type Reference = { key: string; value: { iso_code: string; name: string }[] };
async function options(view: View): Promise<Options> {
  const [collections, films, catalog] = await Promise.all([
    getCollections({ signal: view.signal }),
    getFilms({ signal: view.signal }),
    view.api<Reference[]>('/catalog', { signal: view.signal }),
  ]);
  const countries = new Map<string, string>();
  for (const item of catalog.find((item) => item.key === 'countries')?.value || [])
    countries.set(item.iso_code, item.name);
  const names = new Intl.DisplayNames(['ru'], { type: 'region' });
  for (const film of films)
    for (const code of film.countryCodes)
      if (!countries.has(code)) countries.set(code, names.of(code) || code);
  return { collections, films, countries };
}
export function showcaseForm(view: View, form: HTMLFormElement) {
  const host = form.querySelector<HTMLElement>('[data-showcase]');
  const raw = form.querySelector<HTMLTextAreaElement>('[name=value]');
  if (!host || !raw) return () => {};
  let directory: Promise<Options> | undefined;
  let current = '';
  let version = 0;
  let selection = '';
  function show(fullKey: string) {
    current = fullKey;
    const token = ++version;
    const key = fullKey.slice('frontend.'.length);
    host.replaceChildren();
    if (!fullKey.startsWith('frontend.') || !isShowcaseKey(key)) {
      host.hidden = true;
      return;
    }
    host.hidden = false;
    render(host, '<h2>{{title}}</h2><p>{{hint}}</p><div data-controls></div>', {
      title: descriptions[key][0],
      hint: descriptions[key][1],
    });
    const box = host.querySelector<HTMLElement>('[data-controls]');
    function write(value: unknown) {
      raw.value = JSON.stringify(value, null, 2);
    }
    let value;
    try {
      value = JSON.parse(raw.value);
      validateSetting(key, value);
    } catch {
      message(box, 'Исправьте значение в поле JSON ниже или восстановите значение по умолчанию.');
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.textContent = 'Восстановить значение по умолчанию';
      reset.className = 'cat-action';
      reset.onclick = () => {
        write(defaults[key]);
        show(fullKey);
      };
      box.append(reset);
      return;
    }
    if (typeof defaults[key] === 'boolean') {
      render(
        box,
        '<label>Отображение <select aria-label="Отображение"><option value="true">Показывать</option><option value="false">Скрыть</option></select></label>',
      );
      const control = box.querySelector('select');
      control.value = String(value);
      control.onchange = () => write(control.value === 'true');
      return;
    }
    if (typeof defaults[key] === 'number') {
      const min = key === 'feed_page_size' ? 1 : 0,
        max = key === 'feed_page_size' ? 100 : 30;
      render(
        box,
        '<label>Количество <input aria-label="Количество" type="number" min="{{min}}" max="{{max}}" step="1" value="{{value}}" required></label>',
        { min, max, value },
      );
      const control = box.querySelector('input');
      control.oninput = () => {
        raw.value = control.value;
      };
      return;
    }
    message(box, 'Загружаем справочники Frame…');
    directory ??= options(view).catch((error) => {
      directory = undefined;
      throw error;
    });
    void directory
      .then(({ collections, films, countries }) => {
        if (token !== version || view.signal.aborted) return;
        if (key !== 'collection_contents') {
          const country = key === 'country_visibility';
          const items: Map<string | number, string> = country
            ? new Map(countries)
            : new Map(collections.map((c) => [c.id, c.title]));
          for (const id of value.items) if (!items.has(id)) items.set(id, String(id));
          render(
            box,
            `<label>Правило <select aria-label="Правило"><option value="exclude">Скрыть выбранные</option><option value="include">Показать только выбранные</option></select></label>
          <div class="oc-picks">{{#each rows}}<label><input type="checkbox" value="{{id}}" {{#if checked}}checked{{/if}}> {{title}} <small>{{id}}</small></label>{{/each}}</div>`,
            {
              rows: [...items].map(([id, title]) => ({ id, title, checked: value.items.includes(id) })),
            },
          );
          const mode = box.querySelector('select');
          mode.value = value.mode;
          box.onchange = () =>
            write({
              mode: mode.value,
              items: [...box.querySelectorAll<HTMLInputElement>('input:checked')].map((i) =>
                country ? i.value : Number(i.value),
              ),
            });
          return;
        }
        const groups = new Map(collections.map((c) => [String(c.id), c]));
        const filmNames = new Map(films.map((f) => [f.id, f.title]));
        const groupIds = [...new Set([...groups.keys(), ...Object.keys(value)])];
        if (!groupIds.includes(selection)) selection = groupIds[0];
        if (!selection) {
          message(box, 'В Frame пока нет подборок.');
          return;
        }
        const explicit = Object.hasOwn(value, selection);
        const ids: number[] = explicit
          ? value[selection]
          : groups.get(selection)?.films.map((f) => f.id) || [];
        render(
          box,
          `<label>Подборка <select data-group>{{#each groups}}<option value="{{id}}">{{title}} · #{{id}}</option>{{/each}}</select></label>
        <p>{{mode}}</p><ol class="oc-order">{{#each rows}}<li><span>{{title}} · #{{id}}</span><div>
        <button type="button" data-up="{{i}}" aria-label="Вверх: {{title}}" {{#if first}}disabled{{/if}}>↑</button>
        <button type="button" data-down="{{i}}" aria-label="Вниз: {{title}}" {{#if last}}disabled{{/if}}>↓</button>
        <button type="button" data-cut="{{i}}" aria-label="Убрать: {{title}}">Убрать</button></div></li>{{/each}}</ol>
        <div class="oc-actions">{{#if available.length}}<label>Фильм <select data-film>{{#each available}}<option value="{{id}}">{{title}} · #{{id}}</option>{{/each}}</select></label><button type="button" data-add>Добавить фильм</button>{{/if}}
        {{#if explicit}}<button type="button" data-reset>Вернуть состав из Frame</button>{{/if}}</div>`,
          {
            groups: groupIds.map((id) => ({ id, title: groups.get(id)?.title || 'Подборка' })),
            mode: explicit ? 'Свой состав OnlineConf' : 'Исходный состав Frame',
            rows: ids.map((id, i) => ({
              id,
              i,
              title: filmNames.get(id) || 'Фильм',
              first: i === 0,
              last: i === ids.length - 1,
            })),
            available: films.filter((f) => !ids.includes(f.id)),
          },
        );
        const group = box.querySelector<HTMLSelectElement>('[data-group]');
        group.value = selection;
        group.onchange = () => {
          selection = group.value;
          show(fullKey);
        };
        box.onclick = (e) => {
          const button = (e.target as Element).closest('button');
          if (!button) return;
          const next = [...ids],
            d = button.dataset;
          if ('reset' in d) delete value[selection];
          else {
            if ('add' in d) next.push(Number(box.querySelector<HTMLSelectElement>('[data-film]').value));
            else if ('cut' in d) next.splice(Number(d.cut), 1);
            else {
              const index = Number(d.up ?? d.down),
                to = index + ('up' in d ? -1 : 1);
              [next[to], next[index]] = [next[index], next[to]];
            }
            value[selection] = next;
          }
          write(value);
          show(fullKey);
        };
      })
      .catch(() => {
        if (token === version && !view.signal.aborted)
          message(box, 'Не удалось загрузить справочники. Можно изменить JSON ниже.');
      });
  }
  raw.addEventListener('input', () => show(current));
  return (key: string) => {
    if (key !== current) {
      selection = '';
      show(key);
    }
  };
}
