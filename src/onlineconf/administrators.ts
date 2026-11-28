import { ApiError } from '../api/http.js';
import { message, render, report, type View } from './ui.js';

type Account = { id: number; username: string; role: string };

const roles = {
  admin: 'Администратор',
  scoped: 'Ограниченный администратор',
  superadmin: 'Суперадминистратор',
  no_access: 'Без доступа к OnlyAdmin',
};

export function administrators(view: View, currentId: number) {
  render(
    view.root,
    `<h1>Администраторы</h1><section class="oc-panel">
    <form><label class="text-field__label" for="member-login">Точный логин пользователя Frame</label>
      <div class="oc-actions"><input class="text-field__input" id="member-login" required maxlength="32" autocomplete="off">
      <button class="cat-primary" type="submit">Найти пользователя</button></div></form>
    <p role="status"></p><div data-account></div></section>
    <section class="oc-panel oc-members"><h2>Все администраторы</h2><p data-list-status role="status"></p>
    <div data-members class="oc-table"></div></section>
    <dialog class="modal" data-role-dialog aria-labelledby="role-heading"><form>
      <h2 id="role-heading">Изменить роль</h2><p data-target></p>
      <label class="text-field__label" for="access-role">Доступ к OnlyAdmin</label>
      <select class="text-field__input" id="access-role">
        <option value="scoped">Ограниченный администратор</option><option value="admin">Администратор</option><option value="superadmin">Суперадминистратор</option>
        <option value="no_access">Без доступа к OnlyAdmin</option></select>
      <p data-role-help></p><p role="status"></p><div class="oc-actions">
      <button type="button" data-cancel class="button button--secondary">Отмена</button>
      <button type="submit" class="cat-primary">Сохранить роль</button></div></form></dialog>`,
  );
  const input = view.root.querySelector<HTMLInputElement>('input');
  const status = view.root.querySelector('[role=status]');
  const card = view.root.querySelector<HTMLElement>('[data-account]');
  const list = view.root.querySelector<HTMLElement>('[data-members]');
  const listStatus = view.root.querySelector('[data-list-status]');
  const dialog = view.root.querySelector<HTMLDialogElement>('[data-role-dialog]');
  const roleForm = dialog.querySelector('form');
  const select = roleForm.querySelector('select');
  const help = roleForm.querySelector('[data-role-help]');
  const result = roleForm.querySelector('[role=status]');
  const confirm = roleForm.querySelector<HTMLButtonElement>('[type=submit]');
  let users: Account[] = [];
  let editing: Account;
  let revision = 0;
  async function loadMembers() {
    const version = ++revision;
    try {
      const items = await view.api<Account[]>('/administrators', { signal: view.signal });
      if (view.signal.aborted || version !== revision) return;
      users = items;
      message(listStatus, 'Всего: ' + users.length);
      render(
        list,
        `<table><thead><tr><th>Пользователь</th><th>ID</th><th>Роль</th><th>Действие</th></tr></thead><tbody>
        {{#each users}}<tr><td>{{username}}</td><td>{{id}}</td><td>{{roleLabel}}</td><td>
        <button class="cat-primary" type="button" data-edit="{{id}}">Изменить роль</button></td></tr>{{/each}}</tbody></table>`,
        { users: users.map((u) => ({ ...u, roleLabel: roles[u.role] })) },
      );
    } catch (error) {
      if (version === revision) report(listStatus, error, view.signal);
    }
  }
  const describe = () => {
    help.textContent = {
      admin: 'Может управлять настройками и флагами.',
      scoped: 'Доступ по личным правам и членству в группах.',
      superadmin: 'Также может выдавать и менять права других пользователей.',
      no_access: 'Доступ к панели будет закрыт при следующем запросе.',
    }[select.value];
  };
  list.onclick = (e) => {
    const button = (e.target as Element).closest<HTMLButtonElement>('[data-edit]');
    if (!button) return;
    editing = users.find((u) => u.id === Number(button.dataset.edit));
    if (!editing) return;
    roleForm.querySelector('[data-target]').textContent = editing.username + ' · #' + editing.id;
    select.value = editing.role;
    message(result, '');
    describe();
    dialog.showModal();
  };
  select.onchange = describe;
  roleForm.querySelector<HTMLButtonElement>('[data-cancel]').onclick = () => dialog.close();
  roleForm.onsubmit = async (e) => {
    e.preventDefault();
    if (confirm.disabled || !editing) return;
    if (select.value === editing.role) {
      dialog.close();
      return;
    }
    const target = editing,
      next = select.value;
    confirm.disabled = select.disabled = true;
    const cancel = roleForm.querySelector<HTMLButtonElement>('[data-cancel]');
    cancel.disabled = true;
    try {
      await view.api('/administrators/' + target.id, {
        method: 'PUT',
        body: { role: next, previous_role: target.role },
        signal: view.signal,
      });
      if (view.signal.aborted) return;
      dialog.close();
      if (currentId === target.id && next !== 'superadmin') {
        location.replace('/OnlyAdmin/');
        return;
      }
      card.replaceChildren();
      ++search;
      message(status, 'Роль пользователя ' + target.username + ' изменена: ' + roles[next] + '.');
      await loadMembers();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'version_conflict') {
        dialog.close();
        message(status, 'Роль уже изменилась. Список обновлён. Откройте пользователя ещё раз.');
        await loadMembers();
      } else report(result, error, view.signal);
    } finally {
      confirm.disabled = select.disabled = cancel.disabled = false;
    }
  };
  dialog.addEventListener('cancel', (event) => {
    if (confirm.disabled) event.preventDefault();
  });
  void loadMembers();
  let search = 0;
  input.oninput = () => {
    search++;
    card.replaceChildren();
    message(status, '');
  };
  view.root.querySelector('form').onsubmit = async (event) => {
    event.preventDefault();
    const sequence = ++search;
    card.replaceChildren();
    message(status, 'Ищем пользователя…');
    try {
      const account = await view.api<Account>('/administrators/lookup', {
        params: { username: input.value.trim() },
        signal: view.signal,
      });
      if (view.signal.aborted || sequence !== search) return;
      const canGrant = !['admin', 'superadmin','scoped'].includes(account.role);
      message(status, canGrant ? 'Пользователь найден.' : 'У пользователя уже есть доступ к админке.');
      render(
        card,
        `<h2>{{username}} · #{{id}}</h2>{{#if canGrant}}
        <p>Пользователь получит доступ к конфигурациям, флагам и истории OnlyAdmin.</p>
        <button type="button" class="cat-primary">Выдать права администратора</button>{{/if}}`,
        { ...account, canGrant },
      );
      const grant = card.querySelector('button');
      if (grant)
        grant.onclick = async () => {
          grant.disabled = true;
          input.disabled = true;
          const submit = view.root.querySelector<HTMLButtonElement>('[type=submit]');
          submit.disabled = true;
          try {
            await view.api('/administrators/' + account.id, { method: 'PUT', signal: view.signal });
            if (view.signal.aborted) return;
            card.replaceChildren();
            await loadMembers();
            message(status, `Права администратора OnlyAdmin выданы пользователю ${account.username}.`);
          } catch (error) {
            report(status, error, view.signal);
            grant.disabled = false;
          } finally {
            input.disabled = false;
            submit.disabled = false;
          }
        };
    } catch (error) {
      if (view.signal.aborted || sequence !== search) return;
      if (error instanceof ApiError && error.status === 404)
        message(status, 'Пользователь с таким логином не найден.');
      else report(status, error, view.signal);
    }
  };
}
