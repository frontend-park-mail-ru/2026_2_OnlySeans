import { showcaseForm } from './showcase-form.js';
import { isShowcaseKey, validateSetting } from '../configured-ui/showcase.js';
import { ApiError } from '../api/http.js';
import { homeBlocksExample, homeBlocksKey, parseHomeBlocks } from '../configured-ui/home-blocks.js';
import { parseJson, stringifyJson } from './json.js';
import {
  permits, base, formText, installScopeDialog, isConflict, message, namePattern, positiveId,
  render, report, scopeOptions, scopes, type Resource, type Resources, type Scope, type View,
} from './ui.js';
import template from './editor.hbs';
import { catalogScopeNames } from './resources.js';
import { runtimeKeys } from './builtins.js';

function jsonValue(raw: string) {
  if (!raw.trim()) throw new Error('Введите JSON-значение. Для пустого значения используйте null.');
  try {
    return parseJson(raw);
  } catch {
    throw new Error('Некорректный JSON. Проверьте кавычки, запятые и скобки.');
  }
}

function exampleFor(key: string): [unknown, string] {
  if (key === homeBlocksKey) return [homeBlocksExample, 'Массив до шести блоков в порядке показа. banner задаёт заголовок и кнопку, collection ссылается на ID подборки. Для показа включите флаг frontend.home_blocks_enabled.'];
  if (key === 'reviews.max_length') return [500, 'Целое число от 50 до 20000. Значение 500 ограничивает длину текста отзыва 500 символами.'];
  const examples: Record<string,[unknown,string]> = {
    collection_visibility: [{mode:'exclude',items:[2]}, 'Скрывает подборку с ID 2. Режим include оставляет только перечисленные ID. Пустой список exclude показывает все подборки.'],
    country_visibility: [{mode:'include',items:['US','FR']}, 'Оставляет фильмы производства США или Франции. В items указываются двухбуквенные коды стран. В режиме exclude выбранные страны скрываются.'],
    collection_contents: [{'1':[2,1]}, 'В подборке с ID 1 сначала появится фильм 2, затем фильм 1. Пустой массив оставляет подборку пустой. Удалите её ключ из объекта, чтобы вернуть исходный состав.'],
    home_spotlight: [false, 'false скрывает карусель «Фильм недели» на главной, true показывает её. Оба значения пишутся без кавычек.'],
    home_watch_later: [false, 'false скрывает блок «Смотреть позже» на главной для вошедших пользователей. Сохранённые фильмы остаются в личном списке.'],
    home_feed: [true, 'true показывает ленту фильмов на главной, false скрывает этот раздел.'],
    home_collection_limit: [2, 'Показывать до двух подборок на главной. Допустимы целые числа от 0 до 30. Ноль скрывает весь раздел.'],
    feed_page_size: [12, 'Показывать до 12 карточек на странице ленты. Допустимы целые числа от 1 до 100.'],
  };
  const shortKey = key.slice('frontend.'.length);
  if (key.startsWith('frontend.') && Object.hasOwn(examples, shortKey)) return examples[shortKey];
  return [{title:'Премьеры',limit:6}, 'Это пример объекта: title содержит текст, limit — число. Также можно задать строку "Премьеры", число 6, массив [1, 2], true, false или null. Для своего ключа выбирайте формат, который читает продукт.'];
}

function userIds(raw: string) {
  return [...new Set(raw.split(/[\s,]+/).filter(Boolean).map(positiveId))];
}

