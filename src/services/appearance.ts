/** Device-local appearance preferences and their application to the shared layout. @module */
export const accents = [
  ['amber', 'Янтарь', '#e6a15c'], ['wine', 'Вино', '#d2556b'], ['mint', 'Мята', '#6cc4a8'],
  ['lavender', 'Лаванда', '#9c8cf0'], ['ice', 'Лёд', '#6fb7e8'], ['rose', 'Роза', '#e89ab4'],
  ['lime', 'Лайм', '#a8c66c'], ['snow', 'Снег', '#e8e4dc'],
].map(([id, label, color]) => ({ id, label, color }));

export const backgrounds = [
  ['graphite', 'Графит · зерно', '#202228'], ['midnight', 'Полночь', '#10172a'],
  ['bordeaux', 'Бордо', '#2a1218'], ['pine', 'Хвоя', '#11201a'],
  ['sepia', 'Сепия', '#2a2218'], ['plum', 'Слива', '#221530'],
].map(([id, label, color]) => ({ id, label, color }));

const defaults = {
  mode: 'dark', accent: 'amber', background: 'graphite', size: 'normal',
  transparency: 30, grain: true, compact: false, reduceMotion: false,
};
export type Appearance = typeof defaults;
const key = 'frame:appearance:v1';
const systemLight = matchMedia('(prefers-color-scheme: light)');
export const modes = [{ id: 'dark', label: 'Тёмная' }, { id: 'system', label: 'Как в системе' }];

function normalize(raw: Partial<Appearance>): Appearance {
  const choice = (value: string, allowed: string[], fallback: string) => allowed.includes(value) ? value : fallback;
  return {
    mode: choice(raw.mode, modes.map(item => item.id), defaults.mode),
    accent: choice(raw.accent, accents.map(item => item.id), defaults.accent),
    background: choice(raw.background, [...backgrounds.map(item => item.id), 'coraline'], defaults.background),
    size: choice(raw.size, ['small', 'normal', 'large'], defaults.size),
    transparency: Number.isFinite(raw.transparency) ? Math.max(0, Math.min(100, Math.round(raw.transparency))) : 30,
    grain: raw.grain !== false, compact: raw.compact === true, reduceMotion: raw.reduceMotion === true,
  };
}

function read(): Appearance {
  try { return normalize(JSON.parse(localStorage.getItem(key)) || {}); }
  catch { return { ...defaults }; }
}

let current = read();
const changes = new EventTarget();
export const appearance = () => ({ ...current });
export const reducedMotion = () => current.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;

function apply() {
  const root = document.documentElement;
  const light = current.mode === 'system' && systemLight.matches;
  const cinematic = current.background === 'coraline';
  Object.assign(root.dataset, { theme: light ? 'light' : 'dark', background: current.background,
    textSize: current.size, grain: String(current.grain), compact: String(current.compact), reduceMotion: String(current.reduceMotion) });
  root.style.setProperty('--theme-accent', accents.find(item => item.id === current.accent).color);
  root.style.setProperty('--theme-backdrop', cinematic ? '#19162f' : backgrounds.find(item => item.id === current.background).color);
  root.style.setProperty('--panel-opacity', String(1 - current.transparency / 100 * 0.9));
  changes.dispatchEvent(new Event('change'));
}

/** Applies immediately, even when browser storage is unavailable. */
export function setAppearance(update: Partial<Appearance>) {
  current = normalize({ ...current, ...update });
  apply();
  try { localStorage.setItem(key, JSON.stringify(current)); } catch { /* Session-only preferences. */ }
}
export function watchAppearance(listener: () => void) {
  changes.addEventListener('change', listener);
  return () => changes.removeEventListener('change', listener);
}

export function initializeAppearance() {
  apply();
  systemLight.addEventListener('change', () => { if (current.mode === 'system') apply(); });
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    current = read(); apply();
  });
}
