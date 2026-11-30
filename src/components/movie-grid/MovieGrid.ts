/**
 * Shared movie-card collection with lightweight grid and list switching.
 * @module
 */
import './movie-grid.css';
import templateSource from './MovieGrid.hbs';
import { Component } from '../../core/component.js';
import { MovieCard } from '../movie-card/MovieCard.js';
import { loadAssets } from '../../core/assets.js';

const template = await loadAssets({ template: templateSource });

/**
 * Renders props.films as cards, with optional filmHref(film) and scoreLabel(film) callbacks.
 */
export class MovieGrid extends Component {
  static template = template;

  onRender() {
    this.props.films.forEach((film) => this.insert(this.element, new MovieCard({
      film, href: this.props.filmHref?.(film), scoreLabel: this.props.scoreLabel?.(film),
    })));
  }

  /**
   * Changes the display mode on the existing root without recreating movie cards.
   *
   * @param view - grid or list display mode.
   */
  setView(view) {
    this.props.view = view;
    this.element.dataset.view = view;
  }
}
