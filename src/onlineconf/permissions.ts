import { governanceCommand } from './governance.js';
import { runtimeKeys } from './builtins.js';
import { catalogScopeNames, loadResources, mergeResources } from './resources.js';
import { scopes, render, message, report, type View } from './ui.js';
import template from './permissions.hbs';
import groupAndGrantForms from './group-and-grant-forms.hbs';

const actions: Record<string, string> = {
  read: 'Читать',
  create: 'Создавать',
  update: 'Изменять',
  delete: 'Удалять',
  approve: 'Подтверждать этап',
};
const kinds: Record<string, string> = {
  '*': 'Все ресурсы',
  'scope': 'Область',
  'flag': 'Флаг',
  'config': 'Параметр',
};
const options = (items: Record<string, string>) =>
  Object.entries(items).map(([value, label]) => ({ value, label }));

type AccessData = {
  accounts: { id: number; username: string }[];
  groups: { id: number; name: string }[];
  members: { group_id: number; account_id: number; username: string }[];
  grants: {
    id: number;
    account_id: number;
    group_id: number;
    scope: string;
    kind: string;
    key: string;
    action: string;
    username: string;
  }[];
};
export async function permissions(view: View) {
  render(view.root, template);
  const status = view.root.querySelector('[role=status]'),
    content = view.root.querySelector<HTMLElement>('[data-content]');
  async function refresh() {
    const [data, areas, scopeNames, configs, flags] = await Promise.all([
      view.api<AccessData>('/governance/access', { signal: view.signal }),
      scopes(view),
      catalogScopeNames(view, true),
      loadResources(view, 'configs'),
      loadResources(view, 'flags'),
    ]);
    if (view.signal.aborted) return;
    const groupNames = new Map(data.groups.map((g) => [g.id, g.name]));
    const resources = [...mergeResources(configs, flags, runtimeKeys).values()];
    for (const area of areas) scopeNames.set(area.name, area.title);
    for (const item of data.grants)
      if (!scopeNames.has(item.scope)) scopeNames.set(item.scope, item.scope);
    const areaOptions = [...scopeNames]
      .filter(([name]) => /^[a-z][a-z0-9_]{0,63}$/.test(name))
      .map(([name, title]) => ({ name, title }))
      .sort((a, b) => a.title.localeCompare(b.title, 'ru'));
    render(content, groupAndGrantForms, {
      ...data,
      areaOptions,
      kinds: options(kinds),
      actions: options(actions),
      members: data.members.map((m) => ({ ...m, groupName: groupNames.get(m.group_id) })),
      grants: data.grants.map((g) => ({
        ...g,
        recipient: g.group_id ? groupNames.get(g.group_id) : g.username,
        resource: kinds[g.kind],
        verb: actions[g.action],
      })),
    });
    const form = content.querySelector<HTMLFormElement>('[data-cmd=grant]');
    const select = (name: string) =>
      form.querySelector<HTMLSelectElement>(`select[name="${name}"]`);
    const area = select('scope'),
      kind = select('kind'),
      key = select('key'),
      action = select('action');
    const resetKeys = () => {
      const enabled = !!area.value && ['config', 'flag'].includes(kind.value);
      key.disabled = !enabled;
      key.replaceChildren(new Option('Все ключи', ''));
      if (!enabled) return;
      const keys = new Map<string, string>();
      for (const grant of data.grants)
        if (grant.scope === area.value && grant.kind === kind.value && grant.key)
          keys.set(grant.key, grant.key);
      const type = kind.value === 'config' ? 'configs' : 'flags';
      for (const row of resources)
        if (row.scope === area.value && row.kind === type) keys.set(row.key, row.title || row.key);
      for (const [value, title] of [...keys].sort(([a], [b]) => a.localeCompare(b)))
        key.add(new Option(title === value ? value : title + ' · ' + value, value));
      key.add(new Option('Другой ключ…', '#new'));
    };
    const dialog = view.root.querySelector<HTMLDialogElement>('[data-new-target]');
    const newForm = dialog.querySelector('form'),
      input = newForm.querySelector('input');
    let customTarget: HTMLSelectElement;
    newForm.querySelector<HTMLButtonElement>('[data-cancel]').onclick = () => dialog.close();
    newForm.onsubmit = (e) => {
      e.preventDefault();
      const value = input.value.trim();
      if (!Array.from(customTarget.options).some((o) => o.value === value))
        customTarget.add(new Option(value, value), customTarget.options.length - 1);
      customTarget.value = value;
      if (customTarget === area) resetKeys();
      dialog.close();
    };
    form.onchange = (e) => {
      const field = e.target as HTMLSelectElement;
      if (field === area || field === key) {
        if (field.value === '#new') {
          field.value = '';
          customTarget = field;
          input.value = '';
          dialog.querySelector('h2').textContent =
            field === area ? 'Другая область' : 'Другой ключ';
          dialog.showModal();
        }
      }
      if (field === area || field === kind) resetKeys();
      if (field === kind) {
        const approveOption = action.querySelector<HTMLOptionElement>('[value=approve]');
        approveOption.disabled = !['*', 'flag'].includes(kind.value);
        if (approveOption.disabled && action.value === 'approve') action.value = 'read';
      }
      const byGroup = !!select('recipient').value;
      form.querySelector<HTMLElement>('[data-user-field]').hidden = byGroup;
      select('user').disabled = byGroup;
    };
  }
  let busy = false;
  async function save(cmd: string, body: Record<string, unknown>, success = 'Сохранено.') {
    if (busy) return;
    busy = true;
    try {
      await governanceCommand(view, cmd, body);
      await refresh();
      message(status, success);
    } catch (e) {
      report(status, e, view.signal);
    } finally {
      busy = false;
    }
  }
  content.onsubmit = (e) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const body: Record<string, unknown> = {};
    new FormData(form).forEach((value, key) => {
      if (key === 'recipient') {
        if (value) body.group = Number(value);
      } else body[key] = ['user', 'group'].includes(key) ? Number(value) : String(value).trim();
    });
    void save(form.dataset.cmd, body);
  };
  const dialog = view.root.querySelector<HTMLDialogElement>('[data-confirm-remove]');
  const confirmButton = dialog.querySelector<HTMLButtonElement>('[data-confirm]');
  const descriptions: Record<string, string> = {
    'delete-group':
      'Участники потеряют права этой группы. Их аккаунты, личные права и членство в других группах сохранятся.',
    'remove-member': 'Пользователь потеряет права, полученные через эту группу.',
    'revoke': 'Назначение права будет удалено.',
  };
  let pending: { cmd: string; body: Record<string, number>; success: string } | undefined;
  dialog.querySelector<HTMLButtonElement>('[data-cancel]').onclick = () => dialog.close();
  dialog.onclose = () => {
    pending = undefined;
  };
  content.onclick = (e) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>('[data-remove]');
    if (!btn || busy || dialog.open) return;
    const cmd = btn.dataset.remove;
    const body: Record<string, number> = {};
    for (const key of ['id', 'group', 'user'])
      if (btn.dataset[key]) body[key] = Number(btn.dataset[key]);
    const name = btn.dataset.name;
    const action = btn.textContent.trim();
    dialog.querySelector('#oc-remove-heading').textContent = action + ' · ' + name + '?';
    dialog.querySelector('#oc-remove-detail').textContent = descriptions[cmd];
    confirmButton.textContent = action;
    pending = {
      cmd,
      body,
      success: cmd === 'delete-group' ? 'Группа «' + name + '» удалена.' : 'Сохранено.',
    };
    dialog.showModal();
  };
  confirmButton.onclick = () => {
    const target = pending;
    if (!target || busy) return;
    pending = undefined;
    dialog.close();
    void save(target.cmd, target.body, target.success);
  };
  try {
    await refresh();
  } catch (e) {
    report(status, e, view.signal);
  }
}
