/**
 * Score options and Russian score formatting for rating widgets.
 * @module
 */
/**
 * Supported whole-number personal scores from 1 through 10.
 */
export const SCORES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/**
 * Selects the Russian qualitative label associated with a score band.
 *
 * @param value - Numeric score.
 * @returns The display label for that score band.
 */
export const scoreWord = (value) => {
  if (value >= 9) return 'шедевр';
  if (value >= 7) return 'отлично';
  if (value >= 5) return 'неплохо';
  if (value >= 3) return 'слабо';
  return 'плохо';
};

/**
 * Formats a score using Russian separators and at most one decimal digit.
 *
 * @param value - Numeric score.
 * @returns Localized score text.
 */
export const formatScore = (value) => value.toLocaleString('ru', { maximumFractionDigits: 1 });
