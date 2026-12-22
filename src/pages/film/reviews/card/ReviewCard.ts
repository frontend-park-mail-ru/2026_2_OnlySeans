import { shortDashes } from '../../../../core/format.js';
import { reducedMotion } from '../../../../services/appearance.js';
import './review-card.css';
import templateSource from './ReviewCard.hbs';
import { Component } from '../../../../core/component.js';
import { loadAssets } from '../../../../core/assets.js';
import { assetUrl } from '../../../../api/http.js';
import { getProfileAvatar, getProfileIdentity } from '../../../../api/profile-privacy.js';
import { store } from '../../../../core/store.js';

const template = await loadAssets({ template: templateSource });

export class ReviewCard extends Component {
  static template = template;

  #revealed = false;
  #revealing = false;
  #expanded = false;
  #animating = false;
  #avatarUrl = '';

  context() {
    const { review } = this.props;
    return {
      review: { ...review, title: shortDashes(review.title), text: shortDashes(review.text) },
      expanded: this.#expanded,
      own: this.props.own,
      avatarUrl: this.props.avatarUrl || this.#avatarUrl,
      hidden: review.spoiler && !this.props.own && !this.#revealed,
    };
  }

  onRender() {
    void this.#loadAvatar();
    const avatar = this.find<HTMLImageElement>('[data-author-avatar]');
    if (avatar) this.on('error', () => {
      avatar.remove();
      this.find('[data-author-initials]').hidden = false;
    }, avatar);
    this.delegate('click', '[data-expand]', () => this.#toggleText());
    const frame = requestAnimationFrame(() => {
      const text = this.find('[data-review-text]');
      const toggle = this.find<HTMLButtonElement>('[data-expand]');
      if (text && toggle) toggle.hidden = !this.#expanded && text.scrollHeight <= text.clientHeight + 1;
    });
    this.watch(() => cancelAnimationFrame(frame));
    this.delegate('click', '[data-reveal]', () => this.#revealSpoiler());
  }

  async #loadAvatar() {
    if (this.props.avatarUrl || this.#avatarUrl) return;
    const authorId = this.props.review?.author?.id;
    if (!authorId) return;
    const ownAvatar = store.get('user')?.id === authorId ? store.get('avatarUrl') : '';
    if (ownAvatar) { this.#avatarUrl = ownAvatar; this.update(); return; }
    try {
      const identity = await getProfileIdentity(authorId, new AbortController().signal);
      if (identity.is_private || !identity.avatar_filename) return;
      const data = await getProfileAvatar(identity.avatar_filename, new AbortController().signal);
      this.#avatarUrl = assetUrl(data.url);
      if (this.element) this.update();
    } catch { /* initials remain a safe fallback when avatar loading fails */ }
  }

  #revealSpoiler() {
    if (this.#revealing) return;
    const spoiler = this.find('.review-card__spoiler');
    if (!spoiler) return;
    this.#revealing = true;
    const duration = reducedMotion() ? 0 : 650;
    spoiler.style.setProperty('--spoiler-reveal-duration', `${duration}ms`);
    spoiler.classList.add('review-card__spoiler--revealing');
    const timer = window.setTimeout(() => {
      this.#revealed = true;
      this.#revealing = false;
      if (this.element?.contains(spoiler)) this.update();
    }, duration);
    this.watch(() => window.clearTimeout(timer));
  }

  async #toggleText() {
    if (this.#animating) return;
    const text = this.find('[data-review-text]');
    const toggle = this.find<HTMLButtonElement>('[data-expand]');
    if (!text) return;

    if (this.#expanded) this.element.scrollIntoView({ block: 'start', behavior: 'instant' });

    const start = text.getBoundingClientRect().height;
    if (this.#expanded) text.classList.add('review-card__text--collapsed');
    else text.classList.remove('review-card__text--collapsed');
    const end = text.getBoundingClientRect().height;
    text.classList.remove('review-card__text--collapsed');
    text.style.height = `${start}px`;
    text.style.overflow = 'hidden';

    this.#animating = true;
    if (toggle) {
      toggle.textContent = this.#expanded ? 'Развернуть' : 'Свернуть';
      toggle.setAttribute('aria-expanded', String(!this.#expanded));
      toggle.disabled = true;
    }
    const duration = reducedMotion() ? 0 : 720;
    const animation = text.animate(
      [{ height: `${start}px` }, { height: `${end}px` }],
      { duration, easing: 'ease-in-out', fill: 'forwards' },
    );
    this.watch(() => animation.cancel());
    try {
      await animation.finished;
      if (this.element?.contains(text)) {
        const wasExpanded = this.#expanded;
        this.#expanded = !this.#expanded;
        this.update();
        if (wasExpanded) this.element.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    } catch {
      return;
    } finally {
      this.#animating = false;
    }
  }
}
