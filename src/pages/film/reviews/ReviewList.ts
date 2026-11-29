import './review-list.css';
import templateSource from './ReviewList.hbs';
import { Component } from '../../../core/component.js';
import { store } from '../../../core/store.js';
import { getReviewsPage } from '../../../api/reviews.js';
import { errorMessage } from '../../../api/errors.js';
import { notify } from '../../../services/notice.js';
import { myReview } from '../../../services/my-review.js';
import { ReviewCard } from './card/ReviewCard.js';
import { loadAssets } from '../../../core/assets.js';
import { skeletonMarkup } from '../../../components/skeleton/Skeleton.js';

const template = await loadAssets({ template: templateSource });

export class ReviewList extends Component {
  static template = template;

  #cards = [];
  #nextOffset = 0;
  #hasMore = false;
  #busy = false;

  constructor(props) {
    super(props);
    this.#add(props.page);
  }

  context() {
    return {
      onlyMine: Boolean(myReview(this.props.film.id)),
      hasMore: this.#hasMore,
      busy: this.#busy,
    };
  }

  onRender() {
    this.#syncEmpty();
    this.#append(this.#cards);
    this.delegate('click', '[data-more]', () => this.#more());
  }

  #syncEmpty() {
    const empty = !this.#cards.length && !this.#hasMore;
    this.element.hidden = empty && !this.props.canReview;
    this.find('[data-empty]').hidden = !empty || !this.props.canReview;
  }

  #append(cards: ReviewCard[]) {
    const items = this.find('[data-items]');
    cards.forEach((card) => {
      const item = document.createElement('li');
      items.append(item);
      this.insert(item, card);
    });
  }

  #add({ reviews, nextOffset, hasMore }) {
    const me = store.get('user')?.id;
    const known = new Set(this.#cards.map((card) => card.props.review.id));
    reviews
      .filter((review) => review.author.id !== me && !known.has(review.id))
      .forEach((review) => this.#cards.push(new ReviewCard({ review })));
    this.#nextOffset = nextOffset;
    this.#hasMore = hasMore;
  }

  async #more() {
    if (this.#busy) return;
    this.#busy = true;
    const more = this.find<HTMLButtonElement>('[data-more]');
    const loading = this.find('[data-loading]');
    more.disabled = true; more.textContent = 'Загружаем...';
    loading.innerHTML = skeletonMarkup({ variant: 'reviews', count: 2, label: 'Загружаем отзывы…' });
    try {
      const next = await getReviewsPage(this.props.film.id, this.#nextOffset);
      if (!this.element) return;
      const start = this.#cards.length;
      this.#add(next);
      this.#append(this.#cards.slice(start));
    } catch (error) {
      notify(errorMessage(error), { type: 'error' });
    } finally {
      this.#busy = false;
      if (this.element) {
        loading.replaceChildren(); more.disabled = false;
        more.textContent = 'Показать ещё'; more.hidden = !this.#hasMore;
        this.#syncEmpty();
      }
    }
  }
}
