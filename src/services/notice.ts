/**
 * Notification publishing consumed by the shared toast stack.
 * @module
 */
import { eventBus } from '../core/event-bus.js';

/**
 * Publishes a notification with an optional action.
 *
 * @param message - User-facing notification text.
 * @param options - Severity and optional action with a label, href or run callback.
 */
export const notify = (message: string, { type = 'info', action }: { type?: 'info' | 'success' | 'error'; action?: { label: string; run?: () => void; href?: string } } = {}) =>
  eventBus.emit('notice', { message, type, action });
