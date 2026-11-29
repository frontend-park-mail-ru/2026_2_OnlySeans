/**
 * Notification subscription, duplicate suppression and timed toast dismissal.
 * @module
 */
import './toast.css';
import templateSource from './ToastStack.hbs';
import { Component } from '../../core/component.js';
import { eventBus } from '../../core/event-bus.js';
import { Toast } from './Toast.js';
import { loadAssets } from '../../core/assets.js';
import { reducedMotion } from '../../services/appearance.js';

const template = await loadAssets({ template: templateSource });

const DURATION = { error: 2500, info: 4000, success: 4000 };

/**
 * Shows the latest error for 2.5 seconds. Other notices group by message and stay for four seconds.
 */
export class ToastStack extends Component {
  static template = template;

  #shown = new Map();

  onRender() {
    this.watch(eventBus.on('notice', (notice) => this.#show(notice)));
    this.watch(() => {
      for (const entry of this.#shown.values()) clearTimeout(entry.timer);
      this.#shown.clear();
    });
  }

  #show(notice) {
    const key = notice.type === 'error' ? 'error' : `${notice.type}:${notice.message}`;
    const existing = this.#shown.get(key);
    if (existing) {
      if (notice.type === 'error') existing.toast.update(notice);
      this.#restartTimer(existing, notice.type);
      return;
    }
    const toast = this.insert(
      this.element,
      new Toast({ ...notice, onClose: () => this.#close(key) }),
    );
    const entry = { toast, timer: null };
    this.#shown.set(key, entry);
    this.#restartTimer(entry, notice.type);

    this.element.dataset.open = '';
    this.element.hidePopover?.();
    this.element.showPopover?.();
  }

  #restartTimer(entry, type) {
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => entry.toast.props.onClose(), DURATION[type] || DURATION.info);
  }

  async #close(key) {
    const entry = this.#shown.get(key);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.#shown.delete(key);
    if (key !== 'error') await this.#leave(entry.toast.element);
    if (!this.element) return;
    this.remove(entry.toast);
    if (!this.#shown.size) {
      delete this.element.dataset.open;
      this.element.hidePopover?.();
    }
  }

  #leave(element) {
    if (!element || reducedMotion()) return null;
    const keyframes = [{ opacity: 1 }, { opacity: 0, transform: 'translateX(16px)' }];
    return element.animate(keyframes, { duration: 200, easing: 'ease-in', fill: 'forwards' })
      .finished;
  }
}