function payload(data: FormData, flags: boolean, resource?: Resource) {
  const scope = resource?.scope || formText(data, 'scope');
  const key = resource?.key || formText(data, 'key');
  const title = formText(data, 'title');
  if (!new RegExp(`^${namePattern}$`).test(key) || !scope) throw new Error('Выберите область и укажите корректный ключ.');
  if (!title) throw new Error('Укажите название.');
  const common = { scope, key, title, description: formText(data, 'description'), version: resource?.version };
  if (!flags) {
    const value = jsonValue(formText(data, 'value'));
    if (scope === 'reviews' && key === 'max_length' &&
      (typeof value !== 'number' || !Number.isInteger(value) || value < 50 || value > 20000)) {
      throw new Error('Максимальная длина отзыва должна быть целым числом от 50 до 20000.');
    }
    if (`${scope}.${key}` === homeBlocksKey) parseHomeBlocks(value);
    if (scope === 'frontend' && isShowcaseKey(key)) validateSetting(key, value);
    return { ...common, value };
  }
  const percent = formText(data, 'rollout_percent');
  const rollout_percent = Number(percent);
  if (!percent || !Number.isInteger(rollout_percent) || rollout_percent < 0 || rollout_percent > 100) {
    throw new Error('Укажите целый процент раскатки от 0 до 100.');
  }
  const force_on_user_ids = userIds(formText(data, 'force_on_user_ids'));
  const force_off_user_ids = userIds(formText(data, 'force_off_user_ids'));
  const excluded = new Set(force_off_user_ids);
  const overlap = force_on_user_ids.filter((id) => excluded.has(id));
  if (overlap.length) throw new Error(`ID одновременно в двух списках: ${overlap.join(', ')}.`);
  return { ...common, enabled: data.has('enabled'), rollout_percent, force_on_user_ids, force_off_user_ids };
}

