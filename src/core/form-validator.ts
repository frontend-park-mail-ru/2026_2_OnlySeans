/**
 * Form validity evaluation with touched-field error visibility.
 * @module
 */
/**
 * Evaluates field rules and shows messages only for touched, non-empty input controls.
 */
export class FormValidator {
  #rules;
  #touched = new Set();

  /**
   * Stores field validation rules.
   *
   * @param rules - Entries containing a TextField, a check(value) callback and an optional active()
   *   predicate.
   */
  constructor(rules) {
    this.#rules = rules;
  }

  /**
   * Marks a field as eligible to display validation messages.
   *
   * @param field - The TextField instance referenced by a validation rule.
   */
  touch(field) {
    this.#touched.add(field);
  }

  /**
   * Evaluates active rules, updates field messages and optionally touches all rule fields.
   *
   * @param options - showAll marks every field as touched, while empty inputs still hide their message.
   * @returns Whether every active field check returned an empty error message.
   */
  validate({ showAll = false } = {}) {
    let valid = true;
    for (const rule of this.#rules) {
      const isActive = !rule.active || rule.active();
      const error = isActive ? rule.check(rule.field.value) : '';
      if (error) valid = false;
      if (showAll) this.touch(rule.field);
      const visible = this.#touched.has(rule.field) && rule.field.input.value.trim() !== '';
      rule.field.setError(visible ? error : '');
    }
    return valid;
  }
}
