/**
 * Decorative stack made from up to three film poster URLs.
 * @module
 */
import './poster-stack.css';
import templateSource from './PosterStack.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';

const template = await loadAssets({ template: templateSource });

/**
 * Poster preview taking props.films and optional size, which defaults to small.
 */
export class PosterStack extends Component {
  static template = template;

  context() {
    return {
      size: this.props.size || 'small',
      posters: this.props.films.slice(0, 3).map((film) => film.poster),
    };
  }
}
