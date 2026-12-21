/**
 * Known icon identifiers and eagerly loaded SVG source strings.
 * @module
 */
import { loadText } from './assets.js';

/**
 * Icon names used by templates and navigation.
 */
export const Icon = Object.freeze({
  SETTINGS: 'settings',
  PALETTE: 'palette',
  ALERT: 'alert',
  ARROW_LEFT: 'arrow-left',
  ARROW_RIGHT: 'arrow-right',
  CAPS_LOCK: 'caps-lock',
  CHECK: 'check',
  CHEVRON_DOWN: 'chevron-down',
  CHAT: 'chat',
  CLOCK: 'clock',
  EDIT: 'edit',
  CLOSE: 'close',
  EYE: 'eye',
  EYE_OFF: 'eye-off',
  FILMS: 'films',
  GRID: 'grid',
  CALENDAR: 'calendar',
  GENRE: 'genre-tag',
  SEARCH: 'search',
  FILTER: 'filter',
  SORT: 'sort',
  HEART: 'heart',
  HOME: 'home',
  INFO: 'info',
  LIST: 'list',
  MAP: 'map',
  LINK: 'link',
  LOGOUT: 'logout',
  SERIES: 'series',
  SIDEBAR: 'sidebar',
  STAR: 'star',
  USER: 'user',
});

/**
 * SVG markup indexed by Icon names, populated by top-level resource loading.
 */
export const icons = Object.fromEntries(
  await Promise.all(
    Object.values(Icon).map(async (name) => [
      name,
      await loadText(new URL(`../assets/icons/${name}.svg`, import.meta.url)),
    ]),
  ),
);
