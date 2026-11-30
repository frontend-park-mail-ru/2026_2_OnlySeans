/** Header-to-page filter coordination, with listeners owned by mounted components. @module */
import { eventBus } from '../core/event-bus.js';
export const toggleFilterPanel = (opener: HTMLElement) => eventBus.emit('filters:toggle', opener);
export const watchFilterToggle = (handler: (opener: HTMLElement) => void) => eventBus.on('filters:toggle', handler);
export const reportFilterPanel = (open: boolean, count: number) => eventBus.emit('filters:state', { open, count });
export const watchFilterPanel = (handler: (state: { open: boolean; count: number }) => void) => eventBus.on('filters:state', handler);