export async function editor(view: View, kind: Resources, id: string, fullAccess: boolean) {
  const creating = id === 'new';
  const flags = kind === 'flags';
  const section = `${base}/${kind}`;
  const endpoint = creating ? `/${kind}` : `/${kind}/${id}`;
  render(view.root, '<section class="oc-panel">{{> status text="Загрузка…"}}<a href="{{section}}" data-admin-link>Вернуться к списку</a></section>', { section });
  try {
    const resource = creating ? undefined : await view.api<Resource>(endpoint, { signal: view.signal });
    if (view.signal.aborted) return;
    mount(resource);
  } catch (error) {
    report(view.root.querySelector('[role="status"]'), error, view.signal);
  }

  function mount(initial?: Resource) {
    let resource = initial;
    const preset = fullAccess && creating && runtimeKeys.find(k=>k.kind===kind && k.name===view.url.searchParams.get('preset'));
    const presetScope = preset ? preset.name.split('.')[0] : '';
    const kindLabel = flags ? 'флаг' : 'конфиг';
    render(view.root, template, {
      fullAccess, canCreateScope:permits(view,"scope","create"), creating, flags, section, namePattern, resource: resource || (preset && {title:preset.title, enabled: flags && preset.value === true}), resourceId: id,
      presetKey: preset ? preset.name.split('.')[1] : '',
      heading: creating ? `Новый ${kindLabel}` : `${resource.scope}.${resource.key}`,
      version: resource?.version,
      json: creating ? (preset ? stringifyJson(preset.value,2) : '') : stringifyJson(resource.value, 2),
      percent: resource?.rollout_percent ?? 0,
      forceOn: resource?.force_on_user_ids?.join(', '),
      forceOff: resource?.force_off_user_ids?.join(', '),
      auditType: flags ? 'flag' : 'config',
    });
    const form = view.root.querySelector<HTMLFormElement>('[data-editor]');
    const status = form.querySelector('#oc-editor-status');
    const reload = form.querySelector<HTMLButtonElement>('#oc-reload');
    const save = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    const remove = form.querySelector<HTMLButtonElement>('#oc-delete');
    const version = view.root.querySelector('[data-version]');
    const evaluate = flags && !creating ? installEvaluate(view, endpoint) : undefined;
    const snapshot = () => JSON.stringify([...new FormData(form)]);
    let baseline = snapshot();
    let busy = false;
    let stale = false;
    const select = form.querySelector('select');
    const keyInput = form.querySelector<HTMLInputElement>('[name="key"]');
    const example = form.querySelector<HTMLButtonElement>('#oc-home-blocks-example');
    const scopeStatus = form.querySelector('#oc-scope-status');
    let projectScopes = new Map<string,string>();
    let loadedScopes: Scope[] = [];
    view.guard(() => busy || snapshot() !== baseline);

    const resourceKind=flags?'flag':'config';
    const mayWrite=()=>creating?permits(view,resourceKind,'create',select?.value,keyInput?.value)
      :permits(view,resourceKind,'update',resource.scope,resource.key);
    const mayDelete=!creating && permits(view,resourceKind,'delete',resource.scope,resource.key);
    function buttons() {
      save.hidden=!creating && !mayWrite();
      if(remove)remove.hidden=!mayDelete;
      save.disabled = busy || stale || !mayWrite();
      if (remove) remove.disabled = busy || stale;
      reload.hidden = !stale;
    }

    const showSetting = showcaseForm(view, form);
    const fullConfigKey = () => resource ? `${resource.scope}.${resource.key}` : `${select.value}.${keyInput.value}`;
    function updateExample() {
      if (example) {
        const fullKey = fullConfigKey();
        showSetting(fullKey);
        const [value,help]=exampleFor(fullKey);
        form.querySelector('[data-json-example]').textContent=stringifyJson(value,2);
        form.querySelector('[data-json-explanation]').textContent=help;
      }
    }
    updateExample();
    select?.addEventListener('change', updateExample);
    keyInput?.addEventListener('input', updateExample);
    example?.addEventListener('click', () => {
      const input = form.querySelector<HTMLTextAreaElement>('[name="value"]');
      if (input.value.trim() && !window.confirm('Заменить текущее значение примером?')) return;
      input.value = stringifyJson(exampleFor(fullConfigKey())[0], 2);
      input.dispatchEvent(new Event('input', { bubbles:true }));
      input.focus();
    });

    if (creating) {
      const updateScopes = (selected: string) => {
        const names = new Map(projectScopes);
        for (const g of view.grants || []) if(permits(view,resourceKind,'create',g.scope))names.set(g.scope,g.scope);
        for (const area of loadedScopes) if(permits(view,resourceKind,'create',area.name))names.set(area.name,area.title);
        scopeOptions(select,[...names].map(([name,title])=>({name,title})),'Выберите область',selected);
      };
      const showScopeHint = () => message(scopeStatus,
        projectScopes.has(select.value) && !loadedScopes.some(s=>s.name===select.value) ? 'Область будет создана при сохранении.' : '');
      select.addEventListener('change',showScopeHint);
      installScopeDialog(view, (created) => {
        loadedScopes = [...loadedScopes.filter(item => item.name !== created.name), created];
        updateScopes(created.name);
        updateExample();
        message(scopeStatus, 'Область создана.');
      });
      void Promise.all([scopes(view),catalogScopeNames(view, fullAccess)]).then(([items,names]) => {
        if (view.signal.aborted) return;
        const pristine = snapshot() === baseline;
        const validName = new RegExp('^'+namePattern+'$');
        projectScopes = new Map([...names].filter(([name])=>validName.test(name)));
        loadedScopes = [...new Map([...items, ...loadedScopes].map(item => [item.name,item])).values()];
        updateScopes(select.value || presetScope);
        showScopeHint();
        if(pristine && !busy) baseline = snapshot();
        updateExample();
      }).catch((error) => report(scopeStatus, error, view.signal));
    }

    function failure(error: unknown) {
      if (view.signal.aborted) return;
      if (isConflict(error)) {
        stale = true;
        message(status, 'Запись уже изменилась. Скопируйте нужные правки из формы и загрузите актуальную версию.', true);
      } else if (error instanceof ApiError && error.code === 'duplicate_key') {
        message(status, 'В этой области уже есть запись с таким ключом.', true);
      } else {
        report(status, error, view.signal);
      }
    }

    reload.addEventListener('click', () => {
      if (window.confirm('Загрузить актуальную версию? Несохранённые изменения будут сброшены.')) {
        view.go(view.url.pathname, true);
      }
    });
    form.querySelector('#oc-format')?.addEventListener('click', () => {
      const input = form.querySelector('textarea[name="value"]') as HTMLTextAreaElement;
      try {
        input.value = stringifyJson(jsonValue(input.value), 2);
        if (!stale) message(status, '');
      } catch (error) {
        report(status, error, view.signal);
        input.focus();
      }
    });

    const fields = form.querySelector('fieldset');
    if (!creating && !mayWrite()) {
      fields.disabled = true;
      baseline = snapshot();
    }
    form.addEventListener('input',buttons);
    form.addEventListener('change',buttons);
    buttons();
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy || stale || !mayWrite()) return;
      let body;
      try {
        body = payload(new FormData(form), flags, resource);
      } catch (error) {
        report(status, error, view.signal);
        return;
      }
      busy = true;
      fields.disabled = true;
      buttons();
      message(status, 'Сохранение…');
      try {
        if (creating && projectScopes.has(body.scope) && !loadedScopes.some(s=>s.name===body.scope)) {
          try {
            await view.api('/scopes',{method:'POST',body:{name:body.scope,title:projectScopes.get(body.scope)},signal:view.signal});
          } catch(error) {
            if (!(error instanceof ApiError && error.status===409 && error.code==='duplicate_key')) throw error;
          }
        }
        const saved = await view.api<Resource>(endpoint, { method: creating ? 'POST' : 'PUT', body, signal: view.signal });
        if (view.signal.aborted) return;
        if (creating) {
          if (flags && view.url.searchParams.get('from') === 'rollouts') {
            view.go(base + '/rollouts?flag=' + saved.id, true);
          } else if(permits(view,resourceKind,'read',body.scope,body.key)) view.go(`${section}/${saved.id}?saved=1`, true);
          else view.go(section+'?created=1',true);
          return;
        }
        if (!saved.scope) {
          view.go(section, true);
          return;
        }
        resource = saved;
        fields.disabled = !creating && !mayWrite();
        baseline = snapshot();
        version.textContent = String(saved.version);
        evaluate?.reset();
        message(status, 'Изменения сохранены.');
      } catch (error) {
        failure(error);
      } finally {
        busy = false;
        fields.disabled = !creating && !mayWrite();
        buttons();
      }
    });

    remove?.addEventListener('click', async () => {
      if (!mayDelete || busy || stale || !window.confirm(`Удалить ${resource.scope}.${resource.key}? Продукт применит резервное поведение.`)) return;
      busy = true;
      fields.disabled = true;
      buttons();
      message(status, 'Удаление…');
      try {
        await view.api(endpoint, { method: 'DELETE', params: { version: resource.version }, signal: view.signal });
        if (!view.signal.aborted) view.go(`${section}?deleted=1`);
      } catch (error) {
        failure(error);
      } finally {
        busy = false;
        fields.disabled = !creating && !mayWrite();
        buttons();
      }
    });
    if (view.url.searchParams.has('saved')) {
      view.url.searchParams.delete('saved');
      view.replaceUrl(view.url);
      message(status, 'Запись создана.');
    }
  }
}

