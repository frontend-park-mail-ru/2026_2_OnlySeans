/**
 * Reactive favorite, watch-later and watched controls with guest notifications.
 * @module
 */
import './movie-actions.css';
import templateSource from './MovieActions.hbs';
import { Component } from '../../core/component.js';
import { store } from '../../core/store.js';
import { isSaved, toggleSaved, watchLibrary, watchPendingFilm } from '../../services/library.js';
import { isUpcoming, upcomingDates, requireReleased } from '../../services/film-premiere.js';
import { ServerError, errorMessage } from '../../api/errors.js';
import { notify } from '../../services/notice.js';
import { loginPathHere } from '../../services/auth-return.js';
import { loadAssets } from '../../core/assets.js';

const template = await loadAssets({ template: templateSource });

const LABELS = {
  favorite: ['В избранное', 'Убрать из избранного'],
  watchlater: ['Смотреть позже', 'Убрать из «Смотреть позже»'],
  watched: ['Отметить просмотренным', 'Убрать из просмотренного'],
};

const GUEST_MESSAGE = {
  favorite: 'Войдите, чтобы добавлять фильмы в избранное.',
  watchlater: 'Войдите, чтобы откладывать фильмы на потом.',
  watched: 'Войдите, чтобы отмечать просмотренные фильмы.',
};

/**
 * Film library controls taking props.film and a card or hero variant. Server failures are shown as
 * notifications.
 */
export class MovieActions extends Component {
  static template = template;

  #releaseDate: string | null | undefined;

  context() {
    const { film, variant = 'card' } = this.props;
    const favorite = isSaved('favorite', film.id);
    const watchlater = isSaved('watchlater', film.id);
    const watched = isSaved('watched', film.id);
    const watchedLocked = !watched && isUpcoming({ year: film.year, releaseDate: film.releaseDate ?? this.#releaseDate });
    return {
      variant,
      wide: variant === 'hero',
      title: film.title,
      favorite,
      watchlater,
      watched,
      favoriteLabel: LABELS.favorite[Number(favorite)],
      watchlaterLabel: LABELS.watchlater[Number(watchlater)],
      watchedLocked,
      watchedLabel: watchedLocked
        ? 'Отметка доступна со дня премьеры' : LABELS.watched[Number(watched)],
    };
  }

  onRender() {
    const { film } = this.props;
    if (film.releaseDate === undefined && this.#releaseDate === undefined) {
      upcomingDates().then(dates => {
        this.#releaseDate = dates.get(film.id) || null;
        if (this.element && this.#releaseDate) this.#refresh();
      }).catch(() => { /* The write checks this film's dates before saving. */ });
    }
    this.delegate('click', '[data-list]', (event, button) => this.#toggle(button.dataset.list));
    this.watch(watchPendingFilm(film.id, () => this.#refresh()));
    this.watch(watchLibrary(() => this.#refresh()));
    this.watch(store.watch('user', () => this.#refresh()));
  }

  async #toggle(list) {
    if (!store.get('user')) {
      notify(GUEST_MESSAGE[list], {
        type: 'error',
        action: { label: 'Войти', href: loginPathHere() },
      });
      return;
    }
    try {
      const id = this.props.film.id;
      await toggleSaved(list, id, list === 'watched' ? () => requireReleased(id) : undefined);
    } catch (error) {
      notify(error.message === ServerError.FILM_UNRELEASED ? errorMessage(error) : error.message, { type: 'error' });
    }
  }

  #refresh() {
    if (!this.element) return;
    const state = this.context();
    for (const list of ['favorite', 'watchlater', 'watched'] as const) {
      const button = this.find<HTMLButtonElement>(`[data-list="${list}"]`);
      const pressed = String(state[list]);
      const label = state[`${list}Label`];
      if (button.getAttribute('aria-pressed') !== pressed || button.title !== label) {
        button.setAttribute('aria-pressed', pressed);
        button.setAttribute('aria-label', `${label}: ${state.title}`);
        button.title = label;
        const caption = button.querySelector('.movie-actions__label');
        if (caption) caption.textContent = label;
      }
      if (list === 'watched' && button.disabled !== state.watchedLocked) button.disabled = state.watchedLocked;
    }
  }
}
