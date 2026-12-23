import './profile-page.css';
import '../public-profile/public-profile.css';
import templateSource from './ProfilePage.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';
import { store } from '../../core/store.js';
import { changePassword, getProfile, updateProfile } from '../../api/profile.js';
import { checkEmail, checkUsername, checkNewPassword } from '../../services/validation.js';
import { waitForFavorites } from '../../services/library.js';
import { saveAvatar } from '../../services/avatar.js';
import { logout } from '../../services/session.js';
import { saveOfflineAccount } from '../../services/offline-storage.js';
import { notify } from '../../services/notice.js';
import { reducedMotion } from '../../services/appearance.js';
import { ConfirmDialog } from '../../components/confirm-dialog/ConfirmDialog.js';
import { renderProfileDiscussions, renderProfileLibrary } from './profile-library.js';
import { ProfileSection } from '../public-profile/ProfileSection.js';
import { skeletonMarkup } from '../../components/skeleton/Skeleton.js';
import { readJson, writeJson, StorageKey, watchPreferences } from '../../services/storage.js';

const template = await loadAssets({ template: templateSource });


export class ProfilePage extends Component {
  static template = template;
  #owner = store.get('user')?.id;
  #setEditMode: (editing: boolean) => void;

  /** Reuses the profile for edit-mode changes within the same account. */
  reuse(props) {
    if (store.get('user')?.id !== this.#owner || location.hash === '#profile-content') return false;
    if (props.query.get('tab') !== this.props.query.get('tab')) return false;
    const editing = props.query.get('edit') === '1';
    if (editing !== (this.props.query.get('edit') === '1')) this.#setEditMode(editing);
    this.props = props;
    return true;
  }


  onRender() {
    document.title = 'Мой профиль | Frame';
    const page = this.element;
    let discussionPage = history.state?.discussionPage ?? 1;
    const refreshDiscussions = async () => {
      discussionPage = await renderProfileDiscussions(page, discussionPage);
    };
    this.delegate('click', '[data-discussion-step]', (_, button) => {
      discussionPage += Number(button.dataset.discussionStep);
      void refreshDiscussions();
      history.replaceState({ ...history.state, discussionPage }, '');
      this.find('#profile-discussions').scrollIntoView({ block: 'start' });
    });
    void refreshDiscussions();
    this.on('focus', refreshDiscussions, window);

    const selected = this.props.query.get('tab');
    const sectionTitle = selected === 'ratings' ? 'Мои оценки' : selected === 'reviews' ? 'Мои отзывы' : '';
    const sectionContainer = this.find('[data-profile-section]');
    sectionContainer.hidden = !sectionTitle;
    const discussionsOnly = selected === 'discussions';
    if (discussionsOnly) document.title = 'Мои обсуждения | Frame';
    this.find('.profile-page__danger').hidden = Boolean(sectionTitle) || discussionsOnly;
    page.querySelectorAll<HTMLElement>('.profile-page__section').forEach(section => {
      section.hidden = Boolean(sectionTitle) || (discussionsOnly && section.id !== 'profile-discussions');
    });
    page.querySelectorAll<HTMLAnchorElement>('.profile-stat').forEach(link => {
      if (link.search === `?tab=${selected}`) link.setAttribute('aria-current', 'page');
    });
    const adultControl = this.find<HTMLInputElement>('[data-hide-adult-search]');
    const paintPreference = () => { adultControl.checked = readJson(StorageKey.HIDE_ADULT_SEARCH, false) === true; };
    paintPreference();
    this.watch(watchPreferences(paintPreference));
    this.on('change', () => writeJson(StorageKey.HIDE_ADULT_SEARCH, adultControl.checked), adultControl);
    let user = store.get('user');
    this.on('click', async () => {
      if (!await ConfirmDialog.ask({ title: 'Выйти из аккаунта?', confirmText: 'Выйти', danger: true })) return;
      try {
        await logout();
        this.props.navigate('/');
      } catch {
        notify('Не удалось выйти. Попробуйте ещё раз.', { type: 'error' });
      }
    }, this.find('[data-profile-logout]'));

    const editButton = page.querySelector<HTMLButtonElement>('[data-profile-edit]');
    const profileView = page.querySelector<HTMLElement>('[data-profile-view]');
    const profileForm = page.querySelector<HTMLFormElement>('[data-profile-form]');
    const cancelButton = page.querySelector<HTMLButtonElement>('[data-profile-cancel]');
    const usernameInput = page.querySelector<HTMLInputElement>('#profile-username');
    const emailInput = page.querySelector<HTMLInputElement>('#profile-email');
    const avatarInput = page.querySelector<HTMLInputElement>('#profile-avatar');
    const avatarImage = page.querySelector<HTMLImageElement>('[data-profile-avatar-image]');
    const avatarPlaceholder = page.querySelector<HTMLElement>('[data-profile-avatar-placeholder]');
    const profileStatus = page.querySelector('[data-profile-status]');
    const saveButton = profileForm.querySelector<HTMLButtonElement>('button[type="submit"]');
    const passwordForm = page.querySelector<HTMLFormElement>('[data-profile-password]');
    const currentPassword = page.querySelector<HTMLInputElement>('#profile-current-password');
    const newPassword = page.querySelector<HTMLInputElement>('#profile-new-password');
    const repeatPassword = page.querySelector<HTMLInputElement>('#profile-repeat-password');
    const passwordButton = passwordForm.querySelector<HTMLButtonElement>('button[type="submit"]');
    const passwordStatus = page.querySelector('[data-profile-password-status]');
    const fileHint = page.querySelector('#profile-avatar-hint');
    const defaultFileHint = fileHint.textContent;
    const photoControl = page.querySelector('.profile-page__photo-control');
    const libraryGrid = page.querySelector('[data-profile-watched-list]');
    libraryGrid.setAttribute('aria-busy', 'true');
    libraryGrid.innerHTML = skeletonMarkup({ variant: 'profile', count: 5, label: 'Загружаем ваши фильмы…' });
    page.querySelector('[data-profile-library-status]').textContent = '';
    const stats = [...page.querySelectorAll('[data-profile-rating-total],[data-profile-review-total],[data-profile-favorite-total],[data-profile-watched-total],[data-profile-later-total]')];
    stats.forEach(node => { node.textContent = ''; node.classList.add('skeleton__shape', 'skeleton__stat'); });
    const finishLoading = () => {
      libraryGrid.setAttribute('aria-busy', 'false');
      stats.forEach(node => node.classList.remove('skeleton__shape', 'skeleton__stat'));
    };
    const avatarElement = page.querySelector('.profile-page__avatar');
    const controls = [usernameInput, emailInput, avatarInput, cancelButton, ...passwordForm.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button')];
    let busy = false;

    function showStatus(element, message = '', kind = '') {
      element.textContent = message;
      element.dataset.state = kind;
    }

    function fieldError(input, message = '') {
      const target = page.querySelector('#' + input.id + '-error');
      target.textContent = message;
      if (message) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }

    function showIdentity() {
      page.querySelector('[data-profile-username]').textContent = user.username;
      page.querySelector('[data-profile-handle]').textContent = '@' + user.username;
      avatarPlaceholder.textContent = Array.from(user.username)[0]?.toUpperCase() || '–';
    }

    function editedIdentity() {
      return usernameInput.value.trim() !== user.username || emailInput.value.trim() !== user.email;
    }

    function syncControls() {
      for (const control of controls) control.disabled = busy;
      saveButton.disabled = busy || (!editedIdentity() && !avatarInput.files.length);
      passwordButton.disabled = busy || ![currentPassword, newPassword, repeatPassword].some(input => input.value);
    }

    function resetPhotoError() {
      photoControl.removeAttribute('data-invalid');
      fileHint.textContent = defaultFileHint;
      photoControl.querySelector('.profile-page__photo-label').textContent = 'Сменить фото';
    }

    function setPhotoError(message) {
      photoControl.setAttribute('data-invalid', '');
      photoControl.querySelector('.profile-page__photo-label').textContent = 'Не подошло';
      fileHint.textContent = message;
    }

    function setEditMode(editing) {
      profileView.hidden = editing;
      profileForm.hidden = !editing;
      if (editing) {
        photoControl.append(avatarElement);
        usernameInput.value = user.username;
        emailInput.value = user.email;
      } else {
        profileView.querySelector('.profile-page__hero').prepend(avatarElement);
        avatarInput.value = '';
        resetPhotoError();
        passwordForm.reset();
        for (const input of [currentPassword, newPassword, repeatPassword]) input.type = 'password';
        for (const toggle of passwordForm.querySelectorAll<HTMLButtonElement>('[data-password-toggle]')) {
          toggle.setAttribute('aria-pressed', 'false');
          toggle.setAttribute('aria-label', 'Показать пароль');
        }
      }
      for (const input of [usernameInput, emailInput, currentPassword, newPassword, repeatPassword]) fieldError(input);
      showStatus(profileStatus);
      showStatus(passwordStatus);
      updatePasswordRules();
      syncControls();
    }

    function updatePasswordRules() {
      const password = newPassword.value;
      const rules = [password.length >= 8 && password.length <= 32, /[A-Z]/.test(password), /\d/.test(password)];
      page.querySelectorAll('.profile-page__password-rules li').forEach((rule, index) => {
        rule.classList.toggle('is-met', rules[index]);
      });
    }

    showIdentity();

    avatarInput.addEventListener('change', () => {
      resetPhotoError();
      showStatus(profileStatus);
      const file = avatarInput.files[0];
      if (file && (file.size === 0 || file.size > 5 * 1024 * 1024 || !['image/jpeg', 'image/png'].includes(file.type))) {
        avatarInput.value = '';
        setPhotoError('Подойдёт PNG или JPEG до 5 МБ');
      }
      syncControls();
    });

    for (const input of [usernameInput, emailInput]) {
      input.addEventListener('input', () => {
        fieldError(input);
        showStatus(profileStatus);
        syncControls();
      });
    }
    let editAnimation: Animation | undefined;
    this.watch(() => editAnimation?.cancel());

    this.on('click', async (event) => {
      if (editAnimation) return;
      if (!navigator.onLine) {
        notify('Чтобы изменить данные профиля, подключитесь к сети.');
        return;
      }

      const touchTap = event.detail > 0 && (
        (event instanceof PointerEvent && event.pointerType === 'touch') ||
        matchMedia('(max-width: 760px), (pointer: coarse)').matches
      );
      if (touchTap && !reducedMotion()) {
        editAnimation = editButton.animate([
          { transform: 'scale(0.97)', filter: 'brightness(0.96)' },
          { transform: 'scale(0.94)', filter: 'brightness(0.9)', offset: 0.35 },
          { transform: 'scale(1)', filter: 'brightness(1.08)' },
        ], { duration: 180, easing: 'ease-out' });
        try {
          await editAnimation.finished;
        } catch {
          return;
        } finally {
          editAnimation = undefined;
        }
        if (!page.isConnected || profileView.hidden || location.pathname !== '/profile') return;
      }
      this.props.navigate('/profile?edit=1');
    }, editButton);
    cancelButton.addEventListener('click', () => this.props.navigate('/profile'));

    profileForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy || saveButton.disabled) return;
      const username = usernameInput.value.trim();
      const email = emailInput.value.trim();
      const nameError = checkUsername(username);
      const emailError = checkEmail(email);
      fieldError(usernameInput, nameError);
      fieldError(emailInput, emailError);
      if (nameError || emailError) return;

      const file = avatarInput.files[0];
      let identitySaved = false;
      busy = true;
      syncControls();
      showStatus(profileStatus);
      saveButton.textContent = 'Сохраняем…';
      try {
        if (editedIdentity()) {
          const updated = (await updateProfile(username, email)).user;
          if (store.get('user')?.id === updated.id) {
            saveOfflineAccount(updated);
            store.set({ user: updated });
          }
          user = updated;
          showIdentity();
          identitySaved = true;
        }
        if (file) {
          if (store.get('user')?.id !== user.id) return;
          await saveAvatar(file);
          avatarInput.value = '';
        }
        showStatus(profileStatus, 'Данные профиля сохранены', 'success');
      } catch (error) {
        if (error.message === 'username taken') fieldError(usernameInput, 'Это имя уже занято');
        else if (error.message === 'email taken') fieldError(emailInput, 'Этот email уже используется');
        else {
          if (
            file &&
            (identitySaved || !editedIdentity()) &&
            (error.status === 400 || error.status === 413)
          ) {
            avatarInput.value = '';
            setPhotoError('Не удалось принять фото. Выберите PNG или JPEG до 5 МБ.');
          }
          showStatus(
            profileStatus,
            identitySaved
              ? 'Данные сохранены, но фото не загрузилось.'
              : 'Не удалось сохранить. Попробуйте ещё раз.',
            'error'
          );
        }
      } finally {
        busy = false;
        saveButton.textContent = 'Сохранить';
        syncControls();
      }
    });

