import './my-review.css';
import templateSource from './MyReview.hbs';
import { Component } from '../../../../core/component.js';
import { store } from '../../../../core/store.js';
import { myReview, reviewDraft, waitForMyReview, loadMyReview } from '../../../../services/my-review.js';
import { skeletonMarkup } from '../../../../components/skeleton/Skeleton.js';
import { ReviewCard } from '../card/ReviewCard.js';
import { ReviewForm } from '../form/ReviewForm.js';
import { loadAssets } from '../../../../core/assets.js';

const template = await loadAssets({ template: templateSource });

const Mode = Object.freeze({ CARD: 'card', FORM: 'form' });

export class MyReview extends Component {
  static template = template;

  #editing = Boolean(reviewDraft(this.props.film.id));
  #mode = null;
  #form = null;
  #ready = Boolean(reviewDraft(this.props.film.id));
  #failed = false;

  get #review() {
    return myReview(this.props.film.id);
  }

  #currentMode() {
    return this.#review && !this.#editing ? Mode.CARD : Mode.FORM;
  }

  context() {
    return { showCard: this.#currentMode() === Mode.CARD, loading: !this.#ready, error: this.#failed,
      skeleton: !this.#ready ? skeletonMarkup({ variant: 'reviews', count: 1, label: 'Загружаем ваш отзыв…' }) : '' };
  }

  onRender() {
    if (!this.#ready) {
      waitForMyReview(this.props.film.id).then(() => {
        if (this.element) { this.#ready = true; this.update(); }
      }).catch(() => {
        if (this.element) { this.#ready = true; this.#failed = true; this.update(); }
      });
      return;
    }
    if (this.#failed) {
      this.delegate('click', '[data-review-retry]', () => {
        this.#failed = false; this.#ready = false;
        void loadMyReview(this.props.film.id);
        this.update();
      });
      return;
    }
    this.#mode = this.#currentMode();
    if (this.#mode === Mode.CARD) {
      this.insert('card', new ReviewCard({ review: this.#review, own: true }));
      this.delegate('click', '[data-edit]', () => this.#edit());
    } else {
      this.#form = this.insert(
        'form',
        new ReviewForm({
          film: this.props.film,
          onDone: () => this.#close(),
          onCancel: this.#editing ? () => this.#close() : null,
        }),
      );
    }
    this.watch(store.watch('myReview', () => this.#sync()));
  }

  #sync() {
    if (this.#currentMode() !== this.#mode || this.#mode === Mode.CARD) this.update();
  }

  #edit() {
    this.#editing = true;
    this.update();
    this.#form.focus();
  }

  #close() {
    this.#editing = false;
    if (this.element) this.update();
  }
}
