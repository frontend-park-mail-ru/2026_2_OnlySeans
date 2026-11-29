/**
 * Native dialog mounting, closing and component cleanup.
 * @module
 */
import './modal.css';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';

loadAssets({});

/**
 * Base component whose template root must be a native dialog. Closing destroys the mounted component.
 */
export class Modal extends Component {
  declare element: HTMLDialogElement;

  /**
   * Renders and mounts the dialog, binds close handling and opens it modally.
   *
   * @returns This dialog instance.
   * @throws {DOMException} When the browser cannot open the dialog modally.
   */
  open() {
    document.body.append(this.render());
    this.on('close', () => this.destroy());
    this.on('click', (event) => {
      if (event.target === this.element) this.close();
    });
    this.element.showModal();
    return this;
  }

  /**
   * Requests native dialog closure. The close listener performs component destruction.
   */
  close() {
    this.element?.close();
  }
}
