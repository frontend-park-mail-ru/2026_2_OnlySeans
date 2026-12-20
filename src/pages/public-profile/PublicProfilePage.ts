import '../profile/profile-page.css';
import './public-profile.css';
import source from './PublicProfilePage.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';
import { store } from '../../core/store.js';
import { getProfileIdentity, getProfileAvatar, profileSections } from '../../api/profile-privacy.js';
import { getProfileSection } from '../../api/profile-privacy.js';
import { ApiError, assetUrl } from '../../api/http.js';
import { authPath } from '../../services/auth-return.js';
import { ProfileSection } from './ProfileSection.js';
import { profileTab } from './profile-presentation.js';

const template = await loadAssets({ template: source });

export class PublicProfilePage extends Component {
  static template = template;

  context() {
    const active = profileTab(this.props.query);
    const path = `/users/${encodeURIComponent(this.props.params.id)}`;
    return { tabs: [{ id: 'profile', title: 'Профиль' }, ...profileSections].map(tab => ({
      ...tab, active: active === tab.id, href: tab.id === 'profile' ? path : `${path}?tab=${tab.id}`,
    })) };
  }

  onRender() {
    document.title = 'Профиль пользователя | Frame';
    const id = Number(this.props.params.id);
    const viewer = store.get('user')?.id;
    if (id === viewer) {
      const selected = profileTab(this.props.query);
      const path = selected === 'ratings' || selected === 'reviews' ? `/profile?tab=${selected}` : '/profile';
      queueMicrotask(() => this.props.navigate(path, { replace: true }));
      return;
    }
    const page = this.element;
    const selected = profileTab(this.props.query);
    const returnPath = `/users/${id}` + (selected === 'profile' ? '' : `?tab=${selected}`);
    const tabs = this.find('[data-tabs]');
    const summary = this.find('[data-summary]');
    const totals = new Map<string, number>();
    page.dataset.view = selected;
    const avatar = this.find<HTMLImageElement>('[data-avatar]');
    const avatarPlaceholder = this.find('[data-avatar-placeholder]');
    this.on('error', () => {
      avatar.hidden = true;
      avatarPlaceholder.hidden = false;
    }, avatar);
    let controller: AbortController;
    const children: ProfileSection[] = [];
    const clear = () => { children.splice(0).forEach(child => this.remove(child)); };
    const login = () => this.props.navigate(authPath('login', returnPath), { replace: true });
    const hidePrivateContent = () => {
      clear();
      tabs.hidden = true;
      summary.hidden = true;
      this.findAll('[data-count]').forEach(node => { node.textContent = '—'; });
    };
    const onTotal = (section: string, total: number) => {
      totals.set(section, total);
      const count = this.find(`[data-count="${section}"]`);
      if (count) count.textContent = String(total);
      if (selected === 'profile' && totals.size === profileSections.length && [...totals.values()].every(value => value === 0)) {
        this.find('[data-status]').textContent = 'Пользователь пока не добавил фильмы и отзывы.';
      }
    };
    const accessChange = (status: number) => {
      controller?.abort();
      hidePrivateContent();
      if (status === 401) { login(); return; }
      this.find('[data-status]').textContent = status === 403 ? 'Профиль закрыт' : 'Пользователь не найден';
    };
    const load = async () => {
      controller?.abort();
      controller = new AbortController();
      const signal = controller.signal;
      hidePrivateContent();
      totals.clear();
      const status = this.find('[data-status]');
      const retry = this.find<HTMLButtonElement>('[data-retry]');
      retry.hidden = true;
      status.textContent = 'Загружаем профиль…';
      try {
        if (!Number.isSafeInteger(id) || id < 1) { status.textContent = 'Пользователь не найден'; return; }
        const identity = await getProfileIdentity(id, signal);
        if (signal.aborted || this.element !== page || store.get('user')?.id !== viewer) return;
        this.find('[data-username]').textContent = identity.username;
        this.find('[data-handle]').textContent = '@' + identity.username;
        avatarPlaceholder.textContent = Array.from(identity.username)[0]?.toUpperCase() || '–';
        avatarPlaceholder.hidden = false;
        avatar.hidden = true;
        const avatarUrl = identity.avatar_filename
          ? getProfileAvatar(identity.avatar_filename, signal).then(data => assetUrl(data.url)).catch(() => '')
          : Promise.resolve('');
        void avatarUrl.then(url => {
          if (!url || signal.aborted || this.element !== page) return;
          avatar.src = url;
          avatar.hidden = false;
          avatarPlaceholder.hidden = true;
        });
        status.textContent = identity.is_private ? 'Профиль закрыт' : '';
        if (identity.is_private) return;
        tabs.hidden = false;
        summary.hidden = false;
        const visibleSections = selected === 'profile' ? profileSections : profileSections.filter(section => section.id === selected);
        for (const section of visibleSections) {
          const child = new ProfileSection({ section: section.id, title: section.title, owner: identity, avatarUrl,
            preview: selected === 'profile', fullHref: `/users/${id}?tab=${section.id}`, onTotal, onAccessChange: accessChange });
          children.push(child);
          this.insert(this.find('[data-sections]'), child);
        }
        for (const section of ['watched', 'ratings', 'reviews'].filter(key => !visibleSections.some(item => item.id === key))) {
          void getProfileSection(id, section, 0, signal, 1).then(data => {
            if (!signal.aborted && this.element === page) onTotal(section, data.total);
          }).catch(error => {
            if (!signal.aborted && error instanceof ApiError && [401, 403, 404].includes(error.status)) accessChange(error.status);
          });
        }
      } catch (error) {
        if (signal.aborted || this.element !== page) return;
        if (error instanceof ApiError && error.status === 401) { login(); return; }
        status.textContent = error instanceof ApiError && error.status === 404 ? 'Пользователь не найден' : 'Не удалось загрузить профиль. Проверьте соединение.';
        retry.hidden = error instanceof ApiError && error.status === 404;
      }
    };
    this.watch(() => controller?.abort());
    this.watch(store.watch('user', user => { if (user?.id !== viewer) { controller?.abort(); clear(); this.props.navigate(user ? returnPath : authPath('login', returnPath), { replace: true }); } }));
    this.on('click', () => void load(), this.find('[data-retry]'));
    this.on('visibilitychange', () => { if (!document.hidden) void load(); }, document);
    void load();
  }
}
