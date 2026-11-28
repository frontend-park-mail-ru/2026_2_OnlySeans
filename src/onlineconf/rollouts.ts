import { governanceCommand } from './governance.js';
import { runtimeKeys } from './builtins.js';
import { base, render, message, report, type View } from './ui.js';
import template from './rollouts.hbs';

type Policy = { id: number; name: string; steps: number[]; wait_seconds: number };
type Flag = {
  id: number;
  scope: string;
  key: string;
  enabled: boolean;
  rollout_percent: number;
  next_percent: number | null;
  due_at: string | null;
  approved_by: number | null;
  generation: number;
  policy_id: number;
  can_schedule: boolean;
  can_approve: boolean;
};
type Plans = { policies: Policy[]; flags: Flag[] };
function describeStage(flag: Flag | undefined, preset?: { title: string }): string {
  if (!flag) {
    return preset
      ? preset.title + '. Сохраните флаг с начальным охватом 0%, затем выберите этап.'
      : 'Нет доступных флагов.';
  }
  const current = flag.enabled ? flag.rollout_percent : 0;
  const next =
    flag.next_percent === null
      ? 'Регламент завершён.'
      : 'Следующий этап — ' + flag.next_percent + '%. ';
  let description = 'Сейчас ' + current + '%. ' + next;
  if (flag.due_at) {
    description += 'Назначен на ' + new Date(flag.due_at).toLocaleString('ru-RU') + '. ';
    description += flag.approved_by
      ? 'Подтвердил пользователь #' + flag.approved_by + '.'
      : 'Ожидает подтверждения.';
  }
  return description;
}

export async function rollouts(view: View, superadmin: boolean, includeDefaults: boolean) {
  render(view.root, template, { superadmin });
  const root = view.root,
    status = root.querySelector('[role=status]');
  const selector = root.querySelector<HTMLSelectElement>('[data-flag]');
  const schedule = root.querySelector<HTMLFormElement>('[data-schedule]');
  const policies = schedule.querySelector('select');
  const approve = root.querySelector<HTMLButtonElement>('[data-approve]');
  const stop = root.querySelector<HTMLButtonElement>('[data-stop]');
  const presetLink = root.querySelector<HTMLAnchorElement>('[data-preset]');
  const stageActions = root.querySelector<HTMLElement>('[data-stage-actions]');
  const presets = includeDefaults ? runtimeKeys.filter((key) => key.kind === 'flags') : [];
  let data: Plans,
    selected: Flag,
    seq = 0,
    busy = false;
  async function refresh() {
    const request = ++seq;
    const result = await view.api<Plans>('/governance/rollouts', { signal: view.signal });
    if (view.signal.aborted || request !== seq) return;
    data = result;
    const flagId = selector.value || view.url.searchParams.get('flag');
    const missing = presets.filter(
      (p) => !data.flags.some((f) => f.scope + '.' + f.key === p.name),
    );
    const choices = [
      ...data.flags.map((f) => new Option(f.scope + '.' + f.key, String(f.id))),
      ...missing.map((p) => new Option(p.name + ' · по умолчанию', p.name)),
    ];
    selector.replaceChildren(...choices);
    const saved = data.flags.find((f) => f.scope + '.' + f.key === flagId);
    if (saved) selector.value = String(saved.id);
    else if (choices.some((option) => option.value === flagId)) selector.value = flagId;
    const preset = missing.find((p) => p.name === selector.value);
    presetLink.hidden = !preset;
    if (preset)
      presetLink.href =
        base + '/flags/new?' + new URLSearchParams({ preset: preset.name, from: 'rollouts' });
    stageActions.hidden = !!preset;
    const oldPolicy = policies.value,
      oldFlag = selected?.id;
    selected = data.flags.find((f) => String(f.id) === selector.value);
    policies.replaceChildren(
      ...data.policies.map(
        (p) =>
          new Option(
            p.name + ' · ' + p.steps.join(' → ') + '% · ' + p.wait_seconds + ' с',
            String(p.id),
          ),
      ),
    );
    if (selected)
      policies.value =
        oldFlag === selected.id && oldPolicy ? oldPolicy : String(selected.policy_id);
    const panel = root.querySelector('[data-stage]');
    panel.textContent = describeStage(selected, preset);
    schedule.hidden = !selected?.can_schedule || selected.next_percent === null;
    approve.disabled = !selected?.can_approve || !selected.due_at || !!selected.approved_by;
    stop.disabled = !selected?.can_schedule || !selected.due_at;
  }
  async function run(name: string, body: Record<string, unknown>) {
    if (busy) return;
    busy = true;
    try {
      await governanceCommand(view, name, body);
      message(status, 'Сохранено.');
    } catch (e) {
      report(status, e, view.signal);
    } finally {
      busy = false;
      await reload();
    }
  }
  async function reload() {
    try {
      await refresh();
    } catch (e) {
      report(status, e, view.signal);
    }
  }
  selector.onchange = () => {
    const url = new URL(view.url);
    url.searchParams.set('flag', selector.value);
    view.replaceUrl(url);
    void reload();
  };
  const stage = () => ({ id: selected.id, generation: selected.generation });
  approve.onclick = () => void run('approve', stage());
  stop.onclick = () => void run('stop', stage());
  schedule.onsubmit = (e) => {
    e.preventDefault();
    const input = new FormData(schedule);
    const start = String(input.get('start'));
    void run('schedule', {
      ...stage(),
      policy: Number(input.get('policy')),
      start: start ? new Date(start).toISOString() : null,
    });
  };
  const form = root.querySelector<HTMLFormElement>('[data-policy]');
  if (form)
    form.onsubmit = (e) => {
      e.preventDefault();
      const input = new FormData(form);
      const steps = String(input.get('steps')).split(',').map(Number);
      if (
        steps.length < 2 ||
        steps.at(-1) !== 100 ||
        steps.some(
          (n, i) => !Number.isInteger(n) || n < 1 || n > 100 || (i > 0 && n <= steps[i - 1]),
        )
      ) {
        message(
          status,
          'Введите возрастающие целые проценты через запятую. Последний этап — 100%.',
          true,
        );
        return;
      }
      void run('policy', { name: input.get('name'), steps, seconds: Number(input.get('seconds')) });
    };
  await reload();
  if (view.signal.aborted) return;
  const timer = window.setInterval(() => {
    if (!busy) void reload();
  }, 3000);
  view.signal.addEventListener('abort', () => clearInterval(timer), { once: true });
}
