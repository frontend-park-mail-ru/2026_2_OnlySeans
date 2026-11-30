import './film-rating.css';
import templateSource from './FilmRating.hbs';
import { Component } from '../../../core/component.js';
import { store } from '../../../core/store.js';
import { countLabel } from '../../../core/format.js';
import { getAudienceRating } from '../../../api/reviews.js';
import { clearScore, myScore, setScore, waitForMyScore } from '../../../services/my-review.js';
import { skeletonMarkup } from '../../../components/skeleton/Skeleton.js';
import { errorMessage } from '../../../api/errors.js';
import { formatScore, scoreWord } from '../../../services/ratings.js';
import { isUpcoming } from '../../../services/film-premiere.js';
import { ScoreScale } from '../../../components/score-scale/ScoreScale.js';
import { loginPathHere } from '../../../services/auth-return.js';
import { notify } from '../../../services/notice.js';
import { loadAssets } from '../../../core/assets.js';

const template = await loadAssets({ template: templateSource });

export class FilmRating extends Component {
  static template = template;

  #audience: { average: number; count: number } | null = null;
  #busy = false;
  #loaded = false;
  #pending = null;
  #refs: ReturnType<Component['refs']> = {};
  #scale = null;
  #awaitingAudience = true;
  #awaitingMine = !!store.get('user');

  get #locked() { return this.props.film.releaseDate === undefined || isUpcoming(this.props.film); }

  get #score() {
    return myScore(this.props.film.id);
  }

  get #shown() {
    return this.#pending ?? this.#score;
  }

  #texts() {
    const { average, count } = this.#audience ?? { average: 0, count: 0 };
    const value = this.#shown;
    return {
      average: average ? formatScore(average) : '',
      audience: average
        ? `средняя оценка зрителей\n${countLabel(count, ['оценка', 'оценки', 'оценок'])}`
        : this.#audience
          ? 'Пока нет оценок.'
          : 'Средняя оценка недоступна.',
      mine: value ? `${value}, ${scoreWord(value)}` : '',
    };
  }

  context() {
    return {
      ...this.#texts(),
      lockReason: this.#locked && (this.props.film.releaseDate === undefined
        ? 'Не удалось проверить дату премьеры. Обновите страницу, чтобы поставить оценку.' : 'Оценить можно со дня премьеры.'),
      user: store.get('user'),
      loginHref: loginPathHere(),
      skeleton: skeletonMarkup({ variant: 'rating', decorative: true }),
    };
  }

  onRender() {
    this.#refs = this.refs();
    this.#scale = !this.#locked && store.get('user')
      ? this.insert(
          'scale',
          new ScoreScale({
            labelledBy: 'film-rating-mine',
            onSelect: (value) => this.#rate(value),
          }),
        )
      : null;
    this.delegate('click', '.film-rating__reset', () => this.#reset());

    this.watch(store.watch('myReview', () => !this.#busy && this.#paint()));
    this.#paint();
    if (!this.#locked && this.#awaitingMine) void waitForMyScore(this.props.film.id).catch(() => {}).then(() => {
      if (this.element) { this.#awaitingMine = false; this.#paint(); }
    });
    if (!this.#loaded) {
      this.#loaded = true;
      this.#loadAudience();
    }
  }

  #paint() {
    if (!this.element) return;
    this.props.onAudience?.(this.#audience);
    const value = this.#shown;
    const texts = this.#texts();
    const { average, count, mine, mineBox, reset, audienceLoading, audienceBox, mineLoading, mineContent } = this.#refs;

    audienceLoading.hidden = !this.#awaitingAudience;
    audienceBox.setAttribute('aria-busy', String(this.#awaitingAudience));
    count.hidden = this.#awaitingAudience;
    if (mineLoading) { mineLoading.hidden = !this.#awaitingMine; mineContent.hidden = this.#awaitingMine; }

    this.#setText(average, texts.average);
    average.hidden = this.#awaitingAudience || !texts.average;
    count.textContent = texts.audience;
    if (!mine) return;

    this.#setText(mine, texts.mine);
    mineBox.hidden = !value;
    reset.hidden = !value;
    (reset as HTMLButtonElement).disabled = this.#busy;
    this.#scale.paint(value, this.#busy || this.#awaitingMine);
  }

  #setText(element, text) {
    if (element.textContent === text) return;
    element.textContent = text;
    element.classList.remove('film-rating__changed');
    element.getBoundingClientRect();
    element.classList.add('film-rating__changed');
  }

  async #loadAudience() {
    try {
      this.#audience = await getAudienceRating(this.props.film.id);
    } catch {
      this.#audience = null;
    }
    this.#awaitingAudience = false;
    this.#paint();
  }

  async #rate(value) {
    if (this.#locked || this.#busy || value === this.#score) return;
    await this.#save(value, () => setScore(this.props.film.id, value));
    this.#scale?.focus();
  }

  async #reset() {
    if (this.#busy || !this.#score) return;
    await this.#save(0, () => clearScore(this.props.film.id));
    this.#scale?.focus();
  }

  async #save(value, action) {
    this.#busy = true;
    this.#pending = value;
    this.#paint();
    try {
      if (await action()) {
        notify('Отправим оценку после подключения к сети.', { type: 'info' });
        return;
      }
      this.#audience = await getAudienceRating(this.props.film.id);
    } catch (error) {
      notify(errorMessage(error), { type: 'error' });
    } finally {
      this.#busy = false;
      this.#pending = null;
      this.#paint();
    }
  }
}
