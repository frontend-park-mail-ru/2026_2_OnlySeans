/**
 * Base DOM component ownership, template rendering and subscription lifecycle.
 * @module
 */
type Template = (context: object) => string;

/**
 * Owns a single template root, child components and disposable event subscriptions.
 */
export class Component<Props extends object = Record<string, any>> {
  static template: Template = null;

  props: Props;
  element: HTMLElement;

  #cleanups: (() => void)[] = [];
  #children: Component[] = [];

  /**
   * Stores component properties. Call render before using DOM-dependent methods.
   *
   * @param props - Template data and callbacks accepted by the concrete component.
   */
  constructor(props = {} as Props) {
    this.props = props;
    this.element = null;
  }

  /**
   * Provides the object passed to the component template.
   *
   * @returns Component props by default. Subclasses can derive additional template fields.
   */
  context(): object {
    return this.props;
  }

  /**
   * Lifecycle hook called after the root exists and before render returns.
   */
  onRender() {}

  /**
   * Disposes previous children and subscriptions, renders the template and runs onRender.
   *
   * @returns The new root element for the caller to mount.
   * @throws {Error} When template rendering or a subclass render hook fails.
   */
  render() {
    this.#teardown();
    const host = document.createElement('template');
    host.innerHTML = (this.constructor as typeof Component).template(this.context()).trim();
    this.element = host.content.firstElementChild as HTMLElement;
    this.onRender();
    return this.element;
  }

  /**
   * Merges properties, rerenders the component and replaces its previous mounted root.
   *
   * @param patch - Partial property update.
   * @returns The replacement root element.
   * @throws {Error} When template rendering or a subclass render hook fails.
   */
  update(patch: Partial<Props> = {}) {
    this.props = { ...this.props, ...patch };
    const previous = this.element;
    const next = this.render();
    previous?.replaceWith(next);
    return next;
  }

  /**
   * Replaces root children from the template while retaining the root and current subscriptions.
   */
  refreshContent() {
    const host = document.createElement('template');
    host.innerHTML = (this.constructor as typeof Component).template(this.context()).trim();
    this.element.replaceChildren(...host.content.firstElementChild.childNodes);
  }

  /**
   * Queries the rendered root for the first matching descendant.
   *
   * @param selector - CSS selector scoped to this component root.
   * @returns The matching element, or null.
   */
  find<T extends HTMLElement = HTMLElement>(selector: string) {
    return this.element.querySelector<T>(selector);
  }

  /**
   * Queries the rendered root for every matching descendant.
   *
   * @param selector - CSS selector scoped to this component root.
   * @returns An array of matching elements in DOM order.
   */
  findAll<T extends HTMLElement = HTMLElement>(selector: string) {
    return [...this.element.querySelectorAll<T>(selector)];
  }

  /**
   * Collects descendants named by data-ref for convenient form and template access.
   *
   * @returns An object mapping data-ref values to elements. Later duplicate names replace earlier ones.
   */
  refs(): Record<string, HTMLElement> {
    return Object.fromEntries(
      this.findAll('[data-ref]').map((element) => [element.dataset.ref, element]),
    );
  }

  /**
   * Renders and registers a child, replacing a named slot or appending into an element.
   *
   * @param target - Name of an existing plain data-slot placeholder, or a container element.
   * @param child - Child component whose lifecycle will be owned by this component.
   * @returns The child component.
   * @throws {Error} When a named placeholder has attributes in addition to data-slot.
   */
  insert<T extends Component>(target: string | Element, child: T) {
    const node = child.render();
    if (typeof target === 'string') {
      const slot = this.find(`[data-slot="${target}"]`);

      if (slot.attributes.length > 1)
        throw new Error(`На заглушке data-slot="${target}" не должно быть других атрибутов`);
      slot.replaceWith(node);
    } else target.append(node);
    this.#children.push(child);
    return child;
  }

  /**
   * Renders a replacement child in place of a previously registered child and destroys the previous
   * one.
   *
   * @param previous - Existing child with a mounted root.
   * @param next - Replacement child component.
   * @returns The registered replacement child.
   */
  swap<T extends Component>(previous: Component, next: T) {
    previous.element.replaceWith(next.render());
    this.remove(previous);
    this.#children.push(next);
    return next;
  }

  /**
   * Destroys a child and removes it from lifecycle ownership.
   *
   * @param child - Child component to destroy.
   */
  remove(child: Component) {
    child.destroy();
    this.#children = this.#children.filter((item) => item !== child);
  }

  /**
   * Adds an event listener and records its removal for rerender or destruction.
   *
   * @param event - DOM event name.
   * @param handler - Event listener callback.
   * @param target - Event target, defaulting to this component root.
   * @param options - Standard DOM listener options.
   */
  on<K extends keyof (HTMLElementEventMap & DocumentEventMap)>(event: K, handler: (event: (HTMLElementEventMap & DocumentEventMap)[K]) => void, target: EventTarget = this.element, options?: boolean | AddEventListenerOptions) {
    const listener = handler as EventListener;
    target.addEventListener(event, listener, options);
    this.#cleanups.push(() => target.removeEventListener(event, listener, options));
  }

  /**
   * Handles matching descendant events while excluding DOM owned by registered child components.
   *
   * @param event - DOM event name.
   * @param selector - Selector used to find the event target or its matching ancestor.
   * @param handler - Callback receiving the event and matched element.
   */
  delegate(event: keyof HTMLElementEventMap, selector: string, handler: (event: Event, match: HTMLElement) => void) {
    this.on(event, (domEvent) => {
      if (!(domEvent.target instanceof Element)) return;
      const match = domEvent.target.closest<HTMLElement>(selector);
      if (!match || !this.element.contains(match)) return;
      if (this.#children.some((child) => child.element?.contains(match))) return;
      handler(domEvent, match);
    });
  }

  /**
   * Registers an external unsubscribe or cleanup callback with this component.
   *
   * @param unsubscribe - Cleanup invoked during the next render or destruction.
   */
  watch(unsubscribe: () => void) {
    this.#cleanups.push(unsubscribe);
  }

  #teardown() {
    this.#children.forEach((child) => child.destroy());
    this.#children = [];
    this.#cleanups.splice(0).forEach((cleanup) => cleanup());
  }

  /**
   * Destroys children, runs cleanup callbacks and removes the component root.
   */
  destroy() {
    this.#teardown();
    this.element?.remove();
    this.element = null;
  }
}
