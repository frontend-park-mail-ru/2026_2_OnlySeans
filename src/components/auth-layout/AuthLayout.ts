/** Navigation-free shell for the login and registration forms. @module */
import './auth-layout.css';
import templateSource from './AuthLayout.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';
import { arrive } from '../../services/page-transition.js';

const template = await loadAssets({ template: templateSource });

/** Owns the auth page while preserving form state when switching between its modes. */
export class AuthLayout extends Component {
  static template = template;
  #page = null;

  /** Mounts the destination form or reuses the current form when its mode changes. */
  show(page, { toTop = false } = {}) {
    if (this.#page?.constructor === page.constructor && this.#page.reuse?.(page.props)) return;
    if (this.#page) this.remove(this.#page);
    const content = this.find('.app-layout__content');
    this.#page = this.insert(content, page);
    if (toTop) window.scrollTo(0, 0);
    arrive(content, { rise: false });
  }
}