    for (const input of [currentPassword, newPassword, repeatPassword]) {
      input.addEventListener('input', () => {
        fieldError(input);
        showStatus(passwordStatus);
        updatePasswordRules();
        syncControls();
      });
    }
    for (const toggle of passwordForm.querySelectorAll<HTMLButtonElement>('[data-password-toggle]')) {
      toggle.addEventListener('click', () => {
        const input = page.querySelector<HTMLInputElement>('#' + toggle.dataset.passwordToggle);
        const visible = input.type === 'password';
        input.type = visible ? 'text' : 'password';
        toggle.setAttribute('aria-pressed', String(visible));
        toggle.setAttribute('aria-label', visible ? 'Скрыть пароль' : 'Показать пароль');
      });
    }
    passwordForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy || passwordButton.disabled) return;
      const current = currentPassword.value;
      const next = newPassword.value;
      const currentError = current ? '' : 'Введите текущий пароль';
      const newError = checkNewPassword(next) ||
        (next === current ? 'Новый пароль должен отличаться от текущего' : '');
      const repeatError = next && repeatPassword.value === next ? '' : 'Пароли не совпадают';
      fieldError(currentPassword, currentError);
      fieldError(newPassword, newError);
      fieldError(repeatPassword, repeatError);
      if (currentError || newError || repeatError) return;

      busy = true;
      syncControls();
      passwordButton.textContent = 'Обновляем…';
      showStatus(passwordStatus);
      try {
        await changePassword(current, next);
        passwordForm.reset();
        updatePasswordRules();
        showStatus(passwordStatus, 'Пароль обновлён', 'success');
      } catch (error) {
        if (error.status === 404) showStatus(passwordStatus, 'Смена пароля пока недоступна на сервере.', 'error');
        else if (error.message === 'wrong current password') fieldError(currentPassword, 'Неверный текущий пароль');
        else showStatus(passwordStatus, 'Не удалось обновить пароль. Попробуйте ещё раз.', 'error');
      } finally {
        busy = false;
        passwordButton.textContent = 'Обновить пароль';
        syncControls();
      }
    });

    avatarImage.addEventListener('load', () => {
      avatarImage.hidden = false;
      avatarPlaceholder.hidden = true;
    });
    avatarImage.addEventListener('error', () => {
      avatarImage.hidden = true;
      avatarPlaceholder.hidden = false;
    });

    function showAvatar(url) {
      if (url) {
        avatarImage.src = url;
      } else {
        avatarImage.removeAttribute('src');
        avatarImage.hidden = true;
        avatarPlaceholder.hidden = false;
      }
    }
    this.watch(store.watch('avatarUrl', showAvatar));
    showAvatar(store.get('avatarUrl'));

    this.#setEditMode = setEditMode;
    setEditMode(this.props.query.get('edit') === '1');
    if (location.hash === '#profile-content') requestAnimationFrame(() => {
      if (!adultControl.isConnected) return;
      adultControl.focus({ preventScroll: true });
      adultControl.closest('section').scrollIntoView({ block: 'center' });
    });
    const controller = new AbortController();
    this.watch(() => controller.abort());
    waitForFavorites().then(getProfile).then(async data => {
      if (this.element !== page || controller.signal.aborted) return;
      await renderProfileLibrary(page, data, controller.signal);
      if (controller.signal.aborted) return;
      finishLoading();
      if (sectionTitle) {
        document.title = `${sectionTitle} | Frame`;
        this.insert(sectionContainer, new ProfileSection({ section: selected, title: sectionTitle, personal: true,
          owner: data.user, avatarUrl: Promise.resolve(store.get('avatarUrl') || ''), preview: false,
          onTotal: (section: string, total: number) => {
            page.querySelector(`[data-profile-${section === 'reviews' ? 'review' : 'rating'}-total]`).textContent = String(total);
          },
          onAccessChange: () => { sectionContainer.textContent = 'Не удалось загрузить раздел. Обновите страницу.'; },
        }));
      }
    }).catch(() => {
      if (this.element !== page) return;
      libraryGrid.replaceChildren();
      finishLoading();
      stats.forEach(node => { node.textContent = '–'; });
      page.querySelector('[data-profile-library-status]').textContent = 'Не удалось загрузить списки. Обновите страницу.';
    });
  }
}
