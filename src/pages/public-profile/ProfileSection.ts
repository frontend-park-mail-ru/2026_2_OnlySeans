import source from './ProfileSection.hbs';
import { Component } from '../../core/component.js';
import { loadAssets } from '../../core/assets.js';
import { getProfileSection, type ProfileSectionPage } from '../../api/profile-privacy.js';
import { ApiError, assetUrl } from '../../api/http.js';
import { ReviewCard } from '../film/reviews/card/ReviewCard.js';
import { MovieCard } from '../../components/movie-card/MovieCard.js';
import { emptySection, profileMovie, sectionCount } from './profile-presentation.js';

const template = await loadAssets({ template: source });

export class ProfileSection extends Component {
  static template = template;

  onRender() {
    const controller = new AbortController();
    this.watch(() => controller.abort());
    const entries = this.find('[data-entries]');
    const reviews = this.props.section === 'reviews';
    this.element.classList.toggle('public-profile__section--preview', Boolean(this.props.preview));
    entries.classList.toggle('public-profile__entries--films', !reviews);
    const status = this.find('[data-status]');
    const more = this.find<HTMLButtonElement>('[data-more]');
    const all = this.find<HTMLAnchorElement>('[data-view-all]');
    const empty = this.find('[data-empty]');
    this.find('[data-empty-text]').textContent = emptySection(this.props.section);
    const limit = this.props.preview ? reviews ? 2 : 5 : 20;
    let offset = 0;
    let busy = false;

    const load = async () => {
      if (busy) return;
      busy = true;
      more.disabled = true;
      status.textContent = 'Загружаем…';
      try {
        const data = await getProfileSection(this.props.owner.id, this.props.section, offset, controller.signal, limit);
        const avatarUrl: string = await this.props.avatarUrl;
        if (controller.signal.aborted) return;
        this.props.onTotal(this.props.section, data.total);
        if (this.props.preview && data.total === 0) { this.element.hidden = true; return; }
        this.element.hidden = false;
        this.find('[data-total]').textContent = data.total > 0 ? sectionCount(this.props.section, data.total) : '';
        all.hidden = !this.props.preview;
        all.textContent = 'Смотреть все →';
        empty.hidden = data.total !== 0;
        for (const entry of data.entries) {
          if (entry.review) this.#appendReview(entries, entry, avatarUrl);
          else this.insert(entries, new MovieCard(profileMovie(entry.film)));
        }
        offset += data.entries.length;
        more.hidden = Boolean(this.props.preview) || offset >= data.total || data.entries.length === 0;
        more.textContent = 'Показать ещё';
        status.textContent = '';
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
          this.props.onAccessChange(error.status);
          return;
        }
        status.textContent = 'Не удалось загрузить раздел. Проверьте соединение.';
        more.hidden = false;
        more.textContent = 'Повторить';
      } finally {
        busy = false;
        more.disabled = false;
      }
    };
    this.on('click', () => void load(), more);
    void load();
  }

  #appendReview(target: HTMLElement, entry: ProfileSectionPage['entries'][number], avatarUrl: string) {
    const article = document.createElement('article');
    article.className = 'public-profile__review';
    const film = document.createElement('a');
    film.className = 'public-profile__review-film';
    film.href = `/film/${entry.film.id}`;
    film.dataset.link = '';
    if (entry.film.poster) {
      const poster = document.createElement('img');
      poster.src = assetUrl(entry.film.poster);
      poster.alt = '';
      poster.width = 36;
      poster.height = 54;
      poster.loading = 'lazy';
      film.append(poster);
    }
    const title = document.createElement('span');
    title.textContent = entry.film.title;
    const year = document.createElement('small');
    year.textContent = String(entry.film.year);
    title.append(year);
    film.append(title);
    article.append(film);
    target.append(article);
    const review = entry.review;
    this.insert(article, new ReviewCard({ avatarUrl, review: {
      id: review.id, title: review.title, text: review.content, spoiler: review.contains_spoilers,
      author: { id: this.props.owner.id, name: this.props.owner.username }, score: entry.film.score,
      version: review.version, createdAt: review.created_at, edited: review.version > 1,
    } }));
  }
}
