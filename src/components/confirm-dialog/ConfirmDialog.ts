/**
 * Boolean confirmation through a native modal dialog.
 * @module
 */
import templateSource from './ConfirmDialog.hbs';
import { Modal } from '../modal/Modal.js';
import { loadAssets } from '../../core/assets.js';

const template = await loadAssets({ template: templateSource });

/**
 * Confirmation dialog with title, optional text and customizable cancelText and confirmText.
 */
export class ConfirmDialog extends Modal {
  static template = template;

  /**
   * Opens a confirmation dialog and resolves when it closes.
   *
   * @param props - Dialog content and optional button labels.
   * @returns A promise resolving true for confirmation and false for cancellation or dismissal.
   */
  static ask(props) {
    return new Promise((resolve) => {
      new ConfirmDialog({ cancelText: 'Отмена', confirmText: 'Да', ...props, resolve }).open();
    });
  }

  onRender() {
    let answer = false;
    this.delegate('click', '[data-answer]', (event, button) => {
      answer = button.dataset.answer === 'yes';
      this.close();
    });
    this.on('close', () => this.props.resolve(answer));
  }

  /**
   * Opens the confirmation and initially focuses the cancel action.
   *
   * @returns This dialog instance.
   */
  open() {
    super.open();
    this.find('[data-answer="no"]').focus();
    return this;
  }
}
