/**
 * Shared desktop and mobile navigation layout and mounted page lifecycle.
 * @module
 */
import './app-layout.css';
import templateSource from './AppLayout.hbs';
import { Component } from '../../core/component.js';
import { StorageKey, readJson, writeJson } from '../../services/storage.js';
import { arrive } from '../../services/page-transition.js';
import { Sidebar } from '../sidebar/Sidebar.js';
import { MobileNav } from '../mobile-nav/MobileNav.js';
import { SiteHeader } from '../site-header/SiteHeader.js';
import { loadAssets } from '../../core/assets.js';

const template = await loadAssets({ template: templateSource });

/**
 * Page shell taking props.navigate and owning navigation components plus the currently displayed page.
 */
export class AppLayout extends Component {
  static template = template;

  #page = null;
  protected readonly bare: boolean = false;
  sidebar: Sidebar;
  header: SiteHeader;
  mobileNav: MobileNav;

  context() {
    return { bare: this.bare, collapsed: readJson(StorageKey.SIDEBAR_COLLAPSED, false) === true };
  }

  onRender() {
    this.sidebar = this.insert(
      'sidebar',
      new Sidebar({ collapsed: this.context().collapsed, onToggle: () => this.#toggleSidebar() }),
    );
    if (!this.bare) this.header = this.insert('header', new SiteHeader({ navigate: this.props.navigate }));
    this.mobileNav = this.insert('mobile-nav', new MobileNav());
  }

  /**
   * Displays a page, reusing an existing compatible page when its reuse hook accepts the next props.
   *
   * @param page - Component instance to display.
   * @param options - toTop resets window scroll before the page entrance animation.
   */
  show(page, { toTop = false, mobileBack = null, restore = false } = {}) {
    this.header?.setMobileBack(mobileBack);
    const content = this.find('.app-layout__content');
    const previous = this.#page;
    if (previous?.constructor === page.constructor && previous.reuse?.(page.props)) return;
    page.prepare?.();
    this.#page = page;
    content.replaceChildren(page.render());
    if (toTop) window.scrollTo(0, 0);
    previous?.destroy();
    this.sidebar.syncRoute();
    this.mobileNav.syncRoute();
    this.header?.syncRoute();
    arrive(content, { rise: !this.bare && !restore });
  }

  /**
   * Destroys the displayed page before releasing the navigation shell and subscriptions.
   */
  destroy() {
    this.#page?.destroy();
    super.destroy();
  }

  #toggleSidebar() {
    const collapsed = this.element.dataset.sidebarCollapsed !== 'true';
    this.element.dataset.sidebarCollapsed = String(collapsed);
    writeJson(StorageKey.SIDEBAR_COLLAPSED, collapsed);
    this.sidebar.update({ collapsed });
  }
}
