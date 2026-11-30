/**
 * Frame identity link pointing to the home route.
 * @module
 */
import './logo.css';
import templateSource from './Logo.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';

const mark = new URL('../../assets/images/logo-mark.svg', import.meta.url).href;
const template = await loadAssets({ template: templateSource });

/**
 * Home link with optional props.current for aria-current and an imported logo mark.
 */
export class Logo extends Component {
  static template = template;

  context() {
    return { mark, current: this.props.current };
  }
}
