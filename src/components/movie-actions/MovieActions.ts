import './movie-actions.css';
import templateSource from './MovieActions.hbs';
import { Component } from '../../core/component.js';
import { store } from '../../core/store.js';
import { isSaved, toggleSaved, watchLibrary } from '../../services/library.js';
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

export class MovieActions extends Component {
  static template = template;

  context() {
    const { film, variant = 'card' } = this.props;
    const favorite = isSaved('favorite', film.id);
    const watchlater = isSaved('watchlater', film.id);
    const watched = isSaved('watched', film.id);
    const blocked = !!store.get('user') && !store.get('onlineconf').libraryAddEnabled;
    return {
      disableFavorite: blocked && !favorite, disableWatchlater: blocked && !watchlater, disableWatched: blocked && !watched,
      variant,
      wide: variant === 'hero',
      title: film.title,
      favorite,
      watchlater,
      watched,
      favoriteLabel: LABELS.favorite[Number(favorite)],
      watchlaterLabel: LABELS.watchlater[Number(watchlater)],
      watchedLabel: LABELS.watched[Number(watched)],
    };
  }

  onRender() {
    this.delegate('click', '[data-list]', (event, button) => this.#toggle(button.dataset.list));
    let allowed = store.get('onlineconf').libraryAddEnabled;
    this.watch(store.watch('onlineconf', state => {
      if (allowed !== state.libraryAddEnabled && this.element) {
        allowed = state.libraryAddEnabled;
        this.#refresh();
      }
    }));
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
      await toggleSaved(list, this.props.film.id);
    } catch (error) {
      notify(error.message, { type: 'error' });
    }
  }

  #refresh() {
    const focused = this.element.contains(document.activeElement)
      ? document.activeElement.classList[1]
      : null;
    this.update();
    if (focused) this.find(`.${focused}`)?.focus({ preventScroll: true });
  }
}
