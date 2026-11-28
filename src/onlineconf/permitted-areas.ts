import { formText, installScopeDialog, message, permits, render, report, scopes, type View } from './ui.js';

export async function permittedAreas(view: View) {
  render(view.root, `<div class="oc-heading"><h1>Доступные области</h1>
    {{#if create}}<button type="button" id="oc-scope-new" class="cat-primary">Создать область</button>{{/if}}</div>
    <p role="status" aria-live="polite"></p><div data-areas></div>`, { create: permits(view, 'scope', 'create') });
  const status = view.root.querySelector('[role=status]');
  const content = view.root.querySelector<HTMLElement>('[data-areas]');

  async function refresh() {
    try {
      const areas = await scopes(view);
      if (view.signal.aborted) return;
      render(content, `{{#each rows}}<form class="oc-panel oc-govern" data-id="{{id}}">
        <h2>{{title}}</h2><code>{{name}}</code>
        {{#if update}}<label>Название<input name="title" required value="{{title}}"></label>
        <label>Описание<textarea name="description">{{description}}</textarea></label>
        <button class="cat-primary" type="submit">Сохранить</button>
        {{else}}<p>{{description}}</p>{{/if}}
        {{#if remove}}<button type="button" data-remove>Удалить область</button>{{/if}}
        </form>{{else}}<p>Нет областей с правом чтения.</p>{{/each}}`, {
        rows: areas.map(area => ({
          ...area,
          update: permits(view, 'scope', 'update', area.name, ''),
          remove: permits(view, 'scope', 'delete', area.name, ''),
        })),
      });
      for (const form of content.querySelectorAll<HTMLFormElement>('form')) {
        const area = areas.find(item => item.id === Number(form.dataset.id));
        async function change(remove: boolean) {
          if (!area || form.dataset.busy || !permits(view, 'scope', remove ? 'delete' : 'update', area.name, '')) return;
          if (remove && !window.confirm('Удалить область ' + area.name + '?')) return;
          form.dataset.busy = 'true';
          try {
            const data = new FormData(form);
            await view.api('/scopes/' + area.id, remove
              ? { method: 'DELETE', params: { version: area.version }, signal: view.signal }
              : { method: 'PUT', body: { name: area.name, title: formText(data, 'title'), description: formText(data, 'description'), version: area.version }, signal: view.signal });
            if (view.signal.aborted) return;
            message(status, remove ? 'Область удалена.' : 'Изменения сохранены.');
            await refresh();
          } catch (error) {
            report(status, error, view.signal);
          } finally {
            delete form.dataset.busy;
          }
        }
        form.onsubmit = event => { event.preventDefault(); void change(false); };
        form.querySelector('[data-remove]')?.addEventListener('click', () => void change(true));
      }
    } catch (error) {
      report(status, error, view.signal);
    }
  }
  installScopeDialog(view, () => { message(status, 'Область создана.'); void refresh(); });
  await refresh();
}
