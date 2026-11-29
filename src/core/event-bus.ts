/**
 * Synchronous application events with independent listener error handling.
 * @module
 */
/**
 * Dispatches named events and keeps callbacks grouped by event name.
 */
class EventBus {
  #listeners = new Map();

  /**
   * Registers a listener once per event and callback identity.
   *
   * @param event - Event name.
   * @param handler - Callback accepting the emitted payload.
   * @returns An unsubscribe function.
   */
  on(event, handler) {
    if (!this.#listeners.has(event)) this.#listeners.set(event, new Set());
    this.#listeners.get(event).add(handler);
    return () => this.off(event, handler);
  }

  /**
   * Removes a previously registered listener.
   *
   * @param event - Event name.
   * @param handler - The exact callback registered with on.
   */
  off(event, handler) {
    const handlers = this.#listeners.get(event);
    if (!handlers) return;
    handlers.delete(handler);
    if (!handlers.size) this.#listeners.delete(event);
  }

  /**
   * Invokes a snapshot of event listeners synchronously and logs individual callback failures.
   *
   * @param event - Event name.
   * @param payload - Value passed to every listener.
   */
  emit(event, payload) {
    [...(this.#listeners.get(event) || [])].forEach((handler) => {
      try {
        handler(payload);
      } catch (error) {
        console.error(`Ошибка в обработчике события "${event}"`, error);
      }
    });
  }
}

/**
 * Shared event bus for store changes, library updates and notifications.
 */
export const eventBus = new EventBus();
