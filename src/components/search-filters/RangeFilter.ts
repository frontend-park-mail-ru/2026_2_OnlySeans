/** Keyboard and touch accessible dual range with exact numeric entry and quick presets. @module */
import source from './RangeFilter.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';
const template = await loadAssets({ template: source });
interface Props {
  label: string; min: number; max: number; step: number; low: number; high: number;
  presets: { label: string; low: number; high: number }[];
  onChange: (low: number, high: number) => void;
}

/** Keeps input nodes stable while dragging and prevents crossed bounds. */
export class RangeFilter extends Component<Props> {
  static template = template;
  #low = this.props.low;
  #high = this.props.high;
  onRender() {
    this.setValues(this.#low, this.#high);
    this.delegate('input', '[data-slider]', (_, node) => this.#commit(node as HTMLInputElement));
    // Do not rewrite incomplete years or decimals while the user is typing.
    this.delegate('change', '[data-number]', (_, node) => this.#commit(node as HTMLInputElement));
    this.delegate('keydown', '[data-number]', (event, node) => {
      if ((event as KeyboardEvent).key === 'Enter') { event.preventDefault(); node.blur(); }
    });
    this.delegate('click', '[data-low]', (_, button) => {
      this.setValues(Number(button.dataset.low), Number(button.dataset.high));
      this.props.onChange(this.#low, this.#high);
    });
    this.delegate('pointerdown', '[data-track]', (event, track) => {
      if (event.target instanceof HTMLInputElement) return;
      const pointer = event as PointerEvent;
      const box = track.getBoundingClientRect();
      const value = this.props.min + (pointer.clientX - box.left) / box.width * (this.props.max - this.props.min);
      const bound = Math.abs(value - this.#low) <= Math.abs(value - this.#high) ? 'low' : 'high';
      const input = this.find<HTMLInputElement>('[data-slider][data-bound="' + bound + '"]');
      input.value = String(value); input.focus({ preventScroll: true }); input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  #commit(input: HTMLInputElement) {
    if (input.value === '' || !Number.isFinite(input.valueAsNumber)) { this.setValues(this.#low, this.#high); return; }
    const value = Number((Math.round(input.valueAsNumber / this.props.step) * this.props.step).toFixed(1));
    if (input.dataset.bound === 'low') this.#low = Math.min(this.#high, Math.max(this.props.min, value));
    else this.#high = Math.max(this.#low, Math.min(this.props.max, value));
    this.setValues(this.#low, this.#high); this.props.onChange(this.#low, this.#high);
  }
  /** Updates thumbs, selection and numeric fields after resets or history navigation. */
  setValues(low: number, high: number) {
    this.#low = Math.max(this.props.min, Math.min(this.props.max, low, high));
    this.#high = Math.max(this.props.min, Math.min(this.props.max, Math.max(low, high)));
    this.element.style.setProperty('--range-low', 100 * (this.#low - this.props.min) / (this.props.max - this.props.min) + '%');
    this.element.style.setProperty('--range-high', 100 * (this.#high - this.props.min) / (this.props.max - this.props.min) + '%');
    for (const input of this.findAll<HTMLInputElement>('input[data-bound]')) {
      const value = input.dataset.bound === 'low' ? this.#low : this.#high;
      input.value = String(Number(value.toFixed(1)));
      input.setAttribute('aria-valuetext', String(value));
    }
    this.findAll('[data-low]').forEach(button => button.setAttribute('aria-pressed',
      String(Number(button.dataset.low) === this.#low && Number(button.dataset.high) === this.#high)));
  }
}
