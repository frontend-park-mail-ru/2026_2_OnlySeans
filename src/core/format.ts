/**
 * Russian plural forms, initials and human-readable dates.
 * @module
 */
/**
 * Selects a Russian noun form using the absolute count.
 *
 * @param count - Numeric count.
 * @param forms - Singular, few and many forms in that order.
 * @returns The selected form.
 */
export const pluralize = (count, [one, few, many]) => {
  const tens = Math.abs(count) % 100;
  const units = tens % 10;
  if (tens > 10 && tens < 20) return many;
  if (units === 1) return one;
  if (units >= 2 && units <= 4) return few;
  return many;
};

/**
 * Combines a numeric count with its Russian noun form.
 *
 * @param count - Numeric count.
 * @param forms - Singular, few and many forms.
 * @returns The count and selected noun separated by a space.
 */
export const countLabel = (count, forms) => `${count} ${pluralize(count, forms)}`;

/**
 * Extracts uppercase initials from the first two whitespace-separated name parts.
 *
 * @param name - Display name, defaulting to an empty string.
 * @returns Up to two initials.
 */
export const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');

/**
 * Formats recent times relatively and older dates as Russian calendar dates.
 *
 * @param value - A value accepted by the Date constructor.
 * @param now - Reference timestamp in milliseconds.
 * @returns Relative text or a calendar date. Invalid and less-than-one-minute dates use the
 *   immediate-time label.
 */
export function relativeDate(value, now = Date.now()) {
  const date = new Date(value);
  const difference = Math.max(0, now - date.getTime());
  if (!Number.isFinite(date.getTime()) || difference < 60_000) return 'Только что';
  const relative = new Intl.RelativeTimeFormat('ru', { numeric: 'auto' });
  if (difference < 3_600_000) return relative.format(-Math.floor(difference / 60_000), 'minute');
  if (difference < 86_400_000) return relative.format(-Math.floor(difference / 3_600_000), 'hour');
  if (difference < 604_800_000) return relative.format(-Math.floor(difference / 86_400_000), 'day');
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString('ru', {
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/** Applies house punctuation to displayed text while keeping the editable original intact. */
export const shortDashes = (text: string) => text.replace(/\u2014/g, '–');
