/**
 * Individual notification with close and optional action controls.
 * @module
 */
import templateSource from './Toast.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';

const template = await loadAssets({ template: templateSource });

const ICONS = { error: 'alert', success: 'check', info: 'info' };

/**
 * Notification taking message, type, onClose and optional action with label, run or href.
 */
export class Toast extends Component {
  static template = template;

  context() {
    return { ...this.props, iconName: ICONS[this.props.type] || 'info' };
  }

  onRender() {
    this.delegate('click', '.toast__close', () => this.props.onClose());
    this.delegate('click', '.toast__action', () => {
      this.props.onClose();
      this.props.action.run?.();
    });
  }
}
