import { countLabel, relativeDate, shortDashes } from '../../core/format.js';
import type { Profile, ProfileFilm } from '../../api/profile.js';
import { assetUrl } from '../../api/http.js';
import { myThreads } from '../../services/discussions.js';
import { ensureLibrary } from '../../services/library.js';
import { filmsByIds } from '../../services/catalog.js';
import { getProfileSection } from '../../api/profile-privacy.js';

const node = <Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className?: string, text: string | number = '') => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = String(text);
  return element;
};

const filmLink = (film: ProfileFilm, className: string) => {
  const link = node('a', className);
  link.href = '/film/' + encodeURIComponent(film.id);
  link.dataset.link = '';
  return link;
};

function cover(film: ProfileFilm) {
  const poster = node('div', 'profile-page__poster');
  if (film.poster) {
    const image = node('img');
    image.alt = '';
    image.loading = 'lazy';
    image.src = assetUrl(film.poster);
    image.addEventListener('error', () => image.remove(), { once: true });
    poster.append(image);
  }
  return poster;
}

function favoriteTile(film: ProfileFilm) {
  const tile = filmLink(film, 'profile-page__tile');
  const poster = cover(film);
  const badges = node('div', 'profile-page__poster-badges');
  if (film.average) badges.append(node('span', '', '★ ' + film.average.toFixed(1)));
  if (film.age_limit != null) badges.append(node('span', '', film.age_limit + '+'));
  poster.append(badges);
  tile.append(
    poster,
    node('h3', '', film.title),
    node('p', '', [film.year, film.genres].filter(Boolean).join(' · '))
  );
  return tile;
}

function ratingRow(film: ProfileFilm) {
  const row = filmLink(film, 'profile-page__rating');
  const info = node('div', 'profile-page__rating-info');
  info.append(
    node('h3', '', film.title),
    node('p', '', [film.type === 'series' ? 'Сериал' : 'Фильм', film.genres]
      .filter(Boolean).join(' · '))
  );
  const score = node(
    'span',
    'profile-page__rating-score',
    'Моя ' + film.score + (film.average ? ' · ★ ' + film.average.toFixed(1) : '') + '　→'
  );
  row.append(node('span', 'profile-page__rating-year', film.year), cover(film), info, score);
  return row;
}

/** Renders account totals and resolves only the posters visible in the two profile shelves. */
export async function renderProfileLibrary(page: HTMLElement, profile: Profile, signal: AbortSignal) {
  const { user, favorites, ratings } = profile;
  const lists = await ensureLibrary();
  const reviewPage = await getProfileSection(user.id, 'reviews', 0, signal, 1);
  const latestEntry = reviewPage.entries[0];
  const latest = latestEntry?.review ? { ...latestEntry.review, film_id: latestEntry.film.id,
    film_title: latestEntry.film.title, score: latestEntry.film.score } : undefined;
  if (signal.aborted) return;
  const date = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(user.created_at));
  page.querySelector('[data-profile-since]').textContent = 'На Frame с ' + date;
  const totals = { watched: lists.watched.length, favorite: favorites.length, later: lists.watchlater.length, rating: ratings.length, review: reviewPage.total };
  for (const [key, count] of Object.entries(totals)) page.querySelector('[data-profile-' + key + '-total]').textContent = String(count);
  const ratingsList = page.querySelector('[data-profile-ratings-list]');
  ratingsList.replaceChildren(...ratings.map(ratingRow));
  if (!ratings.length) ratingsList.textContent = 'Вы пока не оценили фильмы.';
  const reviewList = page.querySelector('[data-profile-reviews-list]');
  if (latest) {
    const card = node('article', 'profile-page__review');
    const link = node('a', '', latest.film_title);
    link.href = '/film/' + latest.film_id;
    link.dataset.link = '';
    card.append(link, node('p', 'profile-page__byline', user.username + (latest.score ? ' · ★ ' + latest.score : '')),
      node('h3', '', shortDashes(latest.title)), node('p', '', shortDashes(latest.content)));
    reviewList.replaceChildren(card);
  } else reviewList.textContent = 'Вы пока не оставили отзывов.';
  const shelves = [
    { key: 'watched', ids: lists.watched.slice(0, 5), empty: 'Здесь появятся фильмы, которые вы отметите как просмотренные.' },
    { key: 'later', ids: lists.watchlater.slice(0, 5), empty: 'Сохраните фильм на потом, и он появится здесь.' },
  ];
  const films = await filmsByIds([...new Set(shelves.flatMap(shelf => shelf.ids))], signal);
  if (signal.aborted) return;
  const byId = new Map(films.map(film => [film.id, film]));
  for (const { key, ids, empty } of shelves) {
    const list = page.querySelector('[data-profile-' + key + '-list]');
    list.replaceChildren(...ids.map(id => byId.get(id)).filter(Boolean).map(film => favoriteTile({
      ...film, genres: film.genres.join(' · '), age_limit: film.ageLimit, average: 0,
    })));
    if (!list.childElementCount) list.append(node('p', 'profile-page__shelf-empty', empty));
  }
}

const DISCUSSIONS_PER_PAGE = 5;

export function renderProfileDiscussions(page: HTMLElement, requestedPage: number) {
  const total = page.querySelector('[data-profile-discussion-total]');
  const list = page.querySelector('[data-profile-discussions-list]');
  const pagination = page.querySelector<HTMLElement>('.profile-page__discussion-pages');
  try {
    const threads = myThreads();
    const pages = Math.ceil(threads.length / DISCUSSIONS_PER_PAGE);
    const current = Math.max(1, Math.min(requestedPage, pages));
    const start = (current - 1) * DISCUSSIONS_PER_PAGE;
    const visible = threads.slice(start, start + DISCUSSIONS_PER_PAGE);
    pagination.hidden = pages <= 1;
    pagination.querySelector('[data-discussion-position]').textContent = current + ' из ' + pages;
    pagination.querySelector<HTMLButtonElement>('[data-discussion-step="-1"]').disabled = current === 1;
    pagination.querySelector<HTMLButtonElement>('[data-discussion-step="1"]').disabled = current >= pages;
    total.textContent = String(threads.length);
    list.replaceChildren(...visible.map(thread => {
      const link = node('a', 'profile-page__discussion');
      link.href = '/discussions?thread=' + encodeURIComponent(thread.id);
      link.dataset.link = '';
      const count = countLabel(thread.messages.length, ['сообщение', 'сообщения', 'сообщений']);
      link.append(
        node('span', '', thread.film.title),
        node('strong', '', thread.topic),
        node('small', '', count + ' · ' + relativeDate(thread.last.created)),
      );
      return link;
    }));
    if (!threads.length) list.textContent = 'Здесь появятся обсуждения, в которых вы написали сообщение или поставили лайк теме.';
    return current;
  } catch {
    pagination.hidden = true;
    total.textContent = '–';
    list.textContent = 'Не удалось загрузить обсуждения в этом браузере.';
    return 1;
  }
}
