/**
 * Shared film preview card and saved-list controls.
 * @module
 */
import './movie-card.css';
import templateSource from './MovieCard.hbs';
import { Component } from '../../core/component.js';
import { MovieActions } from '../movie-actions/MovieActions.js';
import { loadAssets } from '../../core/assets.js';

const formatScore = new Intl.NumberFormat('ru', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const template = await loadAssets({ template: templateSource });

/**
 * Card taking props.film with optional href and scoreLabel. Missing posters use the template
 * placeholder.
 */
export class MovieCard extends Component {
  static template = template;

  context() {
    const { film, scoreLabel } = this.props;
    return { ...this.props, scoreLabel: scoreLabel || (film.rating > 0 ? formatScore.format(film.rating) : '') };
  }

  onRender() {
    this.insert('actions', new MovieActions({ film: this.props.film, variant: 'card' }));
  }
}
