/** Three-state facet selection with explicit desktop actions and a touch-friendly cycle. @module */
import source from './FilterChoices.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';
const template = await loadAssets({ template: source });
const includeIcon = new URL('../../assets/filters/include.svg', import.meta.url).href;
const excludeIcon = new URL('../../assets/filters/exclude.svg', import.meta.url).href;
export interface FacetOption { value: string; label: string }
interface Props {
  label: string; options: FacetOption[]; included: string[]; excluded: string[];
  onChange: (included: string[], excluded: string[]) => void;
}

/** Owns one facet without rerendering focused buttons on selection. */
export class FilterChoices extends Component<Props> {
  static template = template;
  #included = new Set(this.props.included);
  #excluded = new Set(this.props.excluded);
  context() { return { ...this.props, includeIcon, excludeIcon, searchable: this.props.options.length > 12,
    searchLabel: this.props.label === 'Жанры' ? 'Найти жанр' : 'Найти страну' }; }
  onRender() {
    this.setSelection(this.props.included, this.props.excluded);
    this.delegate('click', '[data-action]', (_, button) => {
      const value = button.closest<HTMLElement>('[data-value]').dataset.value;
      const current = this.#excluded.has(value) ? 'exclude' : this.#included.has(value) ? 'include' : 'neutral';
      const touch = matchMedia('(max-width: 760px)').matches && button.dataset.action === 'label';
      const action = touch ? ({ neutral: 'include', include: 'exclude', exclude: 'neutral' }[current])
        : button.dataset.action === 'label' ? 'include' : button.dataset.action;
      this.#included.delete(value); this.#excluded.delete(value);
      if (touch || action !== current) {
        if (action === 'include') this.#included.add(value);
        if (action === 'exclude') this.#excluded.add(value);
      }
      this.setSelection([...this.#included], [...this.#excluded]);
      this.props.onChange([...this.#included], [...this.#excluded]);
    });
    this.delegate('input', '[data-choice-search]', (_, input) => {
      const needle = (input as HTMLInputElement).value.trim().toLocaleLowerCase('ru');
      this.findAll('[data-value]').forEach(row => { row.hidden = !row.title.toLocaleLowerCase('ru').includes(needle); });
      this.find('.filter-choices__empty').hidden = this.findAll('[data-value]').some(row => !row.hidden);
    });
  }
  /** Synchronizes Back/Forward and reset without replacing the active DOM control. */
  setSelection(included: string[], excluded: string[]) {
    this.#included = new Set(included); this.#excluded = new Set(excluded);
    for (const row of this.findAll('[data-value]')) {
      const value = row.dataset.value;
      const state = this.#excluded.has(value) ? 'exclude' : this.#included.has(value) ? 'include' : 'neutral';
      row.dataset.state = state;
      row.querySelector('[data-action="include"]').setAttribute('aria-pressed', String(state === 'include'));
      row.querySelector('[data-action="exclude"]').setAttribute('aria-pressed', String(state === 'exclude'));
      const label = row.querySelector('[data-action="label"]');
      label.setAttribute('aria-pressed', String(state !== 'neutral'));
      label.setAttribute('aria-label', row.title + ': ' + ({ neutral: 'не выбрано', include: 'включено', exclude: 'исключено' }[state]));
    }
  }
}
