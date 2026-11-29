import { reducedMotion } from './appearance.js';
/**
 * Page entrance animations respecting reduced motion and document visibility.
 * @module
 */


const RISE = [
  { opacity: 0, transform: 'translateY(10px)' },
  { opacity: 1, transform: 'none' },
];
const FADE = [{ opacity: 0 }, { opacity: 1 }];

/**
 * Animates a visible element with a fade and an optional upward entrance.
 *
 * @param element - Element to animate, or an absent value to skip.
 * @param options - Duration in milliseconds and whether to include the vertical entrance.
 */
export function arrive(element, { duration = 360, rise = true } = {}) {
  if (!element || reducedMotion() || document.hidden) return;
  element.animate(rise ? RISE : FADE, { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
}
