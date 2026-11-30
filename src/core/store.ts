/**
 * Shared account, avatar and personal review state with key-specific change subscriptions.
 * @module
 */
import { eventBus } from './event-bus.js';
import type { Review } from '../api/reviews.js';
import type { Account } from '../services/offline-storage.js';

interface StoreState {
  user: Account | null;
  myReview: { filmId: number; review: Review | null; score: number } | null;
  avatarUrl: string;
}

/**
 * Stores shared UI state and emits events only for keys whose values changed by reference.
 */
class Store {
  #state: StoreState = { user: null, myReview: null, avatarUrl: '' };

  /**
   * Reads one state value.
   *
   * @param key - StoreState key to read.
   * @returns The current value for that key.
   */
  get<K extends keyof StoreState>(key: K) {
    return this.#state[key];
  }

  /**
   * Shallow-merges a patch and synchronously publishes events for changed keys.
   *
   * @param patch - State fields to replace.
   */
  set(patch: Partial<StoreState>) {
    const previous = this.#state;
    this.#state = { ...previous, ...patch };
    (Object.keys(patch) as (keyof StoreState)[]).forEach((key) => {
      if (previous[key] !== this.#state[key]) eventBus.emit(`store:${key}`, this.#state[key]);
    });
  }

  /**
   * Subscribes to changes to one state key without emitting the current value immediately.
   *
   * @param key - State key to observe.
   * @param handler - Callback receiving the new value.
   * @returns An unsubscribe function.
   */
  watch<K extends keyof StoreState>(key: K, handler: (value: StoreState[K]) => void) {
    return eventBus.on(`store:${key}`, handler);
  }
}

/**
 * Application-wide Store instance shared by pages and services.
 */
export const store = new Store();
