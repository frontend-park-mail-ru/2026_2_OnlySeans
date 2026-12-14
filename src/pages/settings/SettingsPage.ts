import './settings.css';
import { ProfilePrivacy } from './ProfilePrivacy.js';
import { store } from '../../core/store.js';
import source from './SettingsPage.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';
import { SectionHeading } from '../../components/section-heading/SectionHeading.js';
import { accents, appearance, backgrounds, setAppearance, watchAppearance } from '../../services/appearance.js';

const template = await loadAssets({ template: source });
const sizes = [{ id: 'small', label: 'Мелкий' }, { id: 'normal', label: 'Обычный' }, { id: 'large', label: 'Крупный' }];
const posters = [1, 2, 3, 4].map(i => String(new URL(`../../assets/appearance/poster-${i}.webp`, import.meta.url)));

export class SettingsPage extends Component {
  static template = template;
  context() { return { sizes, accents, backgrounds, posters }; }

  onRender() {
    document.title = 'Настройки оформления | Frame';
    this.insert('heading', new SectionHeading({ title: 'Настройки', level: 1 }));
    const controls = Array.from(this.element.querySelectorAll('input'));
    const sync = () => {
      const prefs = appearance();
      for (const input of controls) {
        const value = prefs[input.name];
        if (input.type === 'range') input.value = String(value);
        else input.checked = input.type === 'checkbox' ? value === true : input.value === value;
      }
      this.element.style.setProperty('--slider-fill', prefs.transparency + '%');
      this.find('output').textContent = prefs.transparency + ' %';
    };
    sync();
    this.watch(watchAppearance(sync));
    this.delegate('input', 'input', (_, control) => {
      const input = control as HTMLInputElement;
      const value = input.type === 'checkbox' ? input.checked : input.type === 'range' ? input.valueAsNumber : input.value;
      setAppearance({ [input.name]: value });
    });
    if (store.get('user')) this.insert(this.element, new ProfilePrivacy());
  }
}