const reasons = {
  globally_disabled: 'Флаг выключен для всех',
  forced_off: 'Пользователь исключён персонально',
  forced_on: 'Пользователь включён персонально',
  rollout_match: 'Пользователь попал в процентную группу',
  rollout_miss: 'Пользователь вне процентной группы',
};

function installEvaluate(view: View, endpoint: string) {
  const form = view.root.querySelector<HTMLFormElement>('[data-evaluate]');
  const status = form.querySelector('[role="status"]');
  let active: AbortController;
  const reset = () => {
    active?.abort();
    message(status, '');
  };
  form.addEventListener('input', reset);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    reset();
    active = new AbortController();
    const signal = AbortSignal.any([view.signal, active.signal]);
    try {
      const user_id = positiveId(formText(new FormData(form), 'user_id'));
      message(status, 'Проверяем…');
      const result = await view.api<{ enabled: boolean; reason: keyof typeof reasons; revision: number; bucket: number | null }>(
        `${endpoint}/evaluate`, { method: 'POST', body: { user_id }, signal },
      );
      if (signal.aborted) return;
      const bucket = result.bucket == null ? '' : ` · bucket ${result.bucket}`;
      message(status, `${result.enabled ? 'Включено' : 'Выключено'} · ${reasons[result.reason] ?? result.reason}${bucket} · revision ${result.revision}`);
    } catch (error) {
      if (!signal.aborted && error instanceof ApiError && error.status === 404) {
        message(status, error.message === 'HTTP 404' ? 'Пользователь или флаг не найден.' : error.message, true);
      } else {
        report(status, error, signal);
      }
    }
  });
  return { reset };
}
