/**
 * Shared styled button or SPA link.
 * @module
 */
import './button.css';
import templateSource from './Button.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';

const template = await loadAssets({ template: templateSource });

/**
 * Control taking text and optional href, variant, type, disabled, iconBefore and onClick. An href
 * renders an anchor.
 */
export class Button extends Component {
  static template = template;

  context() {
    return { variant: 'primary', type: 'button', ...this.props };
  }

  onRender() {
    if (this.props.onClick) this.on('click', this.props.onClick);
  }
}
