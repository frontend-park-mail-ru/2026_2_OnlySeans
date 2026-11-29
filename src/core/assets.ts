/**
 * Template compilation, stylesheet loading and bounded font readiness checks.
 * @module
 */
import { Handlebars } from './handlebars.js';

const styles = new Map();

/**
 * Fetches text for a bundled resource such as an SVG icon.
 *
 * @param url - URL or URL object identifying the resource.
 * @returns The response text.
 * @throws {Error} When the response has an unsuccessful HTTP status.
 * @throws {TypeError} When the network request fails.
 */
export async function loadText(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Не удалось загрузить ${url}`);
  return response.text();
}

/**
 * Compiles a Handlebars template from source text.
 *
 * @param source - Template source loaded by the bundler.
 * @returns The compiled template function.
 */
export async function loadTemplate(source) {
  return Handlebars.compile(source);
}

/**
 * Appends a stylesheet link once per resolved input string and tracks its completion.
 *
 * @param url - Stylesheet URL.
 */
export function loadStyles(url) {
  const href = String(url);
  if (styles.has(href)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  styles.set(
    href,
    new Promise((resolve) => {
      link.addEventListener('load', resolve);
      link.addEventListener('error', resolve);
    }),
  );
  document.head.append(link);
}

/**
 * Compiles an optional component template.
 *
 * @param options - Optional template source.
 * @returns The compiled template, or null when no source was provided.
 */
export async function loadAssets({ template }: { template?: string } = {}) {
  return template ? loadTemplate(template) : null;
}

/**
 * Waits for every stylesheet currently registered with loadStyles to load or fail.
 *
 * @returns A promise settled after the tracked stylesheet events.
 */
export const stylesReady = () => Promise.all(styles.values());

const FONT_WEIGHTS = [400, 500, 600, 700, 800];
const FONT_TIMEOUT = 2500;

function sheetLoaded(link: HTMLLinkElement | null) {
  if (!link || link.sheet) return Promise.resolve();
  return new Promise((resolve) => {
    link.addEventListener('load', resolve);
    link.addEventListener('error', resolve);
  });
}

/**
 * Waits for configured Manrope weights, bounded by 2.5 seconds and skipped while offline.
 *
 * @returns A readiness promise that also resolves when the timeout wins.
 */
export function fontsReady() {
  if (!navigator.onLine) return Promise.resolve();
  const loading = sheetLoaded(document.querySelector<HTMLLinkElement>('#fonts')).then(() =>
    Promise.allSettled(
      FONT_WEIGHTS.map((weight) => document.fonts.load(`${weight} 1em Manrope`, 'Aa Аа')),
    ),
  );
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, FONT_TIMEOUT));
  return Promise.race([loading, timeout]);
}
