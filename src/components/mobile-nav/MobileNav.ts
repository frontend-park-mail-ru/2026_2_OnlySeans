/**
 * Bottom navigation with catalogue and library detail-route selection.
 * @module
 */
import './mobile-nav.css';
import source from './MobileNav.hbs';
import { loadAssets } from '../../core/assets.js';
import { Component } from '../../core/component.js';

const template = await loadAssets({ template: source });
const sections = [
  { href: '/', icon: 'brand', text: 'Frame', label: 'Frame, на главную', routes: ['', 'discover'] },
  { href: '/films', icon: 'films', text: 'Каталог', routes: ['films', 'series', 'genres', 'collections', 'film', 'person'] },
  { href: '/discussions', icon: 'chat', text: 'Чаты', label: 'Обсуждения', routes: ['discussions'] },
  { href: '/map', icon: 'map', text: 'Карта', label: 'Места из кадров', routes: ['map'] },
  { href: '/releases', icon: 'calendar', text: 'Скоро', routes: ['releases'] },
  { href: '/profile', icon: 'user', text: 'Мой профиль', routes: ['profile', 'favorites', 'watched', 'watch-later'] },
];
/**
 * Mobile route navigation with a Frame home link and active catalogue, discussion, release and account
 * sections.
 */
export class MobileNav extends Component {
  static template = template;
  onRender() { this.syncRoute(); }

  syncRoute() {
    const { links } = this.context();
    const index = links.findIndex(link => link.active);
    if (index >= 0) this.element.style.setProperty('--active-section', String(index));
    for (const link of links) {
      const node = this.find('a[href="' + link.href + '"]');
      if (link.active) node.setAttribute('aria-current', 'page');
      else node.removeAttribute('aria-current');
    }
  }

  context() {
    const section = location.pathname.split('/')[1];
    return { links: sections.map(link => ({ ...link, active: link.routes.includes(section) })) };
  }
}
