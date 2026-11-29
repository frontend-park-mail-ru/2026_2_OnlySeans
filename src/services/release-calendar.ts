/**
 * Calendar dates, region and view state, and round-trip release navigation.
 * @module
 */
/**
 * Premiere date region used by calendar API requests.
 */
export type ReleaseRegion = 'russia' | 'world';
/**
 * Supported release presentation modes.
 */
export type CalendarView = 'calendar' | 'list';
/**
 * Calendar route state with a YYYY-MM month, premiere region and view mode.
 */
export interface CalendarState { month: string; region: ReleaseRegion; view: CalendarView }

const moscow = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' });
/**
 * Reads the current calendar date in the Europe/Moscow time zone.
 *
 * @returns A YYYY-MM-DD date string.
 */
export const todayInMoscow = () => moscow.format(new Date());
/**
 * Checks supported four-digit calendar months below year 9999.
 *
 * @param value - Candidate YYYY-MM string.
 * @returns Whether the value can be used by calendar navigation.
 */
export const validMonth = (value: string) => /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value) && value < '9999';
/**
 * Capitalizes the first character of a string.
 *
 * @param text - Input text.
 * @returns Text with its first character converted to uppercase.
 */
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Normalizes calendar URL parameters, defaulting to the current Moscow month and Russian calendar view.
 *
 * @param query - Calendar search parameters.
 * @returns Valid month, region and view state.
 */
export function calendarState(query: URLSearchParams): CalendarState {
  const month = query.get('month') || '';
  return {
    month: validMonth(month) ? month : todayInMoscow().slice(0, 7),
    region: query.get('region') === 'world' ? 'world' : 'russia',
    view: query.get('view') === 'list' ? 'list' : 'calendar',
  };
}

/**
 * Serializes calendar state while omitting the default region and view.
 *
 * @param state - Normalized calendar state.
 * @returns A local release calendar route.
 */
export function calendarPath(state: CalendarState) {
  const params = new URLSearchParams({ month: state.month });
  if (state.region !== 'russia') params.set('region', state.region);
  if (state.view !== 'calendar') params.set('view', state.view);
  return '/releases?' + params;
}

/**
 * Builds a film route carrying its calendar return destination.
 *
 * @param id - Film identifier.
 * @param state - Calendar selection to preserve.
 * @returns A film route containing encoded fromReleases state.
 */
export const releaseFilmPath = (id: number, state: CalendarState) =>
  '/film/' + id + '?' + new URLSearchParams({ fromReleases: calendarPath(state).split('?')[1] });

/**
 * Reconstructs the calendar return link from a detail page.
 *
 * @param query - Film URL parameters.
 * @returns Return-link text and href, or null when fromReleases is absent.
 */
export function calendarReturn(query: URLSearchParams) {
  if (!query.has('fromReleases')) return null;
  return { href: calendarPath(calendarState(new URLSearchParams(query.get('fromReleases')))), text: 'К календарю релизов' };
}

/**
 * Shifts a valid month using UTC date arithmetic across year boundaries.
 *
 * @param month - YYYY-MM month.
 * @param offset - Signed number of months to move.
 * @returns The resulting YYYY-MM month.
 * @throws {RangeError} When the date cannot be represented.
 */
export function shiftMonth(month: string, offset: number) {
  const [year, m] = month.split('-').map(Number);
  return new Date(Date.UTC(year, m - 1 + offset, 1)).toISOString().slice(0, 7);
}

/**
 * Formats a date-only ISO value in Russian using UTC to avoid time zone day shifts.
 *
 * @param iso - YYYY-MM-DD date string.
 * @param options - Intl date formatting options.
 * @returns The formatted date label.
 * @throws {RangeError} When the date or formatting options are invalid.
 */
export function dateLabel(iso: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('ru-RU', { ...options, timeZone: 'UTC' }).format(new Date(iso + 'T00:00:00Z'));
}

/**
 * Formats a Russian month heading with an optional year.
 *
 * @param month - YYYY-MM month.
 * @param withYear - Whether to append the year.
 * @returns Capitalized month heading.
 */
export function monthTitle(month: string, withYear = false) {
  return capital(dateLabel(month + '-01', { month: 'long' })) + (withYear ? ' ' + month.slice(0, 4) : '');
}

/**
 * Builds the empty-calendar heading with the Russian month in the appropriate grammatical form.
 *
 * @param month - Valid YYYY-MM month.
 * @returns The empty-month heading.
 */
export function emptyMonthTitle(month: string) {
  const form = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'][Number(month.slice(5)) - 1];
  return 'В ' + form + ' релизов пока нет';
}

/**
 * Builds complete Monday-first calendar weeks using date-only UTC arithmetic.
 *
 * @param month - Valid YYYY-MM month.
 * @returns Day entries with ISO date, day number and whether they belong to the selected month.
 */
export function monthDays(month: string) {
  const first = new Date(month + '-01T00:00:00Z');
  const lead = (first.getUTCDay() + 6) % 7;
  const last = new Date(shiftMonth(month, 1) + '-01T00:00:00Z');
  const days = (last.getTime() - first.getTime()) / 86400000;
  return Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, index) => {
    const day = new Date(first.getTime() + (index - lead) * 86400000);
    const iso = day.toISOString().slice(0, 10);
    return { iso, day: day.getUTCDate(), inMonth: iso.startsWith(month) };
  });
}
