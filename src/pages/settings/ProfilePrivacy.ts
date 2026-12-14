import source from './ProfilePrivacy.hbs';
import './profile-privacy.css';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';
import { getProfilePrivacy, setProfilePrivacy } from '../../api/profile-privacy.js';
import { store } from '../../core/store.js';

const template = await loadAssets({ template: source });

export class ProfilePrivacy extends Component {
  static template = template;

  onRender() {
    const owner = store.get('user')?.id;
    const controller = new AbortController();
    this.watch(() => controller.abort());
    const controls = this.find<HTMLFieldSetElement>('[data-privacy-controls]');
    const options = this.findAll<HTMLInputElement>('input[name="profile-privacy"]');
    const paint = (value: boolean) => options.forEach(input => { input.checked = (input.value === 'true') === value; });
    const status = this.find('[data-privacy-status]');
    const retry = this.find<HTMLButtonElement>('[data-privacy-retry]');
    this.watch(store.watch('user', user => {
      if (user?.id === owner) return;
      controller.abort();
      controls.remove();
      retry.hidden = true;
      status.textContent = 'Для изменения настройки войдите в аккаунт.';
    }));
    let saved = false;
    const current = () => !controller.signal.aborted && store.get('user')?.id === owner;
    const load = async () => {
      controls.disabled = true;
      retry.hidden = true;
      status.textContent = 'Загружаем настройку…';
      try {
        const data = await getProfilePrivacy(controller.signal);
        if (!current()) return;
        saved = data.is_private;
        paint(saved);
        controls.disabled = false;
        status.textContent = '';
      } catch {
        if (!current()) return;
        status.textContent = 'Не удалось загрузить настройку. Проверьте соединение и сессию.';
        retry.hidden = false;
      }
    };
    this.on('click', () => void load(), retry);
    this.on('change', async (event) => {
      const input = event.target as HTMLInputElement;
      if (!options.includes(input) || !input.checked || controls.disabled) return;
      const next = input.value === 'true';
      const restoreFocus = controls.contains(document.activeElement);
      controls.disabled = true;
      status.textContent = 'Сохраняем…';
      try {
        const data = await setProfilePrivacy(next, controller.signal);
        if (!current()) return;
        saved = data.is_private;
        status.textContent = 'Настройка сохранена';
      } catch {
        if (!current()) return;
        status.textContent = 'Не удалось сохранить. Попробуйте ещё раз.';
      } finally {
        if (current()) {
          paint(saved);
          controls.disabled = false;
          if (restoreFocus && document.activeElement === document.body) options.find(option => option.checked)?.focus({ preventScroll: true });
        }
      }
    }, controls);
    void load();
  }
}
