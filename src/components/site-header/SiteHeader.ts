/**
 * Reactive account header and shared search field.
 * @module
 */
import './site-header.css';
import templateSource from './SiteHeader.hbs';
import accountSource from './AccountLink.hbs';
import { Handlebars } from '../../core/handlebars.js';
import { Component } from '../../core/component.js';
import { store } from '../../core/store.js';
import { displayName } from '../../services/session.js';
import { loginPathHere } from '../../services/auth-return.js';
import { SearchField } from '../search-field/SearchField.js';
import { loadAssets } from '../../core/assets.js';
import { toggleFilterPanel, watchFilterPanel } from '../../services/filter-panel.js';
import { activeFilterCount, canonicalFilters } from '../../services/search-filter-state.js';

Handlebars.registerPartial('headerAccount', accountSource);
const accountTemplate = await loadAssets({ template: accountSource });
const template = await loadAssets({ template: templateSource });

/**
 * Header taking props.navigate and reacting to account and avatar changes in the store.
 */
export class SiteHeader extends Component {
  static template = template;

  #search: SearchField;

  context() {
    const user = store.get('user');
    const name = displayName(user);
    return {
      user,
      name,
      avatar: user ? store.get('avatarUrl') : '',
      onProfile: location.pathname === '/profile',
      loginHref: loginPathHere(),
      filterIcon: new URL('../../assets/filters/filter.svg', import.meta.url).href,
    };
  }

  onRender() {
    this.#search = this.insert('search', new SearchField({ navigate: this.props.navigate }));
    this.delegate('click', '[data-global-filters]', (_, button) => toggleFilterPanel(button));
    this.watch(watchFilterPanel(({ open, count }) => {
      const button = this.find('[data-global-filters]'); button.setAttribute('aria-expanded', String(open));
      button.querySelector('[data-global-filter-count]').textContent = count ? String(count) : '';
    }));
    const updateAccount = () => {
      const target = this.find('.site-header__account, .site-header__login');
      const fragment = document.createElement('template');
      fragment.innerHTML = accountTemplate(this.context()).trim();
      const next = fragment.content.firstElementChild;
      if (!target.isEqualNode(next)) target.replaceWith(next);
    };
    this.watch(store.watch('user', updateAccount));
    this.watch(store.watch('avatarUrl', updateAccount));
    this.syncRoute();
  }

  /** Sets the mobile header action while preserving the mounted search input. */
  setMobileBack(href?: string) {
    this.element.toggleAttribute('data-has-back', Boolean(href));
    const back = this.find('[data-page-back]');
    if (href) back.setAttribute('href', href);
    else back.removeAttribute('href');
  }

  /**
   * Updates search text, the login return link and profile selection after SPA navigation.
   */
  syncRoute() {
    this.#search.syncRoute();
    const filter = this.find('[data-global-filters]');
    filter.hidden = !['/', '/films', '/series', '/search'].includes(location.pathname) || (location.pathname === '/search' && [...(new URLSearchParams(location.search).get('q') || '').trim()].length < 2);
    filter.setAttribute('aria-expanded', String(!!document.querySelector('.search-page[data-filters="open"]')));
    this.find('[data-global-filter-count]').textContent = String(activeFilterCount(canonicalFilters(new URLSearchParams(location.search)), new URLSearchParams(location.search).get('tab') === 'persons') || '');
    const { loginHref, onProfile } = this.context();
    this.find('.site-header__login')?.setAttribute('href', loginHref);
    const account = this.find('.site-header__account');
    if (account && onProfile) account.setAttribute('aria-current', 'page');
    else account?.removeAttribute('aria-current');
  }
}
