/**
 * Desktop navigation, saved-list counters and collapse controls.
 * @module
 */
import './sidebar.css';
import templateSource from './Sidebar.hbs';
import { Component } from '../../core/component.js';
import { store } from '../../core/store.js';
import { readLibrary, watchLibrary } from '../../services/library.js';
import { loadAssets } from '../../core/assets.js';
import { Icon } from '../../core/icons.js';
import { Logo } from '../logo/Logo.js';

const template = await loadAssets({ template: templateSource });

const GROUPS = [
  {
    caption: 'Каталог',
    links: [
      { href: '/', text: 'Главная', icon: Icon.HOME },
      { href: '/films', text: 'Фильмы', icon: Icon.FILMS },
      { href: '/series', text: 'Сериалы', icon: Icon.SERIES },
      { href: '/collections', text: 'Подборки', icon: Icon.GRID },
      { href: '/genres', text: 'Жанры', icon: Icon.GENRE },
      { href: '/releases', text: 'Скоро в кино', icon: Icon.CALENDAR },
      { href: '/discussions', text: 'Обсуждения', icon: Icon.CHAT },
      { href: '/map', text: 'Места из кадров', icon: Icon.MAP },
    ],
  },
  {
    caption: 'Моё кино',
    forUser: true,
    links: [
      { href: '/profile', text: 'Мой профиль', icon: Icon.USER },
      { href: '/watch-later', text: 'Смотреть позже', icon: Icon.CLOCK, count: 'watchlater' },
      { href: '/watched', text: 'Просмотрено', icon: Icon.EYE },
      { href: '/favorites', text: 'Избранное', icon: Icon.HEART, count: 'favorite' },
    ],
  },
];

const countLabel = (count) => (count >= 99 ? '99+' : count || '');
const activeRoute = (href: string) => location.pathname === href || (href === '/genres' && location.pathname.startsWith('/genres/'));

/**
 * Navigation taking props.collapsed and props.onToggle, with current-account list counters.
 */
export class Sidebar extends Component {
  static template = template;

  context() {
    const user = store.get('user');
    const library = readLibrary();
    const groups = GROUPS.filter((group) => !group.forUser || user).map((group) => ({
      caption: group.caption,
      links: group.links.map((link) => ({
        ...link,
        active: activeRoute(link.href),
        countKey: link.count,
        count: link.count ? countLabel(library[link.count].length) : '',
      })),
    }));
    return { groups, onSettings: activeRoute('/settings'), collapsed: this.props.collapsed };
  }

  onRender() {
    this.insert('logo', new Logo());
    this.delegate('click', '.sidebar__toggle', () => this.props.onToggle());
    this.watch(store.watch('user', () => this.update()));
    this.watch(watchLibrary(() => {
      const library = readLibrary();
      for (const badge of this.findAll('[data-list-count]')) {
        const text = String(countLabel(library[badge.dataset.listCount].length));
        if (badge.textContent !== text) badge.textContent = text;
      }
    }));
  }

  /**
   * Updates selected link semantics for the current route, including genre detail routes.
   */
  syncRoute() {
    this.findAll('.sidebar__link').forEach((link) => {
      if (activeRoute(link.getAttribute('href')))
        link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }
}
